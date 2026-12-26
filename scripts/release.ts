// Prepares a release: `npm run release 0.10.0` gives the changelog's unreleased notes that version and
// today's date, and sets it in package.json and package-lock.json. It commits, tags and publishes
// nothing: the release is the tag, pushed once the change is on main (CONTRIBUTING.md).

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { compareVersions, releaseNotes } from "./release-notes.ts";

export interface ReleaseFiles {
  changelog: string;
  manifest: string;
  lock: string;
}

/** The three files as the release `version` has them; throws, in words for the maintainer, when it cannot be one. */
export function prepare(files: ReleaseFiles, version: string, date: string): ReleaseFiles {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`"${version}" is not a version like 0.10.0.`);
  const manifest = JSON.parse(files.manifest) as { version: string };
  const before = manifest.version;
  if (compareVersions(version, before) <= 0) throw new Error(`A release must be newer than ${before}.`);
  if (releaseNotes(files.changelog, "Unreleased") === null) throw new Error("CHANGELOG.md has no notes under [Unreleased]. Write down what changed first.");
  const lock = JSON.parse(files.lock) as { version: string; packages: { "": { version: string } } };
  manifest.version = lock.version = lock.packages[""].version = version;
  const changelog = files.changelog
    .replace("## [Unreleased]\n", `## [Unreleased]\n\n## [${version}] - ${date}\n`)
    .replace(/^\[Unreleased\]: (.*)\/compare\/.*$/m, (_line, repo: string) => `[Unreleased]: ${repo}/compare/v${version}...HEAD\n[${version}]: ${repo}/compare/v${before}...v${version}`);
  const text = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  return { changelog, manifest: text(manifest), lock: text(lock) };
}

if (process.argv[1] === import.meta.filename) {
  const version = process.argv[2] ?? "";
  const root = join(import.meta.dirname, "..");
  const paths = { changelog: join(root, "CHANGELOG.md"), manifest: join(root, "package.json"), lock: join(root, "package-lock.json") };
  const read = (path: string) => readFileSync(path, "utf8");
  try {
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    const out = prepare({ changelog: read(paths.changelog), manifest: read(paths.manifest), lock: read(paths.lock) }, version, today);
    writeFileSync(paths.changelog, out.changelog);
    writeFileSync(paths.manifest, out.manifest);
    writeFileSync(paths.lock, out.lock);
    process.stdout.write(`Prepared ${version}. Read its notes in CHANGELOG.md, then merge this to main and push the tag:\n  git tag v${version} origin/main && git push origin v${version}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
