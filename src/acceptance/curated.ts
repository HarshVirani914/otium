// Seeds the acceptance run's fictional user as a first import does: the documents of
// examples/user-data/documents (a one-page placeholder PDF for each file its documents.json lists)
// and the profile of the scratch data folder (profile/profile.json), kept in the scratch database. Usage: node src/acceptance/curated.ts <scratch user data directory>

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { PDFDocument } from "pdf-lib";

import { openCoreDatabase, transaction } from "../core/db.ts";
import { readForSeed, seedDocuments } from "../core/documents.ts";
import { PROFILE_FILE } from "../profile/commands.ts";
import { profileShape } from "../profile/profile.ts";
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
  transaction(db, () => saveProfile({ db, who: "cli", reason: "the acceptance user's profile", at }, profileShape.parse({ ...(JSON.parse(readFileSync(join(data, PROFILE_FILE), "utf8")) as object), searches: [ACCEPTANCE_SEARCH] }), 0));
} finally {
  db.close();
}
