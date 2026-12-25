// The one way a CV and cover letter are written for a posting: the approved base CVs, the profile,
// the writer and the judge in, cv.json and cover-letter.json out. An automatic application, the
// documents made for a job on request, `otium cv write` and the eval all come through here, so that
// none of them writes differently. Owns what the writer is given; the writing itself is
// from-base.ts's and the PDFs are the CV commands'.

import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { parse } from "yaml";

import { approvedBases, type Base } from "../basecv/store.ts";
import { macSystem } from "../cli/system.ts";
import type { Places } from "../core/command.ts";
import { openCoreDatabase } from "../core/db.ts";
import { callModel, modelChoice, roleProblem, type ModelChoice, type Role } from "../core/model-call.ts";
import { usageSink } from "../core/model-usage.ts";
import { Refusal } from "../core/refusal.ts";
import { profileText, type Profile } from "../profile/profile.ts";
import { keptProfile } from "../profile/store.ts";
import { environmentOf } from "../settings/environment.ts";
import { partOff } from "../settings/parts.ts";
import { Settings } from "../settings/store.ts";
import { errorMessage } from "../util/error.ts";
import { companyBrief, type BriefPoint } from "./brief.ts";
import type { LetterCheck } from "./checks.ts";
import { CV_SCRIPT, type CvResult, type CvRunner } from "./cv.ts";
import { writeFromBase, type BaseGiven } from "./from-base.ts";

/** A build starts a browser, so one CV command may take this long. */
const CV_TIMEOUT_MS = 300_000;
/** With the CV commands of a build, still inside a task's lease. */
const WRITER_TIMEOUT_MS = 300_000;
/** The judge reads one letter and its sources, so one that takes longer is stuck. */
const JUDGE_TIMEOUT_MS = 120_000;

export type WriterPlaces = Pick<Places, "dataDir" | "env">;

export interface Model {
  model: ModelChoice;
  ask(prompt: string): Promise<string>;
}

/** The two models a write asks. */
export interface Models {
  writer: Model;
  judge: Model;
}

async function askModel(places: WriterPlaces, role: Role, prompt: string): Promise<string> {
  const settings = Settings.open(places.dataDir);
  try {
    const timeoutMs = role === "writer" ? WRITER_TIMEOUT_MS : JUDGE_TIMEOUT_MS;
    return await callModel(role, prompt, { settings, env: environmentOf(places, settings), system: macSystem(), timeoutMs, usage: usageSink(places.dataDir) });
  } finally {
    settings.close();
  }
}

/** The writer and the judge as the settings name them now. */
export function modelsOf(places: WriterPlaces, settings: Settings): Models {
  const of = (role: "writer" | "judge"): Model => ({ model: modelChoice(settings, role), ask: (prompt) => askModel(places, role, prompt) });
  return { writer: of("writer"), judge: of("judge") };
}

/** How the CV commands are run; the settings or the environment may name another CV program. */
export function runnerOf(dataDir: string, env: WriterPlaces["env"]): CvRunner {
  return { dataDir, node: process.execPath, cvScript: env["AUTOPILOT_CV_SCRIPT"] || CV_SCRIPT, timeoutMs: CV_TIMEOUT_MS };
}

/**
 * What the writer wrote and what it was written from; "rules" is a record kept before there was
 * one writer. An application without a cover letter has no letter and no brief.
 */
export type Letter =
  | { by: "writer"; model: ModelChoice; profileVersion: number; base?: { id: string; version: number }; keywords?: { asked: string[]; found: string[] }; checks: LetterCheck[]; cv: { summary: string; sections: { id: string; bullets: string[] }[] }; letter?: string; brief?: BriefPoint[] }
  | { by: "rules"; reason: string };

/** What the writer is given from the database, read before the slow work. */
export interface Evidence {
  /** The profile the user filled in; the documents of a task are written from it alone. */
  own: Profile;
  profileVersion: number;
  profile: string;
  /** The approved base CVs, which a task's documents are written from. */
  bases: Base[];
}

/** The profile and the approved bases as they are now; refused when no profile is kept. */
export function evidenceOf(db: DatabaseSync): Evidence {
  const kept = keptProfile(db);
  if (!kept) throw new Refusal("No profile is kept yet. Fill it in on the Profile page, then run again.");
  return { own: kept.profile, profileVersion: kept.version, profile: profileText(kept.profile), bases: approvedBases(db) };
}

export const NO_BASE = "Approve a base CV on the CVs page: documents are written only from one you approved.";

/** What stands in the way of writing anything, each with what the user does about it; empty when nothing does. */
export function missingToWrite(db: DatabaseSync, places: WriterPlaces): string[] {
  const settings = Settings.open(places.dataDir);
  try {
    const writer = roleProblem("writer", { settings, env: environmentOf(places, settings) });
    const off = partOff(settings, "tailor");
    return [
      ...(off ? [`${off.what} ${off.fix}`] : []),
      ...(keptProfile(db) ? [] : ["No profile is kept yet. Fill it in on the Profile page."]),
      ...(approvedBases(db).length > 0 ? [] : [NO_BASE]),
      ...(writer ? [`The writer cannot be asked: ${writer} Choose another under CVs, Who writes and checks.`] : []),
    ];
  } finally {
    settings.close();
  }
}

type Front = Record<string, unknown>;

/** The front matter of a job_posting.md; empty without one. Throws when it is not YAML. */
export function frontOf(posting: string): Front {
  const front = /^---\n([\s\S]*?)\n---/.exec(posting)?.[1];
  return front ? ((parse(front) as Front | null) ?? {}) : {};
}

const textOf = (front: Front, key: string): string | undefined => (typeof front[key] === "string" ? front[key] : undefined);
const numberOf = (front: Front, key: string): number | null => (typeof front[key] === "number" ? front[key] : null);

/** What the writer is given for a posting, by what its front matter says. */
function givenOf(dataDir: string, evidence: Evidence, posting: string, front: Front, brief: BriefPoint[]): BaseGiven {
  const lang = front["posting_language"] === "de" ? "de" : "en";
  return {
    profile: evidence.own,
    bases: evidence.bases,
    posting,
    postingTitle: textOf(front, "role") ?? posting.match(/^#\s+(.+)$/m)?.[1] ?? "",
    company: String(front["company"] ?? ""),
    brief,
    cvLang: front["cv_lang"] === "de" ? "de" : "en",
    letter: front["cover_letter"] === false ? null : lang,
    postingLang: lang,
    facts: { city: textOf(front, "city"), workMode: textOf(front, "work_mode"), roleType: textOf(front, "role_type"), hoursPerWeek: numberOf(front, "hours_per_week"), durationMonths: numberOf(front, "duration_months") },
    dataDir,
    date: String(front["send_date"] ?? new Date().toISOString().slice(0, 10)),
  };
}

/** Marks a failure with the document it was writing. */
const writing = <T>(what: string, work: Promise<T>): Promise<T> =>
  work.catch((error: unknown) => {
    throw new Error(`The writer could not write the ${what}: ${errorMessage(error)}`);
  });

/** What the build's output says of the checks. */
function saidOf(failures: string[], letter: boolean): string {
  if (failures.length > 0) return failures.map((r) => `· the job waits for the user: ${r}`).join("\n");
  return `✓ ${letter ? "they pass" : "it passes"} the checks`;
}

/**
 * Select: writes cv.json and cover-letter.json into `folder` (relative to the data directory) for
 * the job_posting.md it holds. The CV holds the approved base's lines, the letter its facts, and
 * the judge reads both. A failure is a result with its reason, and leaves neither file.
 */
export async function writeDocuments(dataDir: string, folder: string, given: { frontMatter: Front; brief: BriefPoint[] }, evidence: Evidence, models: Models): Promise<{ result: CvResult; written: Extract<Letter, { by: "writer" }> | null }> {
  const appDir = join(dataDir, folder);
  const answered = (ok: boolean, stdout: string, stderr: string): CvResult => ({
    command: "select",
    exitCode: ok ? 0 : 1,
    ok,
    stdout,
    stderr,
    files: ["cv.json", "cover-letter.json"].filter((n) => existsSync(join(appDir, n))).map((n) => ({ path: join(folder, n), bytes: statSync(join(appDir, n)).size, written: ok })),
  });
  try {
    const posting = readFileSync(join(appDir, "job_posting.md"), "utf8");
    const out = await writeFromBase(appDir, givenOf(dataDir, evidence, posting, given.frontMatter, given.brief), {
      writer: (prompt) => writing("documents", models.writer.ask(prompt)),
      judge: (prompt) => models.judge.ask(prompt),
    });
    const what = out.letter ? "CV and cover letter" : "CV";
    return {
      result: answered(true, `✓ ${what} written from the base CV “${out.base}”\n${saidOf(out.problems, out.letter !== null)}\n`, ""),
      written: {
        by: "writer",
        model: models.writer.model,
        profileVersion: evidence.profileVersion,
        base: { id: out.base, version: out.baseVersion },
        keywords: out.keywords,
        ...(out.letter ? { letter: out.letter, brief: given.brief } : {}),
        checks: [{ check: "claims", failures: out.problems }],
        cv: { summary: out.summary, sections: out.sections.map((s) => ({ id: s.id, bullets: s.bullets })) },
      },
    };
  } catch (error) {
    for (const name of ["cv.json", "cover-letter.json"]) rmSync(join(appDir, name), { force: true });
    return { result: answered(false, "", `✗ ${errorMessage(error)}`), written: null };
  }
}

/**
 * Writes the documents of an application folder the user made by hand; throws without
 * job_posting.md, and says why when nothing was written.
 */
export async function writeByHand(places: WriterPlaces, name: string): Promise<{ ok: boolean; out: string }> {
  const folder = join("applications", basename(name));
  const frontMatter = frontOf(readFileSync(join(places.dataDir, folder, "job_posting.md"), "utf8"));
  const briefFile = join(places.dataDir, folder, "company_brief.json");
  const brief = existsSync(briefFile) ? companyBrief(JSON.parse(readFileSync(briefFile, "utf8"))) : [];
  const db = openCoreDatabase(places.dataDir);
  let evidence: Evidence;
  try {
    evidence = evidenceOf(db);
  } finally {
    db.close();
  }
  if (evidence.bases.length === 0) return { ok: false, out: NO_BASE };
  const settings = Settings.open(places.dataDir);
  let models: Models;
  try {
    models = modelsOf(places, settings);
  } finally {
    settings.close();
  }
  const { result } = await writeDocuments(places.dataDir, folder, { frontMatter, brief }, evidence, models);
  return { ok: result.ok, out: (result.ok ? result.stdout : result.stderr).trimEnd() };
}

/** A letter for a posting and how it was written, for the eval; keeps no file. Throws when no base is approved or no letter came of it. */
export async function letterFor(places: WriterPlaces, evidence: Evidence, posting: string, options: { /** False leaves the judge out, for an eval whose judge reads every letter itself. */ judge?: boolean; brief?: BriefPoint[] } = {}): Promise<{ plan: string; letter: string }> {
  if (evidence.bases.length === 0) throw new Error("no base CV is approved, so there is nothing to write from; draft and approve one on the CVs page");
  const dir = mkdtempSync(join(tmpdir(), "otium-eval-"));
  try {
    const front = { ...frontOf(posting), cover_letter: true };
    const out = await writeFromBase(dir, givenOf(places.dataDir, evidence, posting, front, options.brief ?? []), {
      writer: (prompt) => askModel(places, "writer", prompt),
      judge: options.judge === false ? async () => `{"problems": []}` : (prompt) => askModel(places, "judge", prompt),
    });
    if (!out.letter) throw new Error(`no letter was written: ${out.problems.join("; ") || "the writer gave none"}`);
    return { plan: [`base: ${out.base} v${out.baseVersion}`, `headline: ${out.headline}`, `keywords asked: ${out.keywords.asked.join(", ")}`, `keywords found: ${out.keywords.found.join(", ")}`, ...(out.problems.length ? ["problems left:", ...out.problems.map((p) => `- ${p}`)] : [])].join("\n"), letter: out.letter };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
