// Preflight check: a documents.yml of an earlier version is not left standing for documents
// that were never uploaded, which would send applications without them. Owns nothing but the
// check, and does not read the file.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { hasDocuments } from "../documents.ts";
import type { Check } from "./check.ts";

/** The check for a user data directory that holds a documents.yml, and none for one that does not. */
export function oldDocuments(dataDir: string): Check[] {
  if (!existsSync(join(dataDir, "documents.yml"))) return [];
  return [{
    name: "documents",
    required: true,
    fix: "Upload your PDFs on the Documents page, or remove documents.yml from your data folder if applications need none.",
    run() {
      // Read only: preflight runs while the command's own connection holds the write lock.
      const db = new DatabaseSync(join(dataDir, "otium.db"), { readOnly: true });
      try {
        if (!hasDocuments(db)) throw new Error("documents.yml is no longer read, and no document is uploaded.");
      } finally {
        db.close();
      }
    },
  }];
}
