// How much of what the eval's judge found does the verifier find too: asks it about every
// sentence of one system's scored letters and compares with the judge's unsupported claims.
// Eval letters carry no claim map, so each sentence is given all the facts as its sources.
// Usage: node src/eval/recall.ts SYSTEM [--judge "COMMAND"] [--case ID]. It writes
// {data}/eval/verifier/SYSTEM.json, which holds personal data, and prints counts only.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { dataPaths } from "../config/data-dir.ts";
import { readVerdict, verifierPrompt } from "../tailoring/verifier.ts";
import { evalDir, loadCases, loadEvidence } from "./cases.ts";
import { runJudge, type Verdict } from "./judge.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    judge: { type: "string", default: "claude -p --safe-mode --strict-mcp-config --no-session-persistence --model haiku" },
    case: { type: "string", multiple: true },
  },
});
const system = positionals[0];
if (!system) {
  console.error('usage: node src/eval/recall.ts SYSTEM [--judge "COMMAND"] [--case ID]');
  process.exit(2);
}

const dataDir = dataPaths(process.env).dataDir;
const evidence = loadEvidence(dataDir);

/** The sentences of a letter's body, each with its paragraph: not the greeting or closing, which claim nothing. */
const sentencesOf = (letter: string): { text: string; context: string }[] =>
  letter
    .split(/\n\s*\n/)
    .slice(1, -1)
    .flatMap((context) => context.split(/(?<=[.!?])\s+(?=[\p{Lu}„“"])/u).map((s) => ({ text: s.trim(), context })))
    .filter((s) => s.text);

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Whether a sentence holds the judge's quote, or a stretch of it where the quote runs over two sentences. */
function holds(sentence: string, quote: string): boolean {
  const s = plain(sentence);
  const q = plain(quote);
  if (s.includes(q) || q.includes(s)) return true;
  for (let at = 0; at + 40 <= q.length; at += 10) if (s.includes(q.slice(at, at + 40))) return true;
  return false;
}

type Sentence = { text: string; supported: boolean; reason: string };

const results = join(evalDir(dataDir), "results", system);
if (!existsSync(results)) throw new Error(`no scored letters at ${results}`);
const ids = loadCases(dataDir).map((c) => c.id).filter((id) => !values.case || values.case.includes(id));
const cases: { case: string; sentences: Sentence[]; found: { quote: string; kind: string; why: string; flagged: boolean; matched: boolean }[] }[] = [];

for (const file of readdirSync(results).sort()) {
  const id = file.replace(/\.json$/, "");
  if (!ids.includes(id)) continue;
  const { letter, verdict } = JSON.parse(readFileSync(join(results, file), "utf8")) as { letter: string; verdict: Verdict | null };
  if (!verdict) continue;
  const texts = sentencesOf(letter);
  const posting = loadCases(dataDir).find((c) => c.id === id)!.posting;
  const sentences = new Array<Sentence>(texts.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < texts.length) {
        const at = next++;
        const prompt = verifierPrompt({ ...texts[at]!, sources: [`=== the candidate's facts\n${evidence.claimable}`, `=== the job posting\n${posting}`] }, evidence.mustNotClaim);
        sentences[at] = { text: texts[at]!.text, ...readVerdict(await runJudge(values.judge, {}, prompt, 300_000)) };
      }
    }),
  );
  const found = verdict.unsupported_claims.map(({ quote, kind, why }) => {
    const about = sentences.filter((s) => holds(s.text, quote));
    return { quote, kind, why, matched: about.length > 0, flagged: about.some((s) => !s.supported) };
  });
  cases.push({ case: id, sentences, found });
  console.log(`${id}: judge found ${found.length}, verifier found ${found.filter((f) => f.flagged).length} of them; flagged ${sentences.filter((s) => !s.supported).length} of ${sentences.length} sentences`);
}

const found = cases.flatMap((c) => c.found);
const share = (list: typeof found): string => `${list.filter((f) => f.flagged).length} of ${list.length}`;
console.log(`\nrecall: ${share(found)}`);
for (const kind of [...new Set(found.map((f) => f.kind))].sort()) console.log(`  ${kind}: ${share(found.filter((f) => f.kind === kind))}`);
console.log(`not matched to any sentence: ${found.filter((f) => !f.matched).length}`);
const sentences = cases.flatMap((c) => c.sentences);
console.log(`sentences flagged: ${sentences.filter((s) => !s.supported).length} of ${sentences.length}`);
console.log(`letters held: ${cases.filter((c) => c.sentences.some((s) => !s.supported)).length} of ${cases.length}`);

const out = join(evalDir(dataDir), "verifier");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, `${system}.json`), JSON.stringify({ judge: values.judge, cases }, null, 2) + "\n");
