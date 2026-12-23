// The environment a command works with: the stored settings under whatever the process sets.

import type { Settings } from "./store.ts";

/** The environment as a run sees it: the stored settings, and over them whatever the process sets. */
export function environmentOf(places: { env: Record<string, string | undefined> }, settings: Settings): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...settings.env() };
  for (const [key, value] of Object.entries(places.env)) if (value) env[key] = value;
  return env;
}
