// Lists the application folders that hold the same posting twice or more, and with --apply moves
// the older ones to applications/_archive/. Nothing is deleted; without --apply nothing moves.
// Usage: node scripts/tidy-application-folders.ts [--apply]   (data directory: AUTOPILOT_DATA, default ./user)

import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { archiveFolder, duplicateFolders } from "../src/core/application-folders.ts";

const dataDir = resolve(process.env["AUTOPILOT_DATA"] ?? "user");
const apply = process.argv.includes("--apply");
// Folders the ledger or a run points at are never moved.
const db = new DatabaseSync(join(dataDir, "otium.db"), { readOnly: true });
const pinned = new Set([
  ...(db.prepare("SELECT folder FROM core_ledger WHERE folder != ''").all() as { folder: string }[]).map((r) => r.folder.replace(/^applications\//, "")),
  ...(db.prepare("SELECT folder FROM core_applications").all() as { folder: string }[]).map((r) => r.folder),
]);
db.close();
const groups = duplicateFolders(dataDir, pinned);
for (const { canonical, spares } of groups) {
  console.log(`keep  ${canonical}`);
  for (const spare of spares) {
    if (!apply) console.log(`  move ${spare} -> _archive/`);
    else console.log(`  moved ${spare} -> ${archiveFolder(dataDir, `applications/${spare}`) ?? "nothing on disk"}`);
  }
}
console.log(`${groups.length} posting(s) with spare folders, ${groups.reduce((n, g) => n + g.spares.length, 0)} spare folder(s)${apply ? " archived" : "; run with --apply to archive them"}.`);
