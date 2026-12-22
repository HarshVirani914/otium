// An approved base CV for the fixture user and a stand-in writer and judge, so that a run in a
// test can build documents. Holds no test of its own.

import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { contentShape } from "../src/basecv/shape.ts";
import { approve, saveDraft } from "../src/basecv/store.ts";
import { openCoreDatabase, transaction } from "../src/core/db.ts";
import { keptProfile } from "../src/profile/store.ts";

export const BASE_LINE = "Built tools in Python that the team uses every day.";

/** Saves and approves one base CV built from the profile the directory keeps. */
export function seedApprovedBase(data: string): void {
  const db = openCoreDatabase(data);
  try {
    transaction(db, () => {
      const entry = keptProfile(db)!.profile.experience[0]!;
      const c = { db, who: "cli" as const, reason: "the test's base CV", at: new Date().toISOString() };
      const content = contentShape.parse({
        headline: "AI engineer",
        summary: "Builds tools in Python.",
        experience: [{ ref: `experience:${entry.id}`, employer: entry.company, title: entry.title, start: entry.start, end: entry.end, bullets: [{ id: "b1", text: BASE_LINE, from: `experience:${entry.id}` }] }],
        skills: ["Python"],
      });
      approve(c, "ai-engineer", saveDraft(c, "ai-engineer", "AI engineer", ["AI Engineer"], content));
    });
  } finally {
    db.close();
  }
}

/** A command for AUTOPILOT_CLAUDE_COMMAND that picks the seeded base and finds no problem. */
export function baseWriter(dir: string, data: string, problems: string[] = []): string {
  const db = openCoreDatabase(data);
  const ref = `experience:${keptProfile(db)!.profile.experience[0]!.id}`;
  db.close();
  const selection = { base: "ai-engineer", headline: "AI Engineer", summary: "Builds tools in Python.", sections: [{ ref, bullets: ["b1"] }], skills: ["Python"], letter: { salutation: "Dear Hiring Team,", paragraphs: [BASE_LINE], closing: "Kind regards" } };
  const command = join(dir, "base-writer.sh");
  writeFileSync(command, `#!/bin/bash\nin=$(cat)\ncase "$in" in\n"You check a job application"*) echo '${JSON.stringify({ problems })}' ;;\n*) cat <<'ANSWER'\n${JSON.stringify(selection)}\nANSWER\n;;\nesac\n`);
  chmodSync(command, 0o755);
  return command;
}
