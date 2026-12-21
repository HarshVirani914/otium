// A settings reader over one YAML file in a document's shape, so that a test can hand a config
// loader the values it needs. It stands in for the store; it merges no defaults.

import { readFileSync } from "node:fs";
import { parse } from "yaml";

import type { SettingsReader } from "../src/settings/source.ts";

/** The reader that answers every document with what `path` holds. */
export function yamlSettings(path: string): SettingsReader {
  return { document: () => (parse(readFileSync(path, "utf8")) ?? {}) as Record<string, unknown> };
}
