// Reads a documents.yml fixture into the rules staging takes, the way the earlier upload rules were
// read, so that the staging tests keep their fixtures. Test only: the product keeps no such file.

import { readFileSync } from "node:fs";

import { parse } from "yaml";
import { z } from "zod";

import { DocumentsError, type DocumentsConfig, type PerLanguage } from "../src/documents/config.ts";
import { JD_ENUMS } from "../src/tailoring/application.ts";
import { errorMessage } from "../src/util/error.ts";

/** One value, or one per language. */
const perLanguage = z.union([
  z.string().min(1),
  z.object({ en: z.string().min(1).optional(), de: z.string().min(1).optional() }).refine((v) => v.en || v.de, "name en or de"),
]);

const schema = z.object({
  documents: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "lower-case letters, digits and hyphens"),
        from: z.enum(["documents", "application"]).default("documents"),
        file: perLanguage,
        name: perLanguage,
        when: z
          .object({
            role_types: z.array(z.enum(JD_ENUMS.roleType)).min(1).optional(),
            cover_letter: z.literal(true).optional(),
          })
          .default({}),
      }),
    )
    .min(1),
  anlagen: z.object({ name: perLanguage, order: z.array(z.string().min(1)).optional() }),
});

export function loadDocuments(path: string): DocumentsConfig {
  let doc: unknown;
  try {
    doc = parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new DocumentsError(`Cannot read the documents config ${path}: ${errorMessage(error)}`);
  }
  return parseDocuments(doc, (problem) => new DocumentsError(`The documents config ${path} is invalid: ${problem}`));
}

/** The rules a documents.yml document holds; throws what `invalid` makes of the first thing wrong with it. */
export function parseDocuments(doc: unknown, invalid: (problem: string) => DocumentsError): DocumentsConfig {
  const parsed = schema.safeParse(doc);
  if (!parsed.success) {
    throw invalid(parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; "));
  }
  const d = parsed.data;

  const ids = d.documents.map((r) => r.id);
  const duplicate = ids.find((id, i) => ids.indexOf(id) !== i);
  if (duplicate) throw invalid(`document ${duplicate} is listed twice`);
  for (const r of d.documents) {
    for (const name of values(r.name)) if (!safeName(name)) throw invalid(`document ${r.id}: name "${name}" must be a plain .pdf file name`);
    if (r.from === "application" && typeof r.file !== "string") throw invalid(`document ${r.id}: a built document has one file, not one per language`);
  }
  for (const name of values(d.anlagen.name)) if (!safeName(name)) throw invalid(`anlagen: name "${name}" must be a plain .pdf file name`);

  // The merged PDF must hold every document, so none is dropped on a single-slot portal.
  const order = d.anlagen.order ?? ids;
  const unknown = order.filter((id) => !ids.includes(id));
  if (unknown.length > 0) throw invalid(`anlagen.order names unknown documents: ${unknown.join(", ")}`);
  const repeated = order.find((id, i) => order.indexOf(id) !== i);
  if (repeated) throw invalid(`anlagen.order names ${repeated} twice`);
  const missing = ids.filter((id) => !order.includes(id));
  if (missing.length > 0) throw invalid(`anlagen.order leaves out ${missing.join(", ")}; list every document`);

  return {
    documents: d.documents.map((r) => ({
      id: r.id,
      from: r.from,
      file: r.file,
      name: r.name,
      roleTypes: r.when.role_types ?? null,
      coverLetter: r.when.cover_letter === true,
      language: null,
    })),
    anlagenName: d.anlagen.name,
    order,
  };
}

function values(value: PerLanguage): string[] {
  return typeof value === "string" ? [value] : Object.values(value).filter((v): v is string => typeof v === "string");
}

function safeName(name: string): boolean {
  return /^[^/\\]+\.pdf$/i.test(name) && !name.startsWith(".");
}
