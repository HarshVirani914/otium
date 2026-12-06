// Preflight check: the upload rules, which staging needs for every job, exist and are valid.
// Owns nothing but the check and what it tells the user; the documents module reads the rules.

import { existsSync } from "node:fs";

import { loadDocuments } from "../../documents/config.ts";
import type { Check } from "./check.ts";

export const documentsConfig: Check = {
  name: "documents config",
  required: true,
  // Uploading a PDF only keeps the file: the rules are what say which files go with a job, and
  // the CV and the cover letter are rules too, so a user who only uploaded sees this first.
  fix: "Add upload rules on the Documents page: one for your CV and one for your cover letter, both built for each job, and one for each PDF you send. Or put a documents.yml in the user data directory and import it there.",
  run({ paths }) {
    if (!existsSync(paths.documentsConfigPath)) {
      throw new Error(`There are no upload rules yet, and no documents.yml at ${paths.documentsConfigPath}. Uploaded PDFs are kept, but nothing says which of them go with a job.`);
    }
    loadDocuments(paths.documentsConfigPath);
  },
};
