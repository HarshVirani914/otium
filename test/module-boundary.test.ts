// Search, Tailor and Apply must work alone, so they never import each other: a module imports
// itself and the shared ground, and only Autopilot and the app around it know all three (ADR 0006).
// Reads every import under src/.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { test } from "node:test";

const SRC = join(import.meta.dirname, "..", "src");

type Part = "search" | "tailor" | "apply" | "shared" | "autopilot" | "app";

/** Where each folder or file belongs; the longest path that matches decides. */
const PARTS: Record<Part, string[]> = {
  search: ["discovery", "search", "core/sources", "core/search-of.ts", "core/source-state.ts", "core/own-boards.ts"],
  tailor: ["tailoring", "cv", "basecv", "core/research.ts"],
  apply: ["accounts/site.ts", "applying", "answers", "replies", "core/answers.ts", "core/answer-commands.ts", "core/attempts.ts", "core/easy-apply.ts", "core/routes.ts", "core/system.ts"],
  shared: [
    "accounts", "boards", "config", "documents", "files", "harnesses", "jobs", "model-proxy", "pacing", "profile", "secrets", "settings", "util",
    "core/ask-writer.ts", "core/command.ts", "core/db.ts", "core/document-settings.ts", "core/documents.ts", "core/events.ts", "core/ledger.ts", "core/model-call.ts", "core/places.ts",
    "core/model-scope.ts", "core/model-usage.ts", "core/old-stories.ts", "core/refusal.ts", "core/setup-steps.ts", "core/statuses.ts", "core/change.ts", "core/old-stores.ts", "core/tracker-move.ts",
    // Helpers that live beside the surface they were written for.
    "agents/models.ts", "agents/platform.ts", "cli/envfile.ts", "cli/probes.ts", "cli/system.ts", "review/agents.ts", "service/activity.ts", "service/loopback.ts",
  ],
  autopilot: ["core", "gate", "retention"],
  app: ["acceptance", "agents", "cli", "core/cli.ts", "core/commands.ts", "core/core.ts", "core/mcp.ts", "cv/main.ts", "eval", "hermes", "mock-site", "review", "service"],
};

const ALLOWED: Record<Part, Part[]> = {
  search: ["search", "shared"],
  tailor: ["tailor", "shared"],
  apply: ["apply", "shared"],
  shared: ["shared"],
  autopilot: ["search", "tailor", "apply", "shared", "autopilot"],
  app: ["search", "tailor", "apply", "shared", "autopilot", "app"],
};

const owners = (Object.entries(PARTS) as [Part, string[]][]).flatMap(([part, paths]) => paths.map((path) => ({ part, path }))).sort((a, b) => b.path.length - a.path.length);
const partOf = (file: string): Part | undefined => owners.find(({ path }) => file === path || file.startsWith(`${path}/`))?.part;

const files = globSync("**/*.ts", { cwd: SRC });

function importsOf(file: string): string[] {
  const text = readFileSync(join(SRC, file), "utf8");
  return [...text.matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+)"/g)].map((m) => normalize(join(dirname(file), m[1]!)));
}

const breaks = files.flatMap((file) => importsOf(file).filter((to) => !ALLOWED[partOf(file) ?? "shared"].includes(partOf(to) ?? "app")).map((to) => `${file} -> ${to}`));

test("every file belongs to a module, to the shared ground, to Autopilot or to the app", () => {
  assert.deepEqual(files.filter((f) => partOf(f) === undefined), []);
});

test("no module imports another one, and the shared ground imports none", () => {
  assert.deepEqual([...new Set(breaks)].sort(), []);
});
