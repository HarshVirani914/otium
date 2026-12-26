// `otium update` and the doctor's "is this copy current" checks: whether a newer version is
// released than the clone has, whether the installed packages or the dashboard build are older than
// their sources, and the update that fixes all three. A release is a tag `vX.Y.Z`; what is merged
// after it reaches nobody. Works on a git clone only; changes nothing the user wrote (data,
// autopilot.env and runs/ are untracked), and copies the database first.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import type { Newer } from "../../app/src/updates.ts";
import { compareVersions, highlights, RELEASE_TAG } from "../../scripts/release-notes.ts";
import { backUpBeforeUpdate } from "../core/backup.ts";
import { errorMessage } from "../util/error.ts";
import type { Check } from "./checks.ts";
import type { Context } from "./context.ts";
import { refreshApp } from "./app.ts";
import { refreshMenubar } from "./menubar.ts";

const BRANCH = "main";
const GIT_ENV = { GIT_TERMINAL_PROMPT: "0" };

export type Position =
  | { kind: "no-git" }
  | { kind: "other-branch"; branch: string }
  | { kind: "unknown"; reason: string }
  | { kind: "current"; version: string }
  | { kind: "behind"; version: string; newest: string };

async function git(ctx: Context, ...args: string[]): Promise<{ code: number; out: string }> {
  const r = await ctx.system.run("git", args, { cwd: ctx.root, env: GIT_ENV });
  return { code: r.code, out: r.stdout.trim() };
}

function versionHere(ctx: Context): string {
  return (JSON.parse(readFileSync(join(ctx.root, "package.json"), "utf8")) as { version?: string }).version ?? "0.0.0";
}

/**
 * Where this clone stands against the newest release. `ask` asks the remote and fetches a newer release;
 * without it the tags already here are used. Versions are compared, not commits: a shallow clone does not
 * know the history that would say it already holds an older tag.
 */
export async function position(ctx: Context, ask: boolean): Promise<Position> {
  if (!ctx.system.exists(join(ctx.root, ".git"))) return { kind: "no-git" };
  const branch = (await git(ctx, "rev-parse", "--abbrev-ref", "HEAD")).out;
  if (branch !== BRANCH) return { kind: "other-branch", branch };
  const listed = ask ? await git(ctx, "ls-remote", "--tags", "--refs", "origin", "v*") : await git(ctx, "tag", "--list", "v*");
  if (listed.code !== 0) return { kind: "unknown", reason: "could not reach the remote" };
  const newest = listed.out.split("\n").map((line) => RELEASE_TAG.exec(line)?.[1]).filter((v) => v !== undefined).sort(compareVersions).at(-1);
  const version = versionHere(ctx);
  if (newest === undefined || compareVersions(newest, version) <= 0) return { kind: "current", version };
  const tag = `refs/tags/v${newest}`;
  if (ask) {
    // No force on the tag: a release that was moved after this copy saw it is refused.
    if ((await git(ctx, "fetch", "--quiet", "--no-tags", "origin", `${tag}:${tag}`, `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`)).code !== 0) return { kind: "unknown", reason: "could not fetch the new version" };
    // As the Release workflow does, so a tag alone cannot bring in code that never reached main.
    if ((await git(ctx, "merge-base", "--is-ancestor", tag, `refs/remotes/origin/${BRANCH}`)).code !== 0) return { kind: "unknown", reason: `version ${newest} is not on ${BRANCH}, so it is not trusted` };
  }
  return { kind: "behind", version, newest };
}

/** Why this copy cannot be updated as it stands, in words for the user, or null. */
async function blockedBy(ctx: Context, at: Position): Promise<string | null> {
  if (at.kind === "no-git") return "This copy is not a git clone, so it cannot update itself. Install again with: npm create otium";
  if (at.kind === "other-branch") return `You are on branch ${at.branch}; otium update works on ${BRANCH}. Switch with: git switch ${BRANCH}`;
  if (at.kind !== "behind") return null;
  if ((await git(ctx, "status", "--porcelain", "--untracked-files=no")).out !== "") {
    return "You have uncommitted changes to files Otium ships. Commit or stash them, then run otium update again.";
  }
  return (await git(ctx, "merge-base", "--is-ancestor", "HEAD", `refs/tags/v${at.newest}`)).code === 0 ? null : `This copy has commits that are not in ${at.newest}, so it cannot be updated by itself.`;
}

/** `otium update --check`, for the Mac app: the newer version that is out, its notes and what stands in the way. Changes nothing but the tags git knows. */
export async function newer(ctx: Context): Promise<Newer> {
  const at = await position(ctx, true);
  const blocked = await blockedBy(ctx, at);
  if (at.kind === "current") return { kind: "current", version: at.version, changes: [], blocked };
  if (at.kind !== "behind") return { kind: "unknown", version: null, changes: [], blocked };
  const changelog = await git(ctx, "show", `refs/tags/v${at.newest}:CHANGELOG.md`);
  return { kind: "newer", version: at.newest, changes: highlights(changelog.out, at.version, at.newest), blocked };
}

function newest(path: string): number {
  if (!existsSync(path)) return 0;
  const s = statSync(path);
  if (!s.isDirectory()) return s.mtimeMs;
  let latest = 0;
  for (const name of readdirSync(path)) latest = Math.max(latest, newest(join(path, name)));
  return latest;
}

/** What is installed or built from older sources than the checkout has: the npm packages and the dashboard. */
export function stale(root: string): { packages: boolean; web: boolean } {
  const older = (source: string[], product: string) => existsSync(product) && Math.max(...source.map(newest)) > newest(product);
  const packages = older([join(root, "package-lock.json")], join(root, "node_modules", ".package-lock.json"));
  const dist = join(root, "web", "dist", "index.html");
  const web = !existsSync(dist) || older([join(root, "web", "src"), join(root, "web", "index.html"), join(root, "web", "package-lock.json")], dist);
  return { packages, web };
}

/** The doctor's "Otium" section: the command on the PATH, a newer release, packages or dashboard build out of date. */
export async function updateChecks(ctx: Context, options: { online: boolean }): Promise<Check[]> {
  const S = "Otium";
  const fix = "otium update";
  const out: Check[] = [];
  out.push(
    ctx.system.which("otium")
      ? { section: S, label: "otium command", status: "ok" }
      : { section: S, label: "otium command", status: "warn", detail: "not on your PATH, so it only works as ./otium in this folder", fix: "./otium init finish" },
  );
  const at = await position(ctx, options.online);
  if (at.kind === "behind") {
    out.push({ section: S, label: "Version", status: "warn", detail: `${at.newest} is out, this is ${at.version}`, fix });
  } else if (at.kind === "current") {
    out.push({ section: S, label: "Version", status: "ok", detail: `${at.version}, up to date` });
  } else if (at.kind === "other-branch") {
    out.push({ section: S, label: "Version", status: "ok", detail: `on branch ${at.branch}, not compared with the releases` });
  } else if (at.kind === "unknown") {
    out.push({ section: S, label: "Version", status: "warn", detail: `not checked: ${at.reason}` });
  }
  if (at.kind === "no-git") return out;
  const s = stale(ctx.root);
  if (s.packages) out.push({ section: S, label: "npm packages", status: "warn", detail: "older than package-lock.json", fix });
  if (s.web) out.push({ section: S, label: "Dashboard build", status: "warn", detail: "missing or older than web/src", fix });
  return out;
}

/** `otium update`: copy the database, fast-forward to the newest release, then reinstall packages and rebuild the dashboard where they are behind. Returns the exit code. */
export async function runUpdate(ctx: Context, say: (line: string) => void): Promise<number> {
  const at = await position(ctx, true);
  const blocked = await blockedBy(ctx, at);
  if (blocked !== null) return say(blocked), 1;
  if (at.kind === "unknown") {
    say(`Cannot update: ${at.reason}.`);
    return 1;
  }
  const before = (await git(ctx, "rev-parse", "HEAD")).out;
  let changed: string[] = [];
  if (at.kind === "behind") {
    try {
      backUpBeforeUpdate(ctx.paths.dataDir, new Date().toISOString());
    } catch (error) {
      say(`${errorMessage(error)}. Nothing was updated.`);
      return 1;
    }
    const merge = await ctx.system.run("git", ["merge", "--ff-only", "--quiet", `refs/tags/v${at.newest}`], { cwd: ctx.root, env: GIT_ENV });
    if (merge.code !== 0) {
      say(`git could not move this copy to ${at.newest}: ${merge.stderr.trim()}`);
      return 1;
    }
    const after = (await git(ctx, "rev-parse", "HEAD")).out;
    changed = (await git(ctx, "diff", "--name-only", before, after)).out.split("\n").filter(Boolean);
    say(`Updated ${at.version} to ${at.newest}.`);
  } else {
    say("Already on the newest version.");
  }
  const s = stale(ctx.root);
  const lock = changed.some((f) => f === "package.json" || f === "package-lock.json");
  const web = changed.some((f) => f.startsWith("web/"));
  if (lock || s.packages) {
    say("Installing the npm packages...");
    if ((await ctx.system.interactive("npm", ["ci", "--no-audit", "--no-fund"], { cwd: ctx.root })) !== 0) return say("The new version is there, but its packages could not be installed. Check your connection, then start Otium: it tries again."), 1;
  }
  if (web || s.web) {
    say("Building the dashboard...");
    if ((await ctx.system.interactive("npm", ["run", "build:web"], { cwd: ctx.root })) !== 0) return say("The new version is there, but its dashboard could not be built. Start Otium to try again."), 1;
  }
  if (await refreshApp(ctx, say)) say("Updated the Mac app.");
  if (await refreshMenubar(ctx)) say("Refreshed the menu bar item.");
  if (changed.length > 0) say("Running services keep the old code until you restart them: otium stop, then otium start.");
  say("Check the setup with: otium doctor");
  return 0;
}
