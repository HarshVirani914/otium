// The harnesses Otium knows: one file each, listed here. Adding a harness is adding its file and one
// line below; nothing else in the code names a harness. Owns the list and the lookup, not how a
// program is found or run (model-call.ts), nor the user's custom harness, which the settings define.

import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { opencode } from "./opencode.ts";
import type { HarnessDefinition } from "./types.ts";

export type { HarnessDefinition, PromptCapability } from "./types.ts";

export const HARNESSES: readonly HarnessDefinition[] = [claude, codex, opencode];

/** The ids that can answer a prompt, in the order of the list. */
export const PROMPT_HARNESS_IDS: readonly string[] = HARNESSES.filter((h) => h.prompt).map((h) => h.id);

/** The harness with this id among `known`, or undefined. */
export function harnessById(id: string, known: readonly HarnessDefinition[] = HARNESSES): HarnessDefinition | undefined {
  return known.find((h) => h.id === id);
}
