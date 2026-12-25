// One question to the writer role from a command: opens the settings, asks and closes them, and reads
// the JSON object out of the answer. Owns the time it may take; which model answers is model-call.ts's.

import { macSystem } from "../cli/system.ts";
import { environmentOf } from "../settings/environment.ts";
import { Settings } from "../settings/store.ts";
import { callModel } from "./model-call.ts";
import { usageSink } from "./model-usage.ts";
import type { Places } from "./places.ts";

const TIMEOUT_MS = 300_000;

/** The writer's answer; throws a ModelCallError saying why there is none. */
export async function askWriter(places: Places, prompt: string): Promise<string> {
  const settings = Settings.open(places.dataDir);
  try {
    return await callModel("writer", prompt, { settings, env: environmentOf(places, settings), system: macSystem(), timeoutMs: TIMEOUT_MS, usage: usageSink(places.dataDir) });
  } finally {
    settings.close();
  }
}

/** The JSON object in a model's answer, which may be wrapped in a code fence or a sentence; null when there is none. */
export function answerOf(raw: string): Record<string, unknown> | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    // What starts with a brace and parses is an object.
    return JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}
