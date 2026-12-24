// The schedule and the start of an agent. The schedule is one launchd job that starts Otium on the
// days and at the time the user picked, for a Mac on which it does not run all day; Otium then does
// what it does whenever it runs. Owns the job's files, reading them back, the record of the last
// start, and starting a harness headless. It never chooses a model or holds the pipeline token.

import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { WEEKDAYS } from "../pacing/config.ts";
import { Refusal } from "./refusal.ts";
import { harnessFor, targetOf, type Target } from "./plugins.ts";
import { HARNESSES, type HarnessDefinition } from "../harnesses/index.ts";

export const DAYS = WEEKDAYS;
export type Day = (typeof DAYS)[number];

/** The launcher script Otium and Hermes are started through. */
export const LAUNCHER = new URL("../../scripts/otium.sh", import.meta.url).pathname;

const LABEL = "dev.otium.core-run";
/** The launcher's own job of earlier versions. */
const OLD_LABEL = "dev.otium.nightly";
const SKILL = "otium-run";

export type Schedule = {
  days: Day[];
  time: string;
  /** Whether an earlier version wrote it, to start an agent for a run; it has to be set again. */
  outdated: boolean;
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
    wrapper: join(folder, "start-otium.sh"),
    last: join(folder, "last-start.json"),
    /** What the scheduled start printed. */
    log: join(folder, "start.log"),
    /** What the started agents printed. */
    agentLog: join(folder, "run.log"),
  };
}

const quote = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`;

/**
 * What the harness is asked: the same words at every start, naming no model. A started agent gets a
 * worker id of its own, so that it never shares a lease with another session of the same client.
 */
const prompt = (worker: string): string => `Use the ${SKILL} skill. Work the tasks next_task hands you until none is left, then end your session. Your worker id is ${worker}: pass it as worker on every task command.`;

/** The script that starts a harness once; it deletes itself. */
function agentScript(harness: HarnessDefinition, t: Target, p: ReturnType<typeof places>, worker: string): string {
  const command = (harness.run as NonNullable<HarnessDefinition["run"]>).commandLine(t, prompt(worker)).map(quote).join(" ");
  return `#!/bin/bash
# Written by Otium for one start; it deletes itself.
rm -f -- "$0"
echo "--- $(date '+%Y-%m-%d %H:%M:%S') start" >> ${quote(p.agentLog)}
: "\${AUTOPILOT_PIPELINE_TOKEN:=$(/usr/bin/security find-generic-password -a "$USER" -s otium.pipeline-token -w 2>/dev/null)}"
export AUTOPILOT_PIPELINE_TOKEN
exec ${command} >> ${quote(p.agentLog)} 2>&1
`;
}

const scheduleScript = (p: ReturnType<typeof places>): string => `#!/bin/bash
# Written by Otium; launchd runs it. It records how the start ended in last-start.json.
dir=${quote(p.folder)}
echo "--- $(date '+%Y-%m-%d %H:%M:%S') start"
/bin/bash ${quote(p.launcher)} ensure
code=$?
printf '{"at":"%s","exit":%d}\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$code" > "$dir/last-start.json"
exit $code
`;

function plistText(dataDir: string, home: string, days: Day[], time: string, p: ReturnType<typeof places>): string {
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const at = `<key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer>`;
  const interval = days.length === DAYS.length ? `<dict>${at}</dict>` : `<array>${days.map((d) => `<dict><key>Weekday</key><integer>${DAYS.indexOf(d) + 1}</integer>${at}</dict>`).join("")}</array>`;
  // The start brings the services up, so it needs node, and Hermes where its installer puts it.
  const path = [...new Set([dirname(process.execPath), join(home, ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"])].join(":");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>${p.wrapper}</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>${path}</string><key>HOME</key><string>${home}</string></dict>
  <key>WorkingDirectory</key><string>${dataDir}</string>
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

/** Whether the nightly job of the first versions is still there. */
export const hasOldJob = (env: Env): boolean => existsSync(places("", env).oldPlist);

/** The tail of the start's log: what a failed start printed. */
function tail(file: string): string {
  return existsSync(file) ? readFileSync(file, "utf8").slice(-4000) : "";
}

/** The schedule as its files say it, with how the last start ended; null when there is none. */
export function readSchedule(dataDir: string, env: Env): Schedule | null {
  const p = places(dataDir, env);
  if (!existsSync(p.plist)) return null;
  const text = readFileSync(p.plist, "utf8");
  const hour = /<key>Hour<\/key><integer>(\d+)<\/integer>/.exec(text)?.[1];
  const minute = /<key>Minute<\/key><integer>(\d+)<\/integer>/.exec(text)?.[1];
  if (hour === undefined || minute === undefined) return null;
  const weekdays = [...text.matchAll(/<key>Weekday<\/key><integer>(\d+)<\/integer>/g)].map((m) => Number(m[1]));
  let lastStart: Schedule["lastStart"] = null;
  if (existsSync(p.last)) {
    try {
      const last = JSON.parse(readFileSync(p.last, "utf8")) as { at: string; exit: number };
      lastStart = { at: last.at, exit: last.exit, ok: last.exit === 0, log: tail(p.log) };
    } catch {
      // A half-written record is read again on the next look.
    }
  }
  return { days: weekdays.length === 0 ? [...DAYS] : DAYS.filter((_, i) => weekdays.includes(i + 1)), time: `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`, outdated: !text.includes(p.wrapper), wrapper: p.wrapper, lastStart };
}

/** The scripts earlier versions left, one per harness they started. */
function removeOldScripts(p: ReturnType<typeof places>): void {
  if (!existsSync(p.folder)) return;
  for (const name of readdirSync(p.folder)) if (/^run-[a-z0-9-]+\.sh$/.test(name)) rmSync(join(p.folder, name), { force: true });
}

/** Writes the job and loads it into launchd, replacing an earlier one of Otium's; refused when launchd will not load it. */
export async function setSchedule(dataDir: string, env: Env, days: Day[], time: string): Promise<Schedule> {
  const p = places(dataDir, env);
  mkdirSync(p.folder, { recursive: true });
  mkdirSync(dirname(p.plist), { recursive: true });
  writeFileSync(p.wrapper, scheduleScript(p));
  chmodSync(p.wrapper, 0o755);
  removeOldScripts(p);
  rmSync(p.last, { force: true });
  await launchctl(p, env, ["bootout", `gui/${process.getuid?.() ?? 501}/${LABEL}`], true);
  await removeOld(p, env);
  writeFileSync(p.plist, plistText(dataDir, env["HOME"] || process.env["HOME"] || homedir(), DAYS.filter((d) => days.includes(d)), time, p));
  await launchctl(p, env, ["bootstrap", `gui/${process.getuid?.() ?? 501}`, p.plist]);
  const set = readSchedule(dataDir, env);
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
  rmSync(p.wrapper, { force: true });
  removeOldScripts(p);
  return was;
}

/**
 * Starts a harness now, headless, to work the tasks that wait, with its output in the agents' log
 * and a worker id of its own. Hermes is started by the launcher, which owns its profile. `exited`
 * settles with the exit code, or 127 when the process could not start. Refused when the harness is not found.
 */
export function startAgent(harness: string, dataDir: string, env: Env, launcher: string, known: readonly HarnessDefinition[] = HARNESSES): { harness: string; log: string; worker: string | null; exited: Promise<number> } {
  const p = places(dataDir, env);
  mkdirSync(p.folder, { recursive: true });
  let args: string[];
  let worker: string | null = null;
  if (harness === "hermes") {
    args = [launcher, "work"];
  } else {
    const definition = harnessFor(harness, "run", known, ["hermes"]);
    worker = `auto-${randomBytes(3).toString("hex")}`;
    const script = join(p.folder, `start-${harness}-${worker}.sh`);
    writeFileSync(script, agentScript(definition, targetOf(definition, dataDir, env), p, worker));
    chmodSync(script, 0o755);
    args = [script];
  }
  const log = openSync(p.agentLog, "a");
  const child = spawn("/bin/bash", args, { cwd: dataDir, env: { ...process.env, ...env } as NodeJS.ProcessEnv, detached: true, stdio: ["ignore", log, log] });
  const exited = new Promise<number>((done) => {
    child.on("error", () => done(127));
    child.on("exit", (code) => done(code ?? 1));
  });
  child.unref();
  closeSync(log);
  return { harness, log: p.agentLog, worker, exited };
}
