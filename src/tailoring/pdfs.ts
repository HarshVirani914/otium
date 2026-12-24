// The PDFs of one folder of documents. Owns the rule that only a PDF directly inside that folder,
// itself directly inside its base, is ever served.

import { readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

const PDF = /^[\w.-]+\.pdf$/i;
const order = (name: string): number => (name === "cv.pdf" ? 0 : name === "cover-letter.pdf" ? 1 : 2);

export const fileShape = z.strictObject({ file: z.string(), bytes: z.number().int() });

/** The real paths of the PDFs in `base`/`folder` by name, the CV and the letter first; none when the folder is not there. */
export function pdfsIn(base: string, folder: string): Map<string, string> {
  let dir: string;
  let names: string[];
  try {
    dir = realpathSync(join(base, folder));
    if (dirname(dir) !== realpathSync(base)) return new Map();
    names = readdirSync(dir);
  } catch {
    return new Map();
  }
  const found = new Map<string, string>();
  for (const name of names.filter((n) => PDF.test(n)).sort((a, b) => order(a) - order(b) || a.localeCompare(b))) {
    const real = realpathSync(join(dir, name));
    // A link that leads elsewhere is not one of the documents.
    if (dirname(real) === dir && statSync(real).isFile()) found.set(name, real);
  }
  return found;
}

/** The PDFs as a command lists them. */
export const filesOf = (pdfs: Map<string, string>): z.infer<typeof fileShape>[] => [...pdfs].map(([file, path]) => ({ file, bytes: statSync(path).size }));
