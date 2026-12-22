// What the harnesses' plugins share: the skill text every harness gets byte for byte, the names
// the service goes by, and the helpers to run a harness's own command. A harness's config is
// changed only by its own commands; the pipeline's token is written nowhere.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

import { Refusal } from "../core/refusal.ts";
import type { Target } from "./types.ts";

/** The name of the plugin, of its marketplace and of Otium's server as a harness lists it. */
export const NAME = "otium";
export const BROWSER_NAME = "otium-browser";
export const TOKEN_ENV = "AUTOPILOT_PIPELINE_TOKEN";
/** The skills every harness gets, byte for byte. */
export const SKILLS = ["otium-run", "tailor"];
/** Names an earlier Otium installed a skill under; taken out again, so no agent reads the old text. */
const OLD_SKILLS = ["apply"];
const SKILLS_SOURCE = new URL("../../hermes/skills/", import.meta.url).pathname;

/** Prints the request header when the harness connects, so that the plugin holds no token. Claude Code does not pass its own environment on to the helper, so in practice the Keychain answers. */
export const HEADERS_HELPER = `printf '{"Authorization":"Bearer %s"}' "\${${TOKEN_ENV}:-$(/usr/bin/security find-generic-password -a "$USER" -s otium.pipeline-token -w)}"`;

/** What a harness's own command says when there is nothing to remove. */
export const ABSENT = /not found|not installed|no such|unknown|does not exist/i;

export const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** Removes Otium's skills under their old names from a folder and returns the names; a skill of the user's by that name stays. */
export function removeOldSkills(folder: string): string[] {
  const old = OLD_SKILLS.filter((skill) => ours(join(folder, skill)));
  for (const skill of old) rmSync(join(folder, skill), { recursive: true, force: true });
  return old;
}

/** Copies the skills into a folder, replacing earlier copies of them. */
export function writeSkills(into: string): void {
  removeOldSkills(into);
  for (const skill of SKILLS) {
    rmSync(join(into, skill), { recursive: true, force: true });
    cpSync(join(SKILLS_SOURCE, skill), join(into, skill), { recursive: true });
  }
}

/** A version that changes when what the plugin holds does, which is how a harness knows to take it anew. */
export function versionOf(urls: Target["urls"]): string {
  const release = (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }).version;
  const hash = createHash("sha256").update(JSON.stringify(urls)).update(HEADERS_HELPER);
  for (const skill of SKILLS) {
    for (const file of readdirSync(join(SKILLS_SOURCE, skill), { recursive: true, encoding: "utf8" }).sort()) {
      const path = join(SKILLS_SOURCE, skill, file);
      if (statSync(path).isFile()) hash.update(file).update(readFileSync(path));
    }
  }
  return `${release}-${hash.digest("hex").slice(0, 8)}`;
}

/** Runs the harness's own command; a failure that is not `fine` is refused with what the harness said. */
export function runner(t: Target, steps: string[]) {
  return (args: string[], fine?: RegExp): Promise<void> =>
    new Promise((done, failed) => {
      execFile(t.command, args, { env: t.env as NodeJS.ProcessEnv, cwd: t.dataDir, timeout: 120_000 }, (error, stdout, stderr) => {
        steps.push(`${t.harness} ${args.join(" ")}`);
        if (!error || fine?.test(stderr + stdout)) return done();
        const said = (stderr || stdout || error.message).split("\n").find((l) => l.trim() !== "") ?? "";
        failed(new Refusal(`${t.harness} ${args.join(" ")} failed: ${said.trim()}`));
      });
    });
}

/** The folder the harnesses that take Agent Skills share. */
export const skillsHome = (t: { home: string }): string => join(t.home, ".agents", "skills");

/** A skill folder Otium may write over or remove: one it wrote, which is to say one that speaks of Otium. */
export function ours(folder: string): boolean {
  const file = join(folder, "SKILL.md");
  return existsSync(file) && /otium/i.test(readFileSync(file, "utf8"));
}

/** Refuses when a skill of the user's, not Otium's, is where the install would write. */
export function checkSkillsFree(t: Target): void {
  for (const skill of SKILLS) {
    const there = join(skillsHome(t), skill);
    if (existsSync(there) && !ours(there)) throw new Refusal(`${there} holds a skill that is not Otium's. Move it elsewhere, then install again.`);
  }
}

/** Whether the shared skills folder holds Otium's skill. */
export const skillsPresent = (home: string): boolean => existsSync(join(home, ".agents", "skills", "otium-run", "SKILL.md"));

/** Removes Otium's own skills from the shared folder (unless `keep`), noting each in `steps`. */
export function removeSkills(t: Target, steps: string[], keep: boolean): void {
  const folder = skillsHome(t);
  if (!keep) for (const skill of removeOldSkills(folder)) steps.push(`removed the skill ${skill} from ${folder}`);
  for (const skill of keep ? [] : SKILLS) {
    if (!ours(join(folder, skill))) continue;
    rmSync(join(folder, skill), { recursive: true, force: true });
    steps.push(`removed the skill ${skill} from ${folder}`);
  }
}
