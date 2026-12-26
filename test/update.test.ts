// `otium update` and the doctor's version checks, against real git repositories: a bare
// origin with release tags, a clone of it, and the install steps (npm) recorded instead of run.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { loadContext } from "../src/cli/context.ts";
import { macSystem, type System } from "../src/cli/system.ts";
import { newer, runUpdate, updateChecks } from "../src/cli/update.ts";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" }).trim();

/** A bare origin with one commit, a clone of it (the install) and a second clone to push new commits from. */
function repos() {
  const dir = mkdtempSync(join(tmpdir(), "otium-update-"));
  const origin = join(dir, "origin.git");
  const seed = join(dir, "seed");
  const install = join(dir, "install");
  git(dir, "init", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, seed);
  mkdirSync(join(seed, "web/src"), { recursive: true });
  writeFileSync(join(seed, "package.json"), '{"version":"1.0.0"}');
  writeFileSync(join(seed, "CHANGELOG.md"), "# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n\n- First.\n");
  writeFileSync(join(seed, "package-lock.json"), "{}");
  writeFileSync(join(seed, "web/src/a.ts"), "1");
  git(seed, "add", ".");
  git(seed, "commit", "-qm", "first");
  git(seed, "tag", "v1.0.0");
  git(seed, "push", "-q", "origin", "HEAD:main", "v1.0.0");
  git(dir, "clone", "-q", origin, install);
  const push = (file: string, text: string) => {
    mkdirSync(join(seed, file, ".."), { recursive: true });
    writeFileSync(join(seed, file), text);
    git(seed, "add", ".");
    git(seed, "commit", "-qm", file);
    git(seed, "push", "-q", "origin", "HEAD:main");
  };
  /** Releases what is on main as `version`, with `notes` as its changelog section. */
  const release = (version: string, notes = "- **Something new.** More about it.") => {
    const log = readFileSync(join(seed, "CHANGELOG.md"), "utf8");
    writeFileSync(join(seed, "CHANGELOG.md"), log.replace("## [Unreleased]\n", `## [Unreleased]\n\n## [${version}] - 2026-01-02\n\n${notes}\n`));
    writeFileSync(join(seed, "package.json"), JSON.stringify({ version }));
    git(seed, "commit", "-qam", `Release ${version}`);
    git(seed, "tag", `v${version}`);
    git(seed, "push", "-q", "origin", "HEAD:main", `v${version}`);
  };
  // The install is up to date: packages and dashboard built after the sources.
  const later = new Date(Date.now() + 60_000);
  mkdirSync(join(install, "node_modules"), { recursive: true });
  mkdirSync(join(install, "web/dist"), { recursive: true });
  for (const f of ["node_modules/.package-lock.json", "web/dist/index.html"]) {
    writeFileSync(join(install, f), "");
    utimesSync(join(install, f), later, later);
  }
  return { install, origin, dir, push, release };
}

function context(root: string, onPath = true) {
  const ran: string[] = [];
  const real = macSystem();
  const system: System = {
    ...real,
    // No SwiftBar here: an update must not touch the real menu bar plugin of whoever runs the tests.
    exists: (p) => !p.includes("SwiftBar") && real.exists(p),
    which: (c) => (c === "otium" ? (onPath ? "/usr/local/bin/otium" : null) : real.which(c)),
    interactive: async (c, args) => {
      ran.push(`${c} ${args.join(" ")}`);
      return 0;
    },
  };
  return { ctx: loadContext(root, system, {}), ran };
}

test("a clone that is current is reported current and update does nothing", async () => {
  const { install } = repos();
  const { ctx, ran } = context(install);
  const checks = await updateChecks(ctx, { online: true });
  assert.deepEqual(checks.map((c) => [c.label, c.status]), [["otium command", "ok"], ["Version", "ok"]]);
  const said: string[] = [];
  assert.equal(await runUpdate(ctx, (l) => said.push(l)), 0);
  assert.match(said[0] ?? "", /Already on the newest/);
  assert.deepEqual(ran, []);
});

test("doctor warns when a newer version is released, and offline it does not look", async () => {
  const { install, release } = repos();
  const { ctx } = context(install);
  release("1.1.0");
  const version = (checks: Awaited<ReturnType<typeof updateChecks>>) => checks.find((c) => c.label === "Version");
  const offline = version(await updateChecks(ctx, { online: false }));
  assert.equal(offline?.status, "ok");
  assert.match(offline?.detail ?? "", /^1\.0\.0/);
  const online = version(await updateChecks(ctx, { online: true }));
  assert.equal(online?.status, "warn");
  assert.match(online?.detail ?? "", /1\.1\.0 is out, this is 1\.0\.0/);
  assert.equal(online?.fix, "otium update");
});

test("what is merged but not released reaches nobody", async () => {
  const { install, push, release } = repos();
  const { ctx } = context(install);
  push("src.txt", "merged");
  assert.equal((await newer(ctx)).kind, "current");
  assert.equal(await runUpdate(ctx, () => {}), 0);
  assert.equal(existsSync(join(install, "src.txt")), false);
  release("1.1.0");
  push("later.txt", "merged after the release");
  const said: string[] = [];
  assert.equal(await runUpdate(ctx, (l) => said.push(l)), 0);
  assert.match(said[0] ?? "", /Updated 1\.0\.0 to 1\.1\.0/);
  assert.equal(existsSync(join(install, "src.txt")), true);
  assert.equal(existsSync(join(install, "later.txt")), false);
});

test("the newest version is the highest number, not the last tag or a trial version", async () => {
  const { install, release } = repos();
  const { ctx } = context(install);
  release("1.9.0");
  release("1.10.0");
  release("1.9.1");
  release("2.0.0-beta.1");
  const found = await newer(ctx);
  assert.equal(found.version, "1.10.0");
});

test("a copy ahead of the newest release is current, also a shallow one", async () => {
  const { install, origin, dir, push } = repos();
  push("src.txt", "merged");
  git(install, "pull", "-q", "origin", "main");
  assert.equal((await newer(context(install).ctx)).kind, "current");
  const shallow = join(dir, "shallow");
  git(dir, "clone", "-q", "--depth", "1", `file://${origin}`, shallow);
  assert.deepEqual(await newer(context(shallow).ctx), { kind: "current", version: "1.0.0", changes: [], blocked: null });
});

test("a shallow copy of a release updates to the next one", async () => {
  const { origin, dir, push, release } = repos();
  const shallow = join(dir, "shallow");
  git(dir, "clone", "-q", "--depth", "1", "--branch", "v1.0.0", `file://${origin}`, shallow);
  git(shallow, "switch", "-q", "-c", "main");
  push("src.txt", "new");
  release("1.1.0");
  assert.equal(await runUpdate(context(shallow).ctx, () => {}), 0);
  assert.equal(JSON.parse(readFileSync(join(shallow, "package.json"), "utf8")).version, "1.1.0");
});

test("a version that is not on main, or whose tag was moved, is not taken", async () => {
  const { install, dir, release } = repos();
  const { ctx } = context(install);
  const seed = join(dir, "seed");
  git(seed, "switch", "-q", "-c", "side");
  git(seed, "commit", "-q", "--allow-empty", "-m", "never merged");
  git(seed, "tag", "v1.1.0");
  git(seed, "push", "-q", "origin", "v1.1.0");
  assert.equal((await newer(ctx)).kind, "unknown");
  const before = git(install, "rev-parse", "HEAD");
  assert.equal(await runUpdate(ctx, () => {}), 1);
  assert.equal(git(install, "rev-parse", "HEAD"), before);

  git(seed, "switch", "-q", "main");
  release("1.2.0");
  assert.equal((await newer(ctx)).version, "1.2.0");
  git(seed, "commit", "-q", "--allow-empty", "-m", "other");
  git(seed, "tag", "-f", "v1.2.0");
  git(seed, "push", "-qf", "origin", "main", "v1.2.0");
  assert.equal((await newer(ctx)).kind, "unknown");
});

test("update rebuilds the dashboard only when it changed", async () => {
  const { install, push, release } = repos();
  const { ctx, ran } = context(install);
  push("src.txt", "only code");
  release("1.1.0");
  assert.equal(await runUpdate(ctx, () => {}), 0);
  assert.deepEqual(ran, ["npm ci --no-audit --no-fund"], "a release changes package.json");

  ran.length = 0;
  push("web/src/a.ts", "2");
  release("1.2.0");
  assert.equal(await runUpdate(ctx, () => {}), 0);
  assert.deepEqual(ran, ["npm ci --no-audit --no-fund", "npm run build:web"]);
});

test("update refuses uncommitted changes to tracked files and other branches", async () => {
  const { install, release } = repos();
  const { ctx } = context(install);
  release("1.1.0");
  writeFileSync(join(install, "package.json"), '{"version":"1.0.0","edited":true}');
  const said: string[] = [];
  assert.equal(await runUpdate(ctx, (l) => said.push(l)), 1);
  assert.match(said.join(" "), /uncommitted/);
  git(install, "checkout", "-q", "--", "package.json");
  git(install, "switch", "-q", "-c", "mine");
  said.length = 0;
  assert.equal(await runUpdate(ctx, (l) => said.push(l)), 1);
  assert.match(said.join(" "), /branch mine/);
});

test("packages that do not install are said to be what went wrong, last", async () => {
  const { install, release } = repos();
  const { ctx } = context(install);
  ctx.system.interactive = async () => 1;
  release("1.1.0");
  const said: string[] = [];
  assert.equal(await runUpdate(ctx, (l) => said.push(l)), 1);
  assert.match(said.at(-1) ?? "", /packages could not be installed/);
});

test("a copy that is not a git clone says how to reinstall", async () => {
  const dir = mkdtempSync(join(tmpdir(), "otium-update-"));
  const { ctx } = context(dir);
  const said: string[] = [];
  assert.equal(await runUpdate(ctx, (l) => said.push(l)), 1);
  assert.match(said[0] ?? "", /npm create otium/);
  assert.deepEqual((await updateChecks(ctx, { online: true })).map((c) => c.label), ["otium command"]);
});

test("doctor warns when the otium command is not on the PATH, and the fix is the init step that links it", async () => {
  const { install } = repos();
  const checks = await updateChecks(context(install, false).ctx, { online: false });
  assert.deepEqual(checks.map((c) => [c.label, c.status]), [["otium command", "warn"], ["Version", "ok"]]);
  assert.equal(checks[0]?.fix, "./otium init finish");
});

test("doctor warns when the packages or the dashboard are older than their sources", async () => {
  const { install } = repos();
  const { ctx } = context(install);
  const later = new Date(Date.now() + 120_000);
  for (const f of ["package-lock.json", "web/src/a.ts"]) utimesSync(join(install, f), later, later);
  const labels = (await updateChecks(ctx, { online: false })).filter((c) => c.status === "warn").map((c) => c.label);
  assert.deepEqual(labels, ["npm packages", "Dashboard build"]);
});

test("the app is told the newer version and its notes, and nothing is changed", async () => {
  const { install, release } = repos();
  const { ctx, ran } = context(install);
  assert.deepEqual(await newer(ctx), { kind: "current", version: "1.0.0", changes: [], blocked: null });
  release("1.1.0", "### Added\n\n- **A Jobs page.** Search every job.\n\n### Fixed\n\n- The `cv` command reads a file\n  given by path. It did not.");
  release("1.2.0", "- **Undo.** Back takes one step.");
  const before = git(install, "rev-parse", "HEAD");
  assert.deepEqual(await newer(ctx), { kind: "newer", version: "1.2.0", changes: ["Undo", "A Jobs page", "The cv command reads a file given by path"], blocked: null });
  assert.equal(git(install, "rev-parse", "HEAD"), before);
  assert.deepEqual(ran, []);
});

test("what would stop an update is known before anything is stopped for it", async () => {
  const { install, release } = repos();
  const { ctx } = context(install);
  release("1.1.0");
  writeFileSync(join(install, "package.json"), '{"version":"1.0.0","edited":true}');
  assert.match((await newer(ctx)).blocked ?? "", /uncommitted/);
  git(install, "commit", "-qam", "my own");
  assert.match((await newer(ctx)).blocked ?? "", /not in 1\.1\.0/);
  git(install, "switch", "-q", "-c", "mine");
  assert.match((await newer(ctx)).blocked ?? "", /branch mine/);
  git(install, "switch", "-q", "main");
  git(install, "remote", "set-url", "origin", join(install, "gone.git"));
  assert.deepEqual(await newer(ctx), { kind: "unknown", version: null, changes: [], blocked: null });
});

test("an update copies the database first, keeps the last three such copies, and is not made without one", async () => {
  const { install, release } = repos();
  const { ctx } = context(install);
  const data = ctx.paths.dataDir;
  mkdirSync(data, { recursive: true });
  const db = new DatabaseSync(join(data, "otium.db"));
  db.exec("CREATE TABLE t (n INTEGER); INSERT INTO t VALUES (7)");
  db.close();
  assert.equal(await runUpdate(ctx, () => {}), 0);
  assert.equal(existsSync(join(data, "backup")), false, "nothing new, so nothing to protect from");
  mkdirSync(join(data, "backup"));
  writeFileSync(join(data, "backup", "otium-2020-01-01.db"), "the user's own");
  for (let i = 0; i < 4; i++) {
    release(`1.1.${i}`);
    assert.equal(await runUpdate(ctx, () => {}), 0);
  }
  const copies = readdirSync(join(data, "backup")).sort();
  assert.equal(copies.filter((f) => f.startsWith("before-update-")).length, 3);
  assert.ok(copies.includes("otium-2020-01-01.db"));
  const last = new DatabaseSync(join(data, "backup", copies.filter((f) => f.startsWith("before-update-")).at(-1) as string), { readOnly: true });
  assert.equal((last.prepare("SELECT n FROM t").get() as { n: number }).n, 7);
  last.close();

  release("1.2.0");
  writeFileSync(join(data, "otium.db"), "not a database");
  const head = git(install, "rev-parse", "HEAD");
  const said: string[] = [];
  assert.equal(await runUpdate(ctx, (l) => said.push(l)), 1);
  assert.match(said.join(" "), /No backup was made/);
  assert.equal(git(install, "rev-parse", "HEAD"), head);
});

test("the installer takes the newest release and leaves it on main", () => {
  const { origin, dir, push, release } = repos();
  push("src/cli/main.ts", "");
  push("otium", "#!/bin/sh\necho \"setup $1\"\n");
  release("1.1.0");
  push("later.txt", "merged after the release");
  const target = join(dir, "fresh");
  const installer = join(import.meta.dirname, "../packages/create-otium/bin/create-otium.js");
  // The setup itself is not this test's: the stand-in is not executable, so starting it fails.
  spawnSync(process.execPath, [installer, target], { env: { ...process.env, CREATE_OTIUM_REPO: `file://${origin}` }, encoding: "utf8" });
  assert.equal(JSON.parse(readFileSync(join(target, "package.json"), "utf8")).version, "1.1.0");
  assert.equal(existsSync(join(target, "later.txt")), false);
  assert.equal(git(target, "rev-parse", "--abbrev-ref", "HEAD"), "main");
});
