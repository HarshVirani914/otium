// Seeds the acceptance run's fictional user as a first setup leaves one: the documents of
// examples/user-data/documents (a one-page placeholder PDF for each file its documents.json lists)
// and the profile of the scratch data folder (profile/profile.json), an approved base CV made of that profile's own lines, and an agent chosen,
// all kept in the scratch database. Usage: node src/acceptance/curated.ts <scratch user data directory> [agent under test]

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { PDFDocument } from "pdf-lib";

import { contentShape } from "../basecv/shape.ts";
import { approve, saveDraft } from "../basecv/store.ts";
import { openCoreDatabase, transaction } from "../core/db.ts";
import { readForSeed, seedDocuments } from "../core/documents.ts";
import { PROFILE_FILE } from "../profile/commands.ts";
import { profileShape } from "../profile/profile.ts";
import { Settings } from "../settings/store.ts";
import { ACCEPTANCE_SEARCH } from "./config.ts";
import { saveProfile } from "../profile/store.ts";

const data = process.argv[2];
if (!data) throw new Error("Usage: node src/acceptance/curated.ts <scratch user data directory>");

const folder = join(data, "documents");
const listed = JSON.parse(readFileSync(join(folder, "documents.json"), "utf8")) as { files: { file: string }[] };
const blank = await PDFDocument.create();
blank.addPage();
const bytes = await blank.save();
mkdirSync(folder, { recursive: true });
for (const { file } of listed.files) writeFileSync(join(folder, file), bytes, { flag: "wx" });

const read = await readForSeed(folder);
const db = openCoreDatabase(data);
try {
  const at = new Date().toISOString();
  transaction(db, () => seedDocuments({ db, who: "cli", reason: "the acceptance user's documents", at }, read));
  const profile = profileShape.parse({ ...(JSON.parse(readFileSync(join(data, PROFILE_FILE), "utf8")) as object), searches: [ACCEPTANCE_SEARCH] });
  transaction(db, () => {
    const c = { db, who: "cli" as const, reason: "the acceptance user's profile", at };
    saveProfile(c, profile, 0);
    const title = profile.experience[0]?.title ?? "Engineer";
    const experience = profile.experience.map((e) => ({
      ref: `experience:${e.id}`, employer: e.company, title: e.title, start: e.start, end: e.end,
      bullets: e.what.split(/\n+/).map((l) => l.replace(/^[-*\s]+/, "").trim()).filter(Boolean).slice(0, 5).map((text) => ({ id: "b0", text: text.slice(0, 400), from: `experience:${e.id}` })),
    }));
    let n = 0;
    for (const e of experience) for (const b of e.bullets) b.id = `b${++n}`;
    const content = contentShape.parse({ headline: title, summary: profile.about.headline || title, experience, skills: profile.skills.slice(0, 12) });
    approve(c, "acceptance", saveDraft(c, "acceptance", "Acceptance", [title], content));
  });
} finally {
  db.close();
}

// The launcher starts the agent under test itself, so Otium must have it chosen and never start it.
// Claude Code checks letters and reads mail too, so that its run needs no model endpoint.
const settings = Settings.open(data);
try {
  const own = process.argv[3] === "claude" ? { "agent.start": "claude", "models.judge": "claude", "models.mail": "claude" } : { "agent.start": "hermes" };
  settings.apply({ set: { ...own, "agent.wake_minutes": 0 } }, "acceptance");
} finally {
  settings.close();
}
