// The core's schedule: one launchd job that starts a harness headless to work a run, on the
// days and at the time the user picked. Owns the job's files and reading them back, and the
// start's own record of how it ended. It is the only scheduler: the launcher's older nightly job
// is removed when a schedule is set or removed. It never chooses a model or holds the pipeline token.

import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import type { AgentMode } from "./agent-wake.ts";
import { Refusal } from "./refusal.ts";
import { harnessFor, targetOf, type Target } from "./plugins.ts";
import { HARNESSES, type HarnessDefinition } from "../harnesses/index.ts";

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];

/** The launcher script Hermes is started through. */
export const LAUNCHER = new URL("../../scripts/otium.sh", import.meta.url).pathname;

const LABEL = "dev.otium.core-run";
/** The launcher's own job of earlier versions; two schedules would start runs twice. */
const OLD_LABEL = "dev.otium.nightly";
const SKILL = "otium-run";

export type Schedule = {
  harness: string;
  days: Day[];
  time: string;
  dryRun: boolean;
  /** The script launchd runs; running it by hand is the same start. */
  wrapper: string;
  lastStart: { at: string; ok: boolean; exit: number; log: string } | null;
};

type Env = Record<string, string | undefined>;

function places(dataDir: string, env: Env) {
  const home = env["HOME"] || process.env["HOME"] || homedir();
  const folder = join(dataDir, ".schedule");
  const agents = env["AUTOPILOT_LAUNCH_AGENTS"] || join(home, "Library", "LaunchAgents");
  return {
    folder,
    plist: join(agents, `${LABEL}.plist`),
    oldPlist: join(agents, `${OLD_LABEL}.plist`),
    launcher: env["AUTOPILOT_LAUNCHER"] || LAUNCHER,
    launchctl: env["AUTOPILOT_LAUNCHCTL"] || "launchctl",
    wrapper: (harness: string) => join(folder, `run-${harness}.sh`),
    last: join(folder, "last-start.json"),
    log: join(folder, "run.log"),
  };
}

const quote = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`;

/**
 * What the harness is asked: the same words at every start of a kind, naming no model. A started agent gets a
 * worker id of its own, so that it never shares a lease with another session of the same client.
 */
function prompt(mode: AgentMode, worker?: string): string {
  const own = worker ? ` Your worker id is ${worker}: pass it as worker on every task command.` : "";
  if (mode === "asked") return `Use the ${SKILL} skill. The user asked for applications by hand: work the tasks next_task hands you, without starting a run, until none is left, then end your session.${own}`;
  const dryRun = mode === "dry";
  return `Use the ${SKILL} skill. Start ${dryRun ? "a dry run (start_run with dry_run true), so nothing of the run is ever submitted" : "a run"} and work it, or work the one that is open, until the skill says to end your session. Leave the run open unless the user told you to close it.${own}`;
}

/** The words that start the agent: the harness's own command line, or the launcher for Hermes. */
function startWords(harness: HarnessDefinition | null, t: Target, mode: AgentMode, p: ReturnType<typeof places>, worker?: string): string {
  const words = harness ? (harness.run as NonNullable<HarnessDefinition["run"]>).commandLine(t, prompt(mode, worker)) : ["/bin/bash", p.launcher, "run", mode];
  return words.map(quote).join(" ");
}

function wrapperText(harness: HarnessDefinition | null, t: Target, mode: AgentMode, p: ReturnType<typeof places>, worker?: string): string {
  // A scheduled start may find the services down; a start by hand or by the service never does.
  // The token is read after they are up, because the first start makes it.
  const up = worker ? "" : `/bin/bash ${quote(p.launcher)} ensure >> "$dir/run.log" 2>&1 && `;
  return `#!/bin/bash
${worker ? "# Written by Otium for one start by hand or by the service; it deletes itself and is not the schedule's script.\nrm -f -- \"$0\"" : "# Written by Otium; launchd runs it. It records how the start ended in last-start.json."}
dir=${quote(p.folder)}
echo "--- $(date '+%Y-%m-%d %H:%M:%S') start" >> "$dir/run.log"
${up}{
  : "\${AUTOPILOT_PIPELINE_TOKEN:=$(/usr/bin/security find-generic-password -a "$USER" -s otium.pipeline-token -w 2>/dev/null)}"
  export AUTOPILOT_PIPELINE_TOKEN
  ${startWords(harness, t, mode, p, worker)} >> "$dir/run.log" 2>&1
}
code=$?
${worker ? "" : `printf '{"at":"%s","exit":%d}\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$code" > "$dir/last-start.json"
`}exit $code
`;
}

/** What a schedule of Hermes needs: it is started through the launcher, so no command of its own is looked for. */
export function hermesTarget(dataDir: string, env: Env): Target {
  return { harness: "hermes", command: "/bin/bash", dataDir, env, home: env["HOME"] || process.env["HOME"] || homedir(), urls: { core: "", browser: "" } };
}

function plistText(t: Target, days: Day[], time: string, p: ReturnType<typeof places>): string {
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const at = `<key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer>`;
  const interval = days.length === DAYS.length ? `<dict>${at}</dict>` : `<array>${days.map((d) => `<dict><key>Weekday</key><integer>${DAYS.indexOf(d) + 1}</integer>${at}</dict>`).join("")}</array>`;
  // The start brings the services up, so it needs node, and Hermes where its installer puts it.
  const path = [...new Set([dirname(t.command), dirname(process.execPath), join(t.home, ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"])].join(":");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>${p.wrapper(t.harness)}</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>${path}</string><key>HOME</key><string>${t.home}</string></dict>
  <key>WorkingDirectory</key><string>${t.dataDir}</string>
  <key>StartCalendarInterval</key>
  ${interval}
  <key>AbandonProcessGroup</key><true/>
  <key>StandardOutPath</key><string>${p.log}</string>
  <key>StandardErrorPath</key><string>${p.log}</string>
</dict>
</plist>
`;
}

function launchctl(p: ReturnType<typeof places>, env: Env, args: string[], fine = false): Promise<void> {
  return new Promise((done, failed) => {
    execFile(p.launchctl, args, { env: env as NodeJS.ProcessEnv, timeout: 30_000 }, (error, stdout, stderr) => {
      if (!error || fine) return done();
      failed(new Refusal(`launchctl ${args[0]} failed: ${(stderr || stdout || error.message).trim().split("\n")[0]}`));
    });
  });
}

/** The tail of the start's log: what a failed start printed. */
function tail(file: string): string {
  return existsSync(file) ? readFileSync(file, "utf8").slice(-4000) : "";
}

/** The schedule as its files say it, with how the last start ended; null when there is none. */
export function readSchedule(dataDir: string, env: Env): Schedule | null {
  const p = places(dataDir, env);
  if (!existsSync(p.plist)) return null;
  const text = readFileSync(p.plist, "utf8");
  const harness = /run-([a-z0-9-]+)\.sh/.exec(text)?.[1];
  const hour = /<key>Hour<\/key><integer>(\d+)<\/integer>/.exec(text)?.[1];
  const minute = /<key>Minute<\/key><integer>(\d+)<\/integer>/.exec(text)?.[1];
  if (!harness || hour === undefined || minute === undefined) return null;
  const weekdays = [...text.matchAll(/<key>Weekday<\/key><integer>(\d+)<\/integer>/g)].map((m) => Number(m[1]));
  const wrapper = p.wrapper(harness);
  const dryRun = !existsSync(wrapper) || /dry run|'run' 'dry'/.test(readFileSync(wrapper, "utf8"));
  let lastStart: Schedule["lastStart"] = null;
  if (existsSync(p.last)) {
    try {
      const last = JSON.parse(readFileSync(p.last, "utf8")) as { at: string; exit: number };
      lastStart = { at: last.at, exit: last.exit, ok: last.exit === 0, log: tail(p.log) };
    } catch {
      // A half-written record is read again on the next look.
    }
  }
  return { harness, days: weekdays.length === 0 ? [...DAYS] : DAYS.filter((_, i) => weekdays.includes(i + 1)), time: `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`, dryRun, wrapper, lastStart };
}

/** Writes the job and loads it into launchd, replacing an earlier one of Otium's; refused when launchd will not load it. */
export async function setSchedule(harness: HarnessDefinition | null, t: Target, days: Day[], time: string, dryRun: boolean): Promise<Schedule> {
  const p = places(t.dataDir, t.env);
  mkdirSync(p.folder, { recursive: true });
  mkdirSync(dirname(p.plist), { recursive: true });
  writeFileSync(p.wrapper(t.harness), wrapperText(harness, t, dryRun ? "dry" : "live", p));
  chmodSync(p.wrapper(t.harness), 0o755);
  // One schedule at a time: the script of any other harness it once started is left behind otherwise.
  for (const name of readdirSync(p.folder)) if (/^run-[a-z0-9-]+\.sh$/.test(name) && name !== `run-${t.harness}.sh`) rmSync(join(p.folder, name), { force: true });
  rmSync(p.last, { force: true });
  await launchctl(p, t.env, ["bootout", `gui/${process.getuid?.() ?? 501}/${LABEL}`], true);
  await removeOld(p, t.env);
  writeFileSync(p.plist, plistText(t, DAYS.filter((d) => days.includes(d)), time, p));
  await launchctl(p, t.env, ["bootstrap", `gui/${process.getuid?.() ?? 501}`, p.plist]);
  const set = readSchedule(t.dataDir, t.env);
  if (!set) throw new Refusal("The schedule could not be read back after it was written.");
  return set;
}

async function removeOld(p: ReturnType<typeof places>, env: Env): Promise<void> {
  if (!existsSync(p.oldPlist)) return;
  await launchctl(p, env, ["bootout", `gui/${process.getuid?.() ?? 501}/${OLD_LABEL}`], true);
  rmSync(p.oldPlist, { force: true });
}

/** Unloads and deletes the job and its script, and an old nightly job; answers the removed schedule, or null when only the old job was there. Refused when there is neither. */
export async function removeSchedule(dataDir: string, env: Env): Promise<Schedule | null> {
  const p = places(dataDir, env);
  const was = readSchedule(dataDir, env);
  if (!was && !existsSync(p.oldPlist)) throw new Refusal("There is no schedule to remove.");
  await removeOld(p, env);
  if (!was) return null;
  await launchctl(p, env, ["bootout", `gui/${process.getuid?.() ?? 501}/${LABEL}`], true);
  rmSync(p.plist, { force: true });
  rmSync(p.wrapper(was.harness), { force: true });
  return was;
}

/**
 * Starts a harness now, headless, to work the run the way the schedule does, with its output in
 * the schedule's log. It runs a script of its own with a worker id of its own, never the
 * schedule's script, whose text says whether the schedule is dry or live. Hermes is started by
 * the launcher (`otium run`), which owns its profile. `exited` settles with the exit code, or
 * 127 when the process could not start. Refused when the harness is not found.
 */
export function startAgent(harness: string, mode: AgentMode, dataDir: string, env: Env, launcher: string, known: readonly HarnessDefinition[] = HARNESSES): { harness: string; log: string; worker: string | null; exited: Promise<number> } {
  const p = places(dataDir, env);
  mkdirSync(p.folder, { recursive: true });
  let args: string[];
  let worker: string | null = null;
  if (harness === "hermes") {
    args = [launcher, "run", mode];
  } else {
    const definition = harnessFor(harness, "run", known, ["hermes"]);
    const target = targetOf(definition, dataDir, env);
    worker = `auto-${randomBytes(3).toString("hex")}`;
    const script = join(p.folder, `start-${harness}-${worker}.sh`);
    writeFileSync(script, wrapperText(definition, target, mode, p, worker));
    chmodSync(script, 0o755);
    args = [script];
  }
  const log = openSync(p.log, "a");
  const child = spawn("/bin/bash", args, { cwd: dataDir, env: { ...process.env, ...env } as NodeJS.ProcessEnv, detached: true, stdio: ["ignore", log, log] });
  const exited = new Promise<number>((done) => {
    child.on("error", () => done(127));
    child.on("exit", (code) => done(code ?? 1));
  });
  child.unref();
  closeSync(log);
  return { harness, log: p.log, worker, exited };
}
