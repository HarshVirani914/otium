// The per-job application folder in applications/{Company}_{Role} and its
// job_posting.md, in the format the tailoring skill's references/job-posting.md defines
// (YAML front matter read by the cv scripts, then the posting text verbatim).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { stringify } from "yaml";

import type { Contact, Intake } from "./intake.ts";
import { JD_ENUMS } from "../jobs/terms.ts";



/** What an agent or read-posting.ts reads from the posting (see the tailoring skill's job-posting reference). */
export interface ParsedPosting {
  company?: string | undefined;
  role?: string | undefined;
  url?: string | undefined;
  company_website?: string | undefined;
  job_id?: string | undefined;
  city: string;
  work_mode: (typeof JD_ENUMS.workMode)[number];
  role_type: (typeof JD_ENUMS.roleType)[number];
  internship_kind?: (typeof JD_ENUMS.internshipKind)[number] | undefined;
  hours_per_week: number | null;
  start: string | null;
  duration_months: number | null;
  german_required: (typeof JD_ENUMS.german)[number];
  english_required: (typeof JD_ENUMS.english)[number];
  posting_language: "en" | "de";
  address?: string | undefined;
  must_haves: string[];
  nice_to_haves: string[];
  responsibilities: string[];
  screener: { who: string; worries: string[] };
  contact: Contact | null;
}

/** What a posting says of itself, wherever it came from. */
export interface PostingText {
  company: string;
  title: string;
  applyUrl: string;
  description: string;
}

/** The front matter of job_posting.md: the reading of the posting plus the intake answers. */
export function frontMatterFor(posting: Omit<PostingText, "description">, parsed: ParsedPosting, intake: Intake): Record<string, unknown> {
  const fm: Record<string, unknown> = {
    company: parsed.company ?? posting.company,
    role: parsed.role ?? posting.title,
    url: parsed.url ?? posting.applyUrl,
  };
  if (parsed.company_website !== undefined) fm["company_website"] = parsed.company_website;
  if (parsed.job_id !== undefined) fm["job_id"] = parsed.job_id;
  Object.assign(fm, {
    city: parsed.city,
    work_mode: parsed.work_mode,
    role_type: parsed.role_type,
    ...(parsed.internship_kind !== undefined && { internship_kind: parsed.internship_kind }),
    hours_per_week: parsed.hours_per_week,
    start: parsed.start,
    duration_months: parsed.duration_months,
    german_required: parsed.german_required,
    english_required: parsed.english_required,
    cv_lang: intake.cvLang,
    cover_letter: intake.coverLetter,
    send_date: intake.sendDate,
    start_date: intake.startDate,
    posting_language: parsed.posting_language,
  });
  if (parsed.address !== undefined) fm["address"] = parsed.address;
  Object.assign(fm, {
    must_haves: parsed.must_haves,
    nice_to_haves: parsed.nice_to_haves,
    responsibilities: parsed.responsibilities,
    screener: parsed.screener,
    contact: intake.contact,
  });
  return fm;
}

/** Writes job_posting.md: the front matter, then the posting's text as discovery stored it. */
export function writeJobPosting(appDir: string, frontMatter: Record<string, unknown>, posting: Pick<PostingText, "description">): string {
  mkdirSync(appDir, { recursive: true });
  const file = join(appDir, "job_posting.md");
  // The CV commands read it with js-yaml (YAML 1.1), which turns a bare 2026-11-29 into a Date:
  // strings are quoted, as in the tailoring skill's example.
  const yaml = stringify(frontMatter, { lineWidth: 0, defaultStringType: "QUOTE_DOUBLE", defaultKeyType: "PLAIN" }).trimEnd();
  writeFileSync(file, `---\n${yaml}\n---\n\n${posting.description.trim()}\n`, "utf8");
  return file;
}
