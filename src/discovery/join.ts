// Join adapter: reads a company's public jobs on join.com and normalises them.
//
// Three requests, none needing a login. GET {api}/companies/{slug} is the company's public
// page, which links its first five jobs but does not say the company's numeric id; the page
// of any job, GET {api}/companies/{slug}/{idParam}, does, in the data it embeds. POST
// {api}/candidate-api/graphql with the publicJobs query then lists the jobs 100 at a time
// with their descriptions. join.com has served another tenant's page for a slug it does
// not know yet, so the company of both pages must carry the slug asked for. A job that is
// not online, or has a closing date, is closed and left out; a page can hold null
// entries, which are skipped.
// The request pattern follows the Join scraper in kalil0321/ats-scrapers (MIT).

import { boardError, normalised, type AdapterContext, type BoardResult } from "./posting.ts";
import type { NormalisedPosting } from "../jobs/posting.ts";
import { htmlToText, idOf, isoDate, joined, text, withWorkMode } from "./text.ts";
import { isRecord } from "../util/record.ts";

export const JOIN_API = "https://join.com";
const PAGE = 100;
const MAX_PAGES = 50;
const QUERY = `query PublicJobsList($input: PublicJobsQueryInput!) {
  publicJobs(input: $input) {
    items {
      id idParam title createdAt closedAt status descriptionHtml workplaceType remoteType
      city { cityName countryName }
      country { name }
    }
    pageInfo { pageCount rowCount }
  }
}`;

/** Reads the board's postings. A failed or partial read is reported in the result's error, not thrown. */
export async function fetchJoinBoard(board: string, ctx: AdapterContext): Promise<BoardResult> {
  const result: BoardResult = { board, postings: [], rejected: [], error: null };
  const slug = board.trim().toLowerCase();
  const page = await ctx.limiter.text(`${ctx.apis.join}/companies/${encodeURIComponent(slug)}`, "html");
  if (!page.ok) {
    result.error = boardError(page);
    return result;
  }
  const listed = jobsListed(page.body);
  if (typeof listed === "string") {
    result.error = listed;
    return result;
  }
  if (listed.slug.toLowerCase() !== slug) {
    result.error = `company page is for another company (${listed.slug})`;
    return result;
  }
  if (listed.first === null) return result;
  const job = await ctx.limiter.text(`${ctx.apis.join}/companies/${encodeURIComponent(slug)}/${encodeURIComponent(listed.first)}`, "html");
  if (!job.ok) {
    result.error = `job page: ${boardError(job)}`;
    return result;
  }
  const company = companyOf(job.body);
  if (company === null) {
    result.error = "job page names no company";
    return result;
  }
  if (company.slug.toLowerCase() !== slug) {
    result.error = `job page is for another company (${company.slug})`;
    return result;
  }

  const seen = new Set<string>();
  for (let number = 1; number <= MAX_PAGES; number++) {
    const res = await ctx.limiter.json(`${ctx.apis.join}/candidate-api/graphql`, {
      method: "POST",
      // Names (countries, cities) come in the language of this header.
      headers: { "content-language": "en-us" },
      json: {
        query: QUERY,
        variables: {
          input: {
            companyId: company.id,
            paginationPage: { page: number, pageSize: PAGE },
            // The id breaks title ties, so pages keep a stable order.
            sort: [
              { name: "title", direction: "ASC" },
              { name: "id", direction: "ASC" },
            ],
          },
        },
      },
    });
    if (!res.ok) {
      result.error = boardError(res);
      return result;
    }
    const listing = isRecord(res.body) && isRecord(res.body["data"]) ? res.body["data"]["publicJobs"] : undefined;
    if (!isRecord(listing) || !Array.isArray(listing["items"])) {
      result.error = `response has no publicJobs list${graphqlError(res.body)}`;
      return result;
    }
    for (const entry of listing["items"] as unknown[]) {
      if (!isRecord(entry) || closed(entry)) continue;
      const posting = normalise(entry, board, slug, company.name ?? board);
      if ("reason" in posting) {
        result.rejected.push(posting);
      } else if (!seen.has(posting.id)) {
        seen.add(posting.id);
        result.postings.push(posting);
      }
    }
    const pageCount = isRecord(listing["pageInfo"]) && typeof listing["pageInfo"]["pageCount"] === "number" ? listing["pageInfo"]["pageCount"] : 1;
    if (number >= pageCount) break;
  }
  return result;
}

/**
 * Whose page this is and the first of its own jobs it links; `first` is null when the company has no open job.
 * An error as text when the page is not laid out as known, since that must not pass for an empty board.
 */
function jobsListed(html: string): { slug: string; first: string | null } | string {
  const slug = /"url":\s*"https:\/\/join\.com\/companies\/([^"\/]+)"/.exec(html)?.[1];
  if (slug === undefined) return "company page names no company";
  const list = html.indexOf('data-island="company.tabsAndJobs"');
  if (list < 0) return "company page has no job list";
  const links = html.slice(list).matchAll(/href="[^"]*\/companies\/([^"\/]+)\/(\d+-[^"\/?#]+)"/g);
  const first = links.find((link) => link[1]!.toLowerCase() === slug.toLowerCase())?.[2] ?? null;
  if (first === null && html.includes("PaginationSummary")) return "company page links none of the jobs it counts";
  return { slug, first };
}

/** The company a job's page is for, from the data the page embeds. */
function companyOf(html: string): { id: number; slug: string; name: string | null } | null {
  const json = /<script[^>]*\bid="island-page-data"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (json === undefined) return null;
  let at: unknown;
  try {
    at = JSON.parse(json);
  } catch {
    return null;
  }
  for (const key of ["pageData", "job", "company"]) at = isRecord(at) ? at[key] : undefined;
  const slug = isRecord(at) ? text(at["domain"]) : null;
  return isRecord(at) && typeof at["id"] === "number" && slug !== null ? { id: at["id"], slug, name: text(at["name"]) } : null;
}

function graphqlError(body: unknown): string {
  const first = isRecord(body) && Array.isArray(body["errors"]) ? (body["errors"] as unknown[])[0] : undefined;
  const message = isRecord(first) ? text(first["message"]) : null;
  return message ? `: ${message}` : "";
}

function closed(job: Record<string, unknown>): boolean {
  const status = text(job["status"]);
  return (status !== null && status !== "ONLINE") || text(job["closedAt"]) !== null;
}

function normalise(job: Record<string, unknown>, board: string, slug: string, company: string): NormalisedPosting | { entry: string; reason: string } {
  const id = idOf(job["id"]);
  if (id === null) return { entry: JSON.stringify(job).slice(0, 80), reason: "missing id" };
  const title = text(job["title"]);
  if (!title) return { entry: id, reason: "missing title" };
  const idParam = text(job["idParam"]);
  if (!idParam) return { entry: id, reason: "missing idParam" };

  const city = isRecord(job["city"]) ? job["city"] : {};
  const country = text(city["countryName"]) ?? (isRecord(job["country"]) ? text(job["country"]["name"]) : null);
  const workplace = text(job["workplaceType"])?.toLowerCase();
  const mode = workplace === "remote" ? "remote" : workplace === "hybrid" ? "hybrid" : null;
  const html = text(job["descriptionHtml"]);

  return normalised(
    "join",
    id,
    board,
    { company, title, location: withWorkMode(joined([text(city["cityName"]), country]), mode), description: html ? htmlToText(html) : "" },
    isoDate(job["createdAt"]),
    `${JOIN_API}/companies/${encodeURIComponent(slug)}/${encodeURIComponent(idParam)}`,
  );
}
