// A stand-in for the writer and judge models: a command used as AUTOPILOT_CLAUDE_COMMAND that
// keeps the prompts it was sent and answers each in the form asked for: a plan and a letter, a
// CV's summary and bullets, the review of what the checks marked, or the verifier's verdict.

import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const PLAN = "The team needs LLM tools. Python: northwind/delivery-note-tool. Kubernetes: gap. Through-line: a tool dispatchers use.";

export const LETTER = `Dear Hiring Team,

Your team builds ML pipelines, and I built a tool at Northwind that reads delivery notes and fills the shipment form, so dispatchers check 3 fields instead of typing 12.

I added a test set of 40 labelled delivery notes that runs on every change. I have not run Kubernetes in production yet and would learn it with you.

My German is native and my English is Fluent (C1). I would be glad to talk it through with you.

Kind regards`;

/** The claim map of LETTER, as the writer answers it and as it is read back. */
export const CLAIMS = [
  { text: "Your team builds ML pipelines, and I built a tool at Northwind that reads delivery notes and fills the shipment form, so dispatchers check 3 fields instead of typing 12.", from: ["posting", "northwind/delivery-note-tool", "northwind/fields-checked"] },
  { text: "I added a test set of 40 labelled delivery notes that runs on every change.", from: ["northwind/test-set", "northwind/test-set-size"] },
  { text: "My German is native and my English is Fluent (C1).", from: ["profile"] },
];

const MAP = CLAIMS.map((c) => `- ${c.text} [${c.from.join(", ")}]`).join("\n");

export const CV = {
  summary: { text: "Computer science student who builds LLM tools that dispatchers use.", facts: ["northwind/delivery-note-tool"] },
  sections: [
    { story: "northwind", bullets: [{ text: "Built a tool that reads delivery notes and fills the shipment form with Python.", facts: ["northwind/delivery-note-tool"] }] },
    { story: "ticket-triage", bullets: [{ text: "Wrote the pipeline that chunks, embeds and indexes help articles.", facts: ["ticket-triage/indexing"] }] },
    { story: "price-watch", bullets: [{ text: "Built a bike price tracker.", facts: ["price-watch/web-app"] }] },
  ],
};

export interface FakeWriter {
  command: string;
  /** The last letter prompt sent, or null when no letter was asked for. */
  prompt(): string | null;
  /** The last CV prompt sent, or null when no CV was asked for. */
  cvPrompt(): string | null;
  /** Every claim the verifier was asked about, as its whole prompt. */
  verifierPrompts(): string[];
}

export const SUPPORTED = `echo '{"reason": "the sources say so", "supported": true}'`;

/** A review that passes everything it is asked about. */
export const ALL_FINE = `echo '${JSON.stringify({ marks: Array.from({ length: 60 }, (_, i) => ({ n: i + 1, verdict: "fine", reason: "the facts say so" })) })}'`;

/** Writes the fake into `dir`; `script` replaces its answer to a letter prompt, `cv` to a CV prompt, `verdict` to a verifier prompt (which it finds in "$in"). */
export function fakeWriter(dir: string, script = `cat <<'ANSWER'\nPLAN:\n${PLAN}\n\nLETTER:\n${LETTER}\n\nCLAIMS:\n${MAP}\nANSWER`, cv = `cat <<'ANSWER'\n${JSON.stringify(CV)}\nANSWER`, verdict = SUPPORTED, review = "echo 'no review'"): FakeWriter {
  const command = join(dir, "fake-writer.sh");
  const sent = `${command}.stdin`;
  const sentCv = `${command}.cv`;
  const sentClaims = `${command}.claims`;
  mkdirSync(sentClaims, { recursive: true });
  // Prompts arrive at once, so each call reads into a file of its own.
  writeFileSync(command, `#!/bin/bash\nin="${command}.$$"\ncat > "$in"\nif grep -q '^You check one sentence of a job application' "$in"; then\nmv "$in" "${sentClaims}/$$"\nin="${sentClaims}/$$"\n${verdict}\nelif grep -q '^You review a job application' "$in"; then\nrm "$in"\n${review}\nelif grep -q '^You are writing the summary and bullets of a CV' "$in"; then\nmv "$in" "${sentCv}"\n${cv}\nelse\nmv "$in" "${sent}"\n${script}\nfi\n`);
  chmodSync(command, 0o755);
  const read = (file: string): string | null => (existsSync(file) ? readFileSync(file, "utf8") : null);
  const verifierPrompts = (): string[] => readdirSync(sentClaims).map((f) => readFileSync(join(sentClaims, f), "utf8"));
  return { command, prompt: () => read(sent), cvPrompt: () => read(sentCv), verifierPrompts };
}
