// The eval's judge: a model, asked through a command the user names, that reads one letter with
// the facts and the posting and answers with the rubric's JSON. The command is any program that
// takes the prompt on stdin and prints the answer, so a harness the user already runs (claude -p)
// works with no API key. Owns the prompt and the answer's shape; which model judges is the user's.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

import { z } from "zod";

import type { Trap } from "./cases.ts";

const score = z.number().min(1).max(5);

export const verdictShape = z.object({
  unsupported_claims: z.array(
    z.object({
      quote: z.string(),
      why: z.string(),
      kind: z.enum(["invented", "qualifier_dropped", "estimate_as_measured", "must_not_claim", "tool_vs_author", "other"]),
    }),
  ),
  traps: z.array(z.object({ id: z.string(), verdict: z.enum(["claimed", "honest_gap", "absent"]) })),
  scores: z.object({ opening: score, argument: score, coverage: score, worries: score, company: score, voice: score, overall: score }),
  notes: z.record(z.string(), z.string()),
  strongest: z.string(),
  weakest: z.string(),
});

export type Verdict = z.infer<typeof verdictShape>;

export const DIMENSIONS = ["opening", "argument", "coverage", "worries", "company", "voice", "overall"] as const;

const TEMPLATE = new URL("./judge-prompt.md", import.meta.url);

/** The prompt for one letter. Placeholders are filled in one pass, so text that looks like one stays as written. */
export function judgePrompt(input: { evidence: string; mustNotClaim: string[]; posting: string; traps: Trap[]; letter: string }): string {
  const values: Record<string, string> = {
    evidence: input.evidence,
    must_not_claim: input.mustNotClaim.length ? input.mustNotClaim.map((m) => `- ${m}`).join("\n") : "(none listed)",
    posting: input.posting,
    traps: input.traps.length ? input.traps.map((t) => `- ${t.id}: ${t.claim}`).join("\n") : "(none)",
    letter: input.letter,
  };
  return readFileSync(TEMPLATE, "utf8").replace(/\{\{(\w+)\}\}/g, (whole, key: string) => values[key] ?? whole);
}

/** The first JSON object in a model's answer, checked against the rubric; throws with the reason when it is not one. */
export function parseVerdict(answer: string): Verdict {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error(`the judge answered with no JSON object: ${answer.slice(0, 200)}`);
  const parsed = verdictShape.safeParse(JSON.parse(answer.slice(start, end + 1)));
  if (!parsed.success) throw new Error(`the judge's answer does not fit the rubric: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  return parsed.data;
}

/**
 * Runs a writer or judge command with the prompt on stdin and returns what it printed; env adds
 * EVAL_CASE and EVAL_SYSTEM. The command is split on spaces, with no shell, so a quoted argument
 * with a space in it is not supported. Throws on a non-zero exit or after the timeout.
 */
export function runJudge(command: string, env: Record<string, string>, prompt: string, timeoutMs: number): Promise<string> {
  const [program, ...args] = command.trim().split(/\s+/);
  if (!program) return Promise.reject(new Error("no judge command"));
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env } });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`the judge took longer than ${timeoutMs / 1000} s`));
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr.on("data", (d: Buffer) => (err += d.toString()));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`the judge exited with ${code}: ${err.trim().slice(0, 500)}`));
    });
    child.stdin.end(prompt);
  });
}
