// Seeds the acceptance run's fictional user with the documents of examples/user-data/documents:
// a one-page placeholder PDF for each file its documents.json lists, imported into the
// scratch database like a user's first import. Usage: node src/acceptance/curated.ts <scratch user data directory>

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { PDFDocument } from "pdf-lib";

import { openCoreDatabase, transaction } from "../core/db.ts";
import { readForSeed, seedDocuments } from "../core/documents.ts";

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
  transaction(db, () => seedDocuments({ db, who: "cli", reason: "the acceptance user's documents", at: new Date().toISOString() }, read));
} finally {
  db.close();
}
