#!/usr/bin/env node
// npm create otium [folder]: clones the newest release of Otium and starts its setup wizard (./otium init).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

// CREATE_OTIUM_REPO names another repository, for a test or a fork.
const REPO = process.env.CREATE_OTIUM_REPO ?? "https://github.com/HarshVirani914/otium.git";
const major = Number(process.versions.node.split(".")[0]);
if (major < 26) {
  console.error(`Otium needs Node 26 or newer; this is ${process.version}. Update it with: brew upgrade node`);
  process.exit(1);
}
const run = (cmd, args, options = {}) => spawnSync(cmd, args, { stdio: "inherit", ...options });
const isOtium = (d) => existsSync(join(d, "otium")) && existsSync(join(d, "src", "cli", "main.ts"));
// Run again later: reuse the checkout (this folder, or ./otium) instead of cloning a second one.
const named = process.argv[2];
const dir = resolve(named ?? (isOtium(process.cwd()) ? "." : "otium"));
if (isOtium(dir)) {
  console.log(`Otium is already in ${dir}. Starting its setup ...`);
  process.exit(run("./otium", ["init"], { cwd: dir }).status ?? 1);
}
if (existsSync(dir)) {
  console.error(`${dir} already exists and is not an Otium checkout. Pick another folder: npm create otium my-folder`);
  process.exit(1);
}
if (run("git", ["--version"], { stdio: "ignore" }).status !== 0) {
  console.error("Otium needs git. Install it with: xcode-select --install");
  process.exit(1);
}
/** The newest release's tag, by number; a trial version such as v2.0.0-beta.1 is none. */
function newestRelease() {
  const { status, stdout } = spawnSync("git", ["ls-remote", "--tags", "--refs", REPO, "v*"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (status !== 0) return null;
  const versions = stdout.split("\n").map((line) => /\/v(\d+)\.(\d+)\.(\d+)$/.exec(line)?.slice(1).map(Number)).filter(Boolean);
  const newest = versions.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).at(-1);
  return newest ? `v${newest.join(".")}` : null;
}
const tag = newestRelease();
if (tag === null) {
  console.error("Could not read Otium's releases from GitHub. Check your connection and try again.");
  process.exit(1);
}
console.log(`Cloning Otium ${tag.slice(1)} into ${dir} ...`);
if (run("git", ["-c", "advice.detachedHead=false", "clone", "--quiet", "--depth", "1", "--branch", tag, REPO, dir]).status !== 0) process.exit(1);
// `otium update` works on main, and a clone of a tag is on no branch.
if (run("git", ["switch", "--quiet", "-c", "main"], { cwd: dir }).status !== 0) process.exit(1);
console.log("Starting the setup wizard ...");
process.exit(run("./otium", ["init"], { cwd: dir }).status ?? 1);
