// Seeds the acceptance run's fictional user as a first import does: the documents of
// examples/user-data/documents (a one-page placeholder PDF for each file its documents.json lists)
// and the profile and story cards of the scratch data folder, kept in the scratch database. Usage: node src/acceptance/curated.ts <scratch user data directory>

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { PDFDocument } from "pdf-lib";

import { openCoreDatabase, transaction } from "../core/db.ts";
import { readForSeed, seedDocuments } from "../core/documents.ts";
import { importFacts } from "../core/facts.ts";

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
  transaction(db, () => importFacts({ db, who: "cli", reason: "the acceptance user's profile", at }, data, {}));
} finally {
  db.close();
}
