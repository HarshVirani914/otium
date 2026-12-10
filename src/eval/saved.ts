// A judge command for answers given outside the eval: prints the answer saved for the case and
// system the eval names (EVAL_CASE, EVAL_SYSTEM) from eval/answers/{judge}/{system}/{case}.json,
// so a model the eval cannot call (a chat in another provider's app) still gets scored.
// Usage: node src/eval/saved.ts JUDGE

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { dataPaths } from "../config/data-dir.ts";
import { evalDir } from "./cases.ts";

const judge = process.argv[2];
const id = process.env["EVAL_CASE"];
const system = process.env["EVAL_SYSTEM"];
if (!judge || !id || !system) {
  process.stderr.write("usage: node src/eval/saved.ts JUDGE (run by the eval, which sets EVAL_CASE and EVAL_SYSTEM)\n");
  process.exit(2);
}
const file = join(evalDir(dataPaths(process.env).dataDir), "answers", judge, system, `${id}.json`);
try {
  process.stdout.write(readFileSync(file, "utf8"));
} catch {
  process.stderr.write(`no saved answer at ${file}\n`);
  process.exit(1);
}
