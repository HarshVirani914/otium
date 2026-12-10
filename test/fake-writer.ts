// A stand-in for the writer model: a command used as AUTOPILOT_CLAUDE_COMMAND that keeps the
// prompt it was sent and answers with a plan and a letter in the form the writer step asks for.

import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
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

export interface FakeWriter {
  command: string;
  /** The last prompt sent, or null when the writer was never called. */
  prompt(): string | null;
}

/** Writes the fake into `dir`; `script` replaces what it does after reading the prompt. */
export function fakeWriter(dir: string, script = `cat <<'ANSWER'\nPLAN:\n${PLAN}\n\nLETTER:\n${LETTER}\n\nCLAIMS:\n${MAP}\nANSWER`): FakeWriter {
  const command = join(dir, "fake-writer.sh");
  const sent = `${command}.stdin`;
  writeFileSync(command, `#!/bin/bash\ncat > "${sent}"\n${script}\n`);
  chmodSync(command, 0o755);
  return { command, prompt: () => (existsSync(sent) ? readFileSync(sent, "utf8") : null) };
}
