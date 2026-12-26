// Changelog extraction for a release: the section of the requested version becomes the
// release notes; an unknown or empty version gives null. And preparing a release: what it writes and refuses.

import assert from "node:assert/strict";
import { test } from "node:test";

import { releaseNotes } from "../scripts/release-notes.ts";
import { prepare } from "../scripts/release.ts";

const CHANGELOG = `# Changelog

## [Unreleased]

### Added

- Next thing.

## [0.2.0] - 2026-12-01

### Fixed

- A fix.

## [0.1.0] - 2026-11-29

### Added

- First thing.

[Unreleased]: https://example.com/compare/v0.2.0...HEAD
[0.1.0]: https://example.com/releases/tag/v0.1.0

## Earlier work

Old.
`;

test("returns one version's section without its heading or the next section", () => {
  assert.equal(releaseNotes(CHANGELOG, "0.2.0"), "### Fixed\n\n- A fix.");
});

test("stops at the link references", () => {
  assert.equal(releaseNotes(CHANGELOG, "0.1.0"), "### Added\n\n- First thing.");
});

test("a missing version and an empty section give null", () => {
  assert.equal(releaseNotes(CHANGELOG, "9.9.9"), null);
  assert.equal(releaseNotes("## [1.0.0]\n\n## [0.9.0]\n- x\n", "1.0.0"), null);
});

const FILES = {
  changelog: CHANGELOG,
  manifest: '{\n  "name": "otium",\n  "version": "0.2.0"\n}\n',
  lock: '{\n  "name": "otium",\n  "version": "0.2.0",\n  "packages": {\n    "": {\n      "version": "0.2.0"\n    },\n    "node_modules/a": {\n      "version": "0.2.0"\n    }\n  }\n}\n',
};

test("preparing a release dates the unreleased notes and sets the version everywhere", () => {
  const out = prepare(FILES, "0.3.0", "2026-12-26");
  assert.equal(releaseNotes(out.changelog, "0.3.0"), "### Added\n\n- Next thing.");
  assert.equal(releaseNotes(out.changelog, "Unreleased"), null, "the next notes start empty");
  assert.match(out.changelog, /^## \[0\.3\.0\] - 2026-12-26$/m);
  assert.match(out.changelog, /^\[Unreleased\]: https:\/\/example\.com\/compare\/v0\.3\.0\.\.\.HEAD\n\[0\.3\.0\]: https:\/\/example\.com\/compare\/v0\.2\.0\.\.\.v0\.3\.0$/m);
  assert.equal(JSON.parse(out.manifest).version, "0.3.0");
  const lock = JSON.parse(out.lock);
  assert.deepEqual([lock.version, lock.packages[""].version, lock.packages["node_modules/a"].version], ["0.3.0", "0.3.0", "0.2.0"]);
});

test("a release is refused without notes, with an older version or with a malformed one", () => {
  const empty = { ...FILES, changelog: CHANGELOG.replace("### Added\n\n- Next thing.\n\n", "") };
  assert.throws(() => prepare(empty, "0.3.0", "2026-12-26"), /no notes/);
  assert.throws(() => prepare(FILES, "0.2.0", "2026-12-26"), /newer than 0\.2\.0/);
  assert.throws(() => prepare(FILES, "0.10", "2026-12-26"), /like 0\.10\.0/);
});
