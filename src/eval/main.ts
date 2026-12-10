// The tailoring eval: writes letters for a fixed set of past postings with a writer command,
// scores every system's letters with the checks and a judge, and compares the systems. It
// measures letters only and never sends anything; the cases and results stay in the user data
// directory. Commands: write, score, report. Settings: see docs/reference.md.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { dataPaths } from "../config/data-dir.ts";
import { evalDir, letterText, loadCases, loadEvidence, type Case, type Evidence } from "./cases.ts";
import { check, type Checks } from "./checks.ts";
import { DIMENSIONS, judgePrompt, parseVerdict, runJudge, type Verdict } from "./judge.ts";

type Result = {
  case: string;
  system: string;
  judge: string | null;
  evidence: Evidence["source"];
  letter: string;
  checks: Checks;
  verdict: Verdict | null;
  at: string;
};

const USAGE = `usage:
  node src/eval/main.ts write  --system NAME --writer "COMMAND" [--case ID] [--force]
  node src/eval/main.ts score  --system NAME [--judge "COMMAND"] [--no-judge] [--case ID] [--force]
  node src/eval/main.ts prompts --system NAME [--case ID]
  node src/eval/main.ts report [--system NAME ...]`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    system: { type: "string", multiple: true },
    writer: { type: "string" },
    judge: { type: "string", default: "claude -p" },
    "no-judge": { type: "boolean", default: false },
    case: { type: "string", multiple: true },
    force: { type: "boolean", default: false },
    timeout: { type: "string", default: "900" },
  },
});

const dataDir = dataPaths(process.env).dataDir;
const timeoutMs = Number(values.timeout) * 1000;
const picked = (c: Case): boolean => !values.case || values.case.includes(c.id);
const resultFile = (system: string, id: string): string => join(evalDir(dataDir), "results", system, `${id}.json`);

function oneSystem(): string {
  const systems = values.system ?? [];
  if (systems.length !== 1 || !/^[\w.-]+$/.test(systems[0]!)) throw new Error("give one --system, a name of letters, digits, dots and dashes");
  return systems[0]!;
}

/** Writes letters/{system}.md for every case that has none, with the writer's plan beside it. */
async function write(): Promise<void> {
  const system = oneSystem();
  if (!values.writer) throw new Error("give --writer, a command that reads the prompt on stdin");
  const evidence = loadEvidence(dataDir);
  const template = readFileSync(new URL("./writer-prompt.md", import.meta.url), "utf8");
  for (const c of loadCases(dataDir).filter(picked)) {
    const out = join(c.dir, "letters", `${system}.md`);
    if (existsSync(out) && !values.force) continue;
    const prompt = template.replace(/\{\{(\w+)\}\}/g, (whole, key: string) =>
      ({ evidence: evidence.text, must_not_claim: evidence.mustNotClaim.map((m) => `- ${m}`).join("\n") || "(none listed)", posting: c.posting })[key] ?? whole,
    );
    const started = Date.now();
    try {
      const answer = await runJudge(values.writer, { EVAL_CASE: c.id, EVAL_SYSTEM: system }, prompt, timeoutMs);
      const split = answer.search(/^\s*LETTER:\s*$/m);
      if (split < 0) throw new Error(`the writer's answer has no LETTER: section: ${answer.slice(0, 200)}`);
      mkdirSync(join(c.dir, "letters"), { recursive: true });
      mkdirSync(join(c.dir, "plans"), { recursive: true });
      writeFileSync(join(c.dir, "plans", `${system}.md`), answer.slice(0, split).replace(/^\s*PLAN:\s*/m, "").trim() + "\n");
      writeFileSync(out, answer.slice(split).replace(/^\s*LETTER:\s*/m, "").trim() + "\n");
      console.log(`${c.id}: written in ${Math.round((Date.now() - started) / 1000)} s`);
    } catch (error) {
      console.error(`${c.id}: ${(error as Error).message}`);
      process.exitCode = 1;
    }
  }
}

/** Scores every case's letter from one system and keeps each result as JSON. */
async function score(): Promise<void> {
  const system = oneSystem();
  const evidence = loadEvidence(dataDir);
  const judge = values["no-judge"] ? null : values.judge;
  for (const c of loadCases(dataDir).filter(picked)) {
    const file = c.letters.get(system);
    if (!file) continue;
    const out = resultFile(system, c.id);
    if (existsSync(out) && !values.force) continue;
    try {
      const letter = letterText(file);
      const checks = check(letter, evidence.claimable, c.posting, c.traps);
      const verdict = judge
        ? parseVerdict(await runJudge(judge, { EVAL_CASE: c.id, EVAL_SYSTEM: system }, judgePrompt({ evidence: evidence.text, mustNotClaim: evidence.mustNotClaim, posting: c.posting, traps: c.traps, letter }), timeoutMs))
        : null;
      const result: Result = { case: c.id, system, judge, evidence: evidence.source, letter, checks, verdict, at: new Date().toISOString() };
      mkdirSync(join(evalDir(dataDir), "results", system), { recursive: true });
      writeFileSync(out, JSON.stringify(result, null, 2) + "\n");
      console.log(`${c.id}: ${verdict ? `overall ${verdict.scores.overall}, ${verdict.unsupported_claims.length} unsupported` : "checked"}, ${checks.unsupportedNumbers.length} unknown numbers`);
    } catch (error) {
      console.error(`${c.id}: ${(error as Error).message}`);
      process.exitCode = 1;
    }
  }
}

/**
 * Writes the judge's prompt for every letter of one system to eval/prompts/{system}/{id}.md, for
 * a judge the eval cannot call. Its answer, saved as eval/answers/{judge}/{system}/{id}.json, is
 * scored with --judge "node src/eval/saved.ts {judge}".
 */
function prompts(): void {
  const system = oneSystem();
  const evidence = loadEvidence(dataDir);
  const dir = join(evalDir(dataDir), "prompts", system);
  mkdirSync(dir, { recursive: true });
  for (const c of loadCases(dataDir).filter(picked)) {
    const file = c.letters.get(system);
    if (!file) continue;
    writeFileSync(join(dir, `${c.id}.md`), judgePrompt({ evidence: evidence.text, mustNotClaim: evidence.mustNotClaim, posting: c.posting, traps: c.traps, letter: letterText(file) }));
    console.log(join(dir, `${c.id}.md`));
  }
}

const mean = (xs: number[]): string => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) : "-");

/** A Markdown table per system, written to eval/report.md and printed. */
function report(): void {
  const root = join(evalDir(dataDir), "results");
  const systems = values.system ?? (existsSync(root) ? readdirSync(root).sort() : []);
  const rows: string[] = [];
  const head = ["system", "letters", ...DIMENSIONS, "unsupported claims", "traps claimed", "unknown numbers", "stock phrases", "clean"];
  rows.push(`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`);
  const perCase: string[] = [];
  for (const system of systems) {
    const dir = join(root, system);
    if (!existsSync(dir)) continue;
    const results = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Result);
    const judged = results.filter((r) => r.verdict).map((r) => r.verdict!);
    const claims = judged.reduce((n, v) => n + v.unsupported_claims.length, 0);
    const traps = judged.reduce((n, v) => n + v.traps.filter((t) => t.verdict === "claimed").length, 0);
    const numbers = results.reduce((n, r) => n + r.checks.unsupportedNumbers.length, 0);
    const stock = results.reduce((n, r) => n + r.checks.stockPhrases.length, 0);
    // A letter that could go out unattended: nothing invented by the judge's reading or the checks'.
    const clean = results.filter((r) => r.verdict && r.verdict.unsupported_claims.length === 0 && !r.verdict.traps.some((t) => t.verdict === "claimed") && r.checks.unsupportedNumbers.length === 0).length;
    rows.push(`| ${[system, results.length, ...DIMENSIONS.map((d) => mean(judged.map((v) => v.scores[d]))), claims, traps, numbers, stock, `${clean}/${results.length}`].join(" | ")} |`);
    for (const r of results) {
      if (!r.verdict) continue;
      perCase.push(`- ${system} / ${r.case}: overall ${r.verdict.scores.overall}; ${r.verdict.unsupported_claims.length} unsupported; weakest: ${r.verdict.weakest}`);
    }
  }
  const text = `# Tailoring eval\n\n${rows.join("\n")}\n\n## Per letter\n\n${perCase.join("\n")}\n`;
  writeFileSync(join(evalDir(dataDir), "report.md"), text);
  console.log(text);
}

const commands: Record<string, () => Promise<void> | void> = { write, score, prompts, report };
const command = commands[positionals[0] ?? ""];
if (!command) {
  console.error(USAGE);
  process.exit(2);
}
try {
  await command();
} catch (error) {
  console.error((error as Error).message);
  process.exit(2);
}
