// Turns a real page the pipeline saw into a test fixture that may be committed, and checks that
// no fixture holds the user's data. `reduce` keeps only what the proof and page checks read
// (visible text, forms, buttons, frames, the attributes runbooks look at), drops scripts and
// tracking, and swaps the user's details and the companies' names for fictional ones. `check`
// refuses any file that still holds a real value. Neither ever prints a real value.
//
//   node scripts/scrub-fixture.ts reduce --in page.html --out test/fixtures/pages/x/page.html [--rename Real=Fictional ...]
//   node scripts/scrub-fixture.ts check [test/fixtures/pages]
//
// The real values are read, read-only, from the user data directory: the profile, the portal
// account addresses and every company and role in the ledger. Without one only the generic
// checks run (foreign mail addresses, long tokens), and `check` says so.

import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";

import { chromium } from "playwright";

/** The fictional user of examples/user-data, who stands in for the real one in every fixture. */
const FICTIONAL = {
  name: "Alex Muster",
  first: "Alex",
  last: "Muster",
  email: "alex@example.com",
  phone: "+49 170 0000000",
  city: "Nuremberg",
  street: "Musterstraße 1",
  postal: "90402",
  linkedin: "https://www.linkedin.com/in/alex-muster",
  github: "https://github.com/alexmuster",
  website: "https://alex.example.com",
};

type Kind = "name" | "first name" | "last name" | "email" | "phone" | "street" | "city" | "linkedin" | "github" | "website" | "photo" | "account address" | "employer" | "school" | "applied company" | "applied role";
interface Real {
  kind: Kind;
  value: string;
  /** Matched anywhere, also inside a longer word, as in a slug or a host name. */
  inside?: boolean;
  /** What it is replaced with when a page is reduced; null where only a rename on the command line knows. */
  with: string | null;
}

const DATA = process.env["AUTOPILOT_DATA"] ?? "";

/** Every value of the user's that a fixture must not hold, longest first so a name is replaced before its parts. */
function realValues(): Real[] | null {
  const path = join(DATA, "otium.db");
  if (!DATA || !existsSync(path)) return null;
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const out: Real[] = [];
    const add = (kind: Kind, value: unknown, replacement: string | null, inside = false): void => {
      // Short values only as whole words: "AB" inside other words says nothing.
      if (typeof value === "string" && value.trim().length >= 2) out.push({ kind, value: value.trim(), with: replacement, inside });
    };
    const row = db.prepare("SELECT data FROM core_profile ORDER BY version DESC LIMIT 1").get() as { data: string } | undefined;
    const p = row ? (JSON.parse(row.data) as Record<string, any>) : {};
    const about = p["about"] ?? {};
    add("name", about.name, FICTIONAL.name);
    const parts = String(about.name ?? "").split(/\s+/).filter((s) => s.length >= 3);
    if (parts.length > 1) {
      add("first name", parts[0], FICTIONAL.first);
      add("last name", parts.at(-1), FICTIONAL.last);
    }
    add("email", about.email, FICTIONAL.email);
    add("phone", about.phone, FICTIONAL.phone);
    add("city", about.city, FICTIONAL.city);
    add("linkedin", about.linkedin, FICTIONAL.linkedin);
    add("github", about.github, FICTIONAL.github);
    add("website", about.website, FICTIONAL.website);
    add("photo", about.photo, "");
    add("street", p["forms"]?.street, FICTIONAL.street);
    for (const e of p["experience"] ?? []) add("employer", e?.company, "Beispiel AG");
    for (const e of p["education"] ?? []) add("school", e?.school, "Example University");
    const settings = db.prepare("SELECT key, value FROM settings WHERE key IN ('pipeline.accounts.address', 'pipeline.accounts.reserve')").all() as { key: string; value: string }[];
    for (const s of settings) add("account address", JSON.parse(s.value), FICTIONAL.email);
    const companies = db.prepare("SELECT DISTINCT company FROM core_ledger").all() as { company: string }[];
    for (const c of companies) {
      add("applied company", c.company, null);
      // A company also shows as a slug or host ("acme-group", "acme.myworkdayjobs.com"): its distinctive words, anywhere.
      for (const word of c.company.split(/[^\p{L}\p{N}]+/u)) if (word.length >= 5 && !GENERIC_WORDS.has(word.toLowerCase())) add("applied company", word, null, true);
    }
    // A role's full title names the posting applied to as surely as the company does.
    const roles = db.prepare("SELECT DISTINCT role FROM core_ledger").all() as { role: string }[];
    for (const r of roles) if (r.role.trim().length >= 20) add("applied role", r.role, null);
    return out.sort((a, b) => b.value.length - a.value.length);
  } finally {
    db.close();
  }
}

/** Words in company names that say nothing about which company it is. */
const GENERIC_WORDS = new Set(["gmbh", "germany", "deutschland", "group", "gruppe", "holding", "europe", "international", "solutions", "technologies", "technology", "services", "software", "systems", "consulting", "digital", "partners", "company", "careers", "engineering", "semiconductors", "munich", "berlin", "hamburg", "europe", "life", "werk", "deutsche", "engines", "partner", "logistik", "robots", "logistics", "energy", "cloud", "labs", "data"]);

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The value as a whole word, any case; a phone also with any spacing between its digits. */
function patternOf(r: Real): RegExp {
  if (r.kind === "phone") {
    const digits = r.value.replace(/\D/g, "").replace(/^(00|0)?49/, "");
    return new RegExp(digits.split("").join("[\\s\\-/().]*"), "g");
  }
  // A name part also where a page glues initials in front of it ("HVName"); only its end must be a word's end.
  // Only its start must begin a word: "acme-group", "acme.myworkdayjobs.com", "acmegroup".
  if (r.inside) return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(r.value)}`, "giu");
  const start = r.kind === "first name" || r.kind === "last name" ? "" : "(?<![\\p{L}\\p{N}])";
  return new RegExp(`${start}${escapeRe(r.value)}(?![\\p{L}\\p{N}])`, "giu");
}

/** Values no fixture may hold whoever's they are: mail addresses off the example domains, and long tokens such as session ids. */
const FOREIGN_MAIL = /[A-Za-z0-9._%+-]+@(?!example\.(com|org|net)\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const TOKEN = /(?<![A-Za-z0-9])[A-Za-z0-9_-]{40,}(?![A-Za-z0-9])/g;
// Ids of postings and applications; the made-up ones in the fixtures start with zeros.
const UUID = /(?<![0-9a-f])(?!00000000-)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f])/gi;

/** Replaces what is known and what looks private; the renames from the command line go first. */
function scrub(text: string, real: Real[], renames: [string, string][]): string {
  let out = text;
  for (const [from, to] of renames) out = out.replace(new RegExp(escapeRe(from), "gi"), to);
  for (const r of real) if (r.with !== null) out = out.replace(patternOf(r), r.with);
  // Long numbers are posting, application and tracking ids, which name the posting applied to.
  return out.replace(FOREIGN_MAIL, "someone@example.org").replace(TOKEN, "TOKEN").replace(UUID, "UUIDPLACEHOLDER").replace(/(?<![\p{L}\p{N}])\d{7,}(?![\p{L}\p{N}])/gu, "1000001").replaceAll("UUIDPLACEHOLDER", "00000000-0000-4000-8000-000000000001");
}

/** What in `text` is still the user's, by kind only. */
function problems(text: string, real: Real[]): string[] {
  const found = new Set<string>();
  for (const r of real) if (patternOf(r).test(text)) found.add(`the user's ${r.kind}`);
  if (FOREIGN_MAIL.test(text)) found.add("a mail address off the example domains");
  if (TOKEN.test(text)) found.add("a token of 40 or more characters");
  if (UUID.test(text)) found.add("a posting or application id");
  FOREIGN_MAIL.lastIndex = 0;
  TOKEN.lastIndex = 0;
  UUID.lastIndex = 0;
  return [...found];
}

/** The attribute values the runbooks recognise a page state by; everything else of `class` is dropped. */
function pageStates(): { attribute: string; value: string }[] {
  const states: { attribute: string; value: string }[] = [];
  for (const file of readdirSync("runbooks")) {
    const text = readFileSync(join("runbooks", file), "utf8");
    for (const m of text.matchAll(/attribute:\s*([\w-]+)\s*\n\s*value:\s*"?([^"\n]+)"?/g)) states.push({ attribute: m[1] as string, value: (m[2] as string).trim() });
  }
  return states;
}

/** Loads the page in a browser of its own, with scripts off and the network shut, and writes out only what the checks read. */
async function reduce(html: string): Promise<string> {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    return await page.evaluate((states) => {
      const DROP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "IMG", "LINK", "META", "TEMPLATE", "VIDEO", "AUDIO", "CANVAS", "PICTURE", "SOURCE", "OBJECT", "EMBED", "BASE", "HEAD", "PATH"]);
      const INTERACTIVE = new Set(["INPUT", "BUTTON", "SELECT", "TEXTAREA", "FORM", "IFRAME", "A", "DIALOG", "LABEL", "OPTION"]);
      const KEEP = new Set(["type", "name", "role", "disabled", "required", "checked", "selected", "for", "method", "open", "hidden", "aria-label", "aria-modal", "aria-hidden", "aria-disabled", "aria-live", "placeholder", "title", "alt"]);
      const BUTTONISH = /^(submit|button|reset)$/i;
      const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const pathOf = (v: string): string => {
        try {
          const u = new URL(v, "https://page.invalid/");
          return u.host === "page.invalid" ? u.pathname : `${u.protocol}//${u.host}${u.pathname}`;
        } catch {
          return "";
        }
      };
      const attrs = (el: Element): string => {
        const out: string[] = [];
        for (const a of Array.from(el.attributes)) {
          const n = a.name.toLowerCase();
          const state = states.find((s) => s.attribute === n);
          if (state && n !== "class") out.push(`${n}="${esc(a.value)}"`);
          else if (n === "class") {
            const kept = a.value.split(/\s+/).filter((c) => states.some((s) => s.attribute === "class" && s.value === c));
            if (kept.length > 0) out.push(`class="${esc(kept.join(" "))}"`);
          } else if (KEEP.has(n)) out.push(a.value === "" ? n : `${n}="${esc(a.value.slice(0, 200))}"`);
          else if (n === "value" && (el.tagName === "BUTTON" || BUTTONISH.test(el.getAttribute("type") ?? ""))) out.push(`value="${esc(a.value.slice(0, 200))}"`);
          else if ((n === "href" || n === "action") && a.value) out.push(`${n}="${esc(pathOf(a.value))}"`);
          else if (n === "src" && el.tagName === "IFRAME") out.push(`src="${esc(pathOf(a.value))}"`);
        }
        return out.length > 0 ? ` ${out.join(" ")}` : "";
      };
      const walk = (node: Node): string => {
        if (node.nodeType === Node.TEXT_NODE) {
          const t = (node.textContent ?? "").replace(/\s+/g, " ");
          return t.trim() === "" ? (t ? " " : "") : esc(t.slice(0, node.parentElement?.tagName === "CODE" ? 300 : 2000));
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return "";
        const el = node as Element;
        if (DROP.has(el.tagName.toUpperCase())) return "";
        const inner = Array.from(el.childNodes).map(walk).join("");
        const a = attrs(el);
        const tag = el.tagName.toLowerCase();
        if (["input", "br", "hr"].includes(tag)) return tag === "input" ? `<input${a}>` : "";
        if (!INTERACTIVE.has(el.tagName) && inner.trim() === "" && a === "") return inner;
        if (!INTERACTIVE.has(el.tagName) && a === "" && ["div", "span", "section", "article", "main", "header", "footer", "nav", "aside", "font", "b", "i", "strong", "em", "small"].includes(tag)) return inner;
        return `<${tag}${a}>${inner}</${tag}>`;
      };
      const title = document.title ? `<title>${esc(document.title)}</title>` : "";
      return `<!doctype html>\n<html><head>${title}</head><body>${Array.from(document.body.childNodes).map(walk).join("")}</body></html>\n`;
    }, pageStates());
  } finally {
    await browser.close();
  }
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  const real = realValues();
  if (command === "reduce") {
    const { values } = parseArgs({ args: rest, options: { in: { type: "string" }, out: { type: "string" }, rename: { type: "string", multiple: true } } });
    if (!values.in || !values.out) throw new Error("reduce needs --in and --out.");
    if (real === null) throw new Error("reduce needs the user data directory (AUTOPILOT_DATA) to know what to replace.");
    const renames = (values.rename ?? []).map((r) => r.split("=") as [string, string]);
    const reduced = scrub(await reduce(readFileSync(values.in, "utf8")), real, renames);
    const left = problems(reduced, real);
    if (left.length > 0) {
      // Nothing half scrubbed is left on disk to be committed by mistake.
      rmSync(values.out, { force: true });
      throw new Error(`refused: the reduced page still holds ${left.join(", ")}; add a --rename for it.`);
    }
    writeFileSync(values.out, reduced);
    console.log(`${values.out}: ${Buffer.byteLength(reduced)} bytes`);
    return;
  }
  if (command === "check") {
    const dir = rest[0] ?? "test/fixtures/pages";
    if (real === null) console.log("No user data directory (AUTOPILOT_DATA): only foreign mail addresses and tokens are checked.");
    const bad = filesUnder(dir).flatMap((file) => problems(readFileSync(file, "utf8"), real ?? []).map((p) => `${file}: holds ${p}`));
    if (bad.length > 0) {
      console.error(bad.join("\n"));
      process.exit(1);
    }
    console.log(`${dir}: no real value found.`);
    return;
  }
  throw new Error("Usage: scrub-fixture.ts reduce --in F --out F [--rename Real=Fictional ...] | check [dir]");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
