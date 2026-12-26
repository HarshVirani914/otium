// Prints the notes of one version from a Keep a Changelog file, for a GitHub release:
//   node scripts/release-notes.ts CHANGELOG.md 0.1.0
// The notes are the lines under "## [0.1.0] ..." up to the next "## " heading or the link
// references at the end. It exits 1 when the version has no section or the section is empty.
// Also owns what a version is and how two compare, for the release and the update. It needs no npm
// package, as the release workflows run it without installing any.

import { readFileSync } from "node:fs";

/** A release's tag at the end of a line; a trial version such as `v2.0.0-beta.1` is none. */
export const RELEASE_TAG = /(?:^|\/)v(\d+\.\d+\.\d+)$/;

/** Orders `X.Y.Z` versions by number, oldest first. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a.split(".").map(Number), b.split(".").map(Number)];
  return (x[0] ?? 0) - (y[0] ?? 0) || (x[1] ?? 0) - (y[1] ?? 0) || (x[2] ?? 0) - (y[2] ?? 0);
}

/** What every version after `from` up to `to` changed, newest first, one short line a change: its bold words, or its first sentence. */
export function highlights(changelog: string, from: string, to: string): string[] {
  const versions = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\]/gm)].map((m) => m[1] as string);
  const between = versions.filter((v) => compareVersions(v, from) > 0 && compareVersions(v, to) <= 0).sort(compareVersions).reverse();
  return between.flatMap((version) => {
    const items = (releaseNotes(changelog, version) ?? "").split(/^- /m).slice(1);
    return items.map((item) => {
      const text = item.split(/\n(?:\n|#)/)[0]!.replace(/\s+/g, " ").trim();
      const short = /^\*\*(.+?)\*\*/.exec(text)?.[1] ?? text.split(/(?<=[.!?]) /)[0]!;
      return short.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "").replace(/\.$/, "");
    });
  });
}

export function releaseNotes(changelog: string, version: string): string | null {
  const lines = changelog.split("\n");
  const heading = new RegExp(`^## \\[${version.replaceAll(".", "\\.")}\\]`);
  const start = lines.findIndex((l) => heading.test(l));
  if (start === -1) return null;
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ") || /^\[[^\]]+\]: /.test(line)) break;
    body.push(line);
  }
  const text = body.join("\n").trim();
  return text === "" ? null : text;
}

if (process.argv[1] === import.meta.filename) {
  const [file, version] = process.argv.slice(2);
  if (!file || !version) {
    process.stderr.write("usage: node scripts/release-notes.ts <changelog file> <version>\n");
    process.exit(2);
  }
  const notes = releaseNotes(readFileSync(file, "utf8"), version);
  if (notes === null) {
    process.stderr.write(`${file} has no notes for ${version}\n`);
    process.exit(1);
  }
  process.stdout.write(`${notes}\n`);
}
