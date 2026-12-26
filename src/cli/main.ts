#!/usr/bin/env node
// `otium`: the one command for setting up and running the autopilot. The guided
// setup and the checks live here; starting and stopping the services is handed to
// scripts/otium.sh, which stays the process manager.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { formatChecks, runChecks } from "./checks.ts";
import { loadSearch } from "../discovery/search.ts";
import { SITES, type Site } from "../boards/sites.ts";
import { installCvSkills, removeCvSkills, SKILLS_HOMES, skillsFolder, type SkillsHome } from "../agents/cv-skills.ts";
import { runCoreCli } from "../core/cli.ts";
import { COMMANDS } from "../core/commands.ts";
import { openCore, type Core } from "../core/core.ts";
import { runCvCommand } from "../cv/main.ts";
import { loadContext, type Context } from "./context.ts";
import { runLogin } from "./login.ts";
import { profileInUse } from "../boards/profile-in-use.ts";
import { openBoardBrowser } from "./login-browser.ts";
import { runInit, stepId, STEPS } from "./init.ts";
import { Cancelled, clackPrompter } from "./prompter.ts";
import { macSystem } from "./system.ts";
import { runApp } from "./app.ts";
import { runMenubar } from "./menubar.ts";
import { runQuiet } from "./quiet.ts";
import { nearest } from "./readable.ts";
import { runSession } from "./session-terminal.ts";
import { runSecrets } from "./secrets.ts";
import { Secrets } from "../secrets/secrets.ts";
import { runSettings } from "./settings.ts";
import { openSettings } from "../settings/open.ts";
import { splash } from "./splash.ts";
import { stackState } from "./stack.ts";
import { newer, runUpdate } from "./update.ts";
import { errorMessage } from "../util/error.ts";
import { readProfile } from "../profile/store.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const version = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version;
const REVIEW_URL = "http://127.0.0.1:6090";

const HELP = `otium: finds jobs, tailors your CV and applies for you.

  otium                on a terminal: what Otium does, what needs you, and a prompt to act on it

Setup
  init [step]          guided setup; run again to change anything
                       steps: ${STEPS.join(", ")}
  doctor [--offline]   check the setup (--offline: no sign-in or model call)
  update               get the newest release, reinstall packages, rebuild the dashboard
  login [board ...]    sign in to LinkedIn, XING, StepStone and Indeed in the agent's
                       Chrome once, and check that each session still works
                       (--check: only look, wait for nobody).

Every day
  start                start the services (agent tools, browser, dashboard)
  set_autopilot --on true [--practice true]
                       apply to good new jobs by itself (practice does everything except send);
                       --on false switches it off
  search_and_apply_now one round now, whether Autopilot is on or off
  work                 have Hermes work the tasks that wait; Otium does it by itself for the
                       agent picked in the settings
  set_schedule --days '["mon"]' --time HH:MM
                       have the Mac start Otium at that time (launchd); remove_schedule turns it off
  quiet on|off|hours HH:MM HH:MM
                       silent mode: no notification while it is on, or between the hours you set
  settings list|get|set|reset|history|import|export
                       every setting Otium keeps, as the dashboard's Settings page shows them
  commands | COMMAND [--input value]
                       everything the dashboard does: search_jobs, get_autopilot,
                       list_needs_you, skip_job, ... (COMMAND --help shows its inputs;
                       text on a terminal, JSON in a pipe or with --json)
  secrets status|set|delete|rotate
                       the keys and passwords in your Keychain (stored or missing, never shown)
  status               which services run
  app install|open|status|uninstall
                       Otium as a Mac app, with its sun in the menu bar (built on this Mac)
  menubar install|uninstall|status
                       a menu bar dot (SwiftBar) that shows whether the services run
  open                 open the dashboard
  stop                 stop every service; state is kept

Your CV and tracker, by hand (no agent, browser or model needed)
  cv fit|write|build|ats-check <applications/Company_Role>
                       tailor one application from your approved facts
  cv tracker ...       the application tracker (list, add, set, note, archive, clean)
  tracker ...          the same as cv tracker
  skills install|remove [claude|agents] [--project DIR]
                       the by-hand skills (apply, tracker, sync-profile) for your own agent
  init cv-tools        set up only these: no Hermes, browser, vault or model

More
  vault ...            portal accounts and passwords (otium vault runs it)
  on-demand install|uninstall|status
                       start the services when Hermes or the dashboard is opened
  acceptance [--live]  the whole way, from search to Submit, against the built-in mock sites
`;

/** A secret typed without echo on a terminal, or read from a pipe. */
async function readSecret(message: string): Promise<string> {
  if (!process.stdin.isTTY) {
    let text = "";
    for await (const chunk of process.stdin) text += String(chunk);
    return text.replace(/\n$/, "");
  }
  return clackPrompter().secret({ message });
}

async function launcher(args: string[]): Promise<number> {
  return macSystem().interactive("bash", [join(ROOT, "scripts", "otium.sh"), ...args], { cwd: ROOT });
}

async function login(ctx: Context, args: string[]): Promise<number> {
  const checkOnly = args.includes("--check");
  const named = args.filter((a) => !a.startsWith("--"));
  const unknown = named.filter((a) => !(SITES as readonly string[]).includes(a));
  if (unknown.length > 0) {
    process.stderr.write(`Unknown board: ${unknown.join(", ")} (boards: ${SITES.join(", ")})\n`);
    return 2;
  }
  let sites = named as Site[];
  if (sites.length === 0) {
    try {
      sites = loadSearch(openSettings(ctx.env, ctx.root)).portals;
    } catch {
      sites = [...SITES];
    }
  }
  if (sites.length === 0) {
    process.stdout.write("No job portal is switched on (otium settings set search.job_boards.sites linkedin, ...), so there is nothing to sign in to. Name one to sign in to it anyway.\n");
    return 0;
  }
  const profile = ctx.env["AUTOPILOT_BROWSER_PROFILE"] ?? join(ctx.root, "runs", "browser-profile");
  const busy = profileInUse(profile);
  if (busy !== null) {
    process.stderr.write(`The autopilot's Chrome is running (pid ${busy}) and holds the profile. Stop the services first (otium stop) so no application is interrupted, then run otium login again.\n`);
    return 1;
  }
  let skip = false;
  const onKey = () => {
    skip = true;
  };
  if (process.stdin.isTTY) process.stdin.on("data", onKey);
  const browser = await openBoardBrowser(profile);
  try {
    const results = await runLogin(
      sites,
      {
        page: browser.page,
        say: (m) => process.stdout.write(`${m}\n`),
        sleep: async (ms) => {
          await new Promise((r) => setTimeout(r, ms));
        },
        now: () => new Date(),
        skipped: () => {
          const was = skip;
          skip = false;
          return was;
        },
        file: ctx.env["AUTOPILOT_BOARD_SESSIONS"] ?? join(ctx.root, "runs", "board-sessions.json"),
      },
      { waitMs: 5 * 60_000, pollMs: 2000, checkOnly },
    );
    return results.every((r) => r.status === "logged-in") ? 0 : 1;
  } finally {
    if (process.stdin.isTTY) {
      process.stdin.off("data", onKey);
      process.stdin.pause();
    }
    await browser.close();
  }
}

/** `otium skills install|remove [claude|agents] [--project DIR]`: the by-hand skills in an agent's skills folder. */
function skills(args: string[], home: string): number {
  const [action, ...rest] = args;
  const at = rest.indexOf("--project");
  const project = at >= 0 ? rest[at + 1] : undefined;
  const agent = rest.find((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1)) ?? "claude";
  if ((action !== "install" && action !== "remove") || !(agent in SKILLS_HOMES) || (at >= 0 && !project)) {
    process.stderr.write("otium skills install|remove [claude|agents] [--project DIR]\n");
    return 2;
  }
  const target = skillsFolder(agent as SkillsHome, home, project);
  const names = action === "install" ? installCvSkills(target) : removeCvSkills(target);
  process.stdout.write(names.length ? `${action === "install" ? "Installed" : "Removed"} ${names.join(", ")} in ${target}\n` : `Nothing to ${action} in ${target}\n`);
  return 0;
}

/** `otium cv`: the CV tools on the kept profile, which the tools are handed as a file made for this command. */
async function cvByHand(args: string[], dataDir: string): Promise<number> {
  if (args[0] === "tracker") return runCvCommand("tracker", args.slice(1), dataDir);
  try {
    readProfile(dataDir);
  } catch (error) {
    process.stderr.write(`${errorMessage(error)}\n`);
    return 1;
  }
  return runCvCommand(args[0], args.slice(1), dataDir);
}

function cliCore({ env, paths }: Context): Core {
  return openCore(paths.dataDir, undefined, {
    stateDb: env["AUTOPILOT_STATE_DB"] ?? join(ROOT, "runs", "state.db"),
    env: { ...env, AUTOPILOT_DOCUMENTS: paths.documentsDir },
    boardSessions: env["AUTOPILOT_BOARD_SESSIONS"] ?? join(ROOT, "runs", "board-sessions.json"),
  });
}

/** One of the core's commands, given from the terminal. */
async function coreCommand(ctx: Context, args: string[]): Promise<number> {
  const core = cliCore(ctx);
  try {
    const code = await runCoreCli(args, core, (line) => process.stdout.write(`${line}\n`), (line) => process.stderr.write(`${line}\n`), { tty: process.stdout.isTTY === true });
    // The process exits at once, which would cut off a long answer still waiting in a pipe.
    await new Promise((resolve) => process.stdout.write("", resolve));
    return code;
  } finally {
    core.close();
  }
}

const colored = (): boolean => process.stdout.isTTY === true && !process.env["NO_COLOR"];

/** Plain `otium`: the session for someone set up and at a terminal, else the first steps. */
async function home(ctx: Context): Promise<number> {
  if (process.stdin.isTTY !== true || process.stdout.isTTY !== true || !ctx.system.exists(resolve(ROOT, ctx.paths.dataDir))) {
    process.stdout.write(splash({ version, stack: stackState(ctx), columns: process.stdout.columns, color: colored() }));
    return 0;
  }
  const core = cliCore(ctx);
  try {
    return await runSession({
      version,
      core,
      services: () => stackState(ctx),
      launch: (args) => ctx.system.interactive(process.execPath, [fileURLToPath(import.meta.url), ...args]),
      openUrl: async (url) => void (await ctx.system.interactive("open", [url])),
      color: colored(),
    });
  } finally {
    core.close();
  }
}

/** The words `otium` takes besides the core's commands, for suggesting one that was mistyped. */
const WORDS = ["init", "setup", "doctor", "settings", "secrets", "quiet", "app", "menubar", "update", "login", "cv", "tracker", "skills", "start", "stop", "status", "open", "vault", "on-demand", "acceptance", "help", "commands"];

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const system = macSystem();
  const ctx = () => loadContext(ROOT, system, process.env);
  switch (command) {
    case undefined:
      return home(ctx());
    case "help":
    case "--help":
    case "-h":
      process.stdout.write(HELP);
      return 0;
    case "init":
    case "setup": {
      if (!process.stdin.isTTY) {
        process.stderr.write("otium init asks questions: run it in a terminal.\n");
        return 1;
      }
      const only = stepId(rest[0]);
      try {
        await runInit(ctx(), clackPrompter(), process.env, only);
        return 0;
      } catch (error) {
        if (error instanceof Cancelled) {
          process.stdout.write("\nSetup stopped. What you finished is saved; run `otium init` to go on.\n");
          return 130;
        }
        throw error;
      }
    }
    case "doctor": {
      const checks = await runChecks(ctx(), { online: !rest.includes("--offline") });
      process.stdout.write(`${formatChecks(checks, Boolean(process.stdout.isTTY))}\n`);
      return checks.some((c) => c.status === "fail") ? 1 : 0;
    }
    case "settings": {
      const settings = openSettings(ctx().env, ROOT);
      try {
        const forgotten: string[] = [];
        const code = runSettings(rest, ctx(), settings, (line) => process.stdout.write(`${line}\n`), (line) => process.stderr.write(line), (ids) => forgotten.push(...ids));
        const secrets = new Secrets(ctx().system);
        for (const id of forgotten) await secrets.delete(id);
        return code;
      } finally {
        settings.close();
      }
    }
    case "secrets":
      return runSecrets(rest, ctx(), readSecret, (line) => process.stdout.write(`${line}\n`), (line) => process.stderr.write(line));
    case "quiet":
      return runQuiet(rest, openSettings(ctx().env, ROOT), new Date(), (line) => process.stdout.write(`${line}\n`), (line) => process.stderr.write(line));
    case "app":
      return runApp(ctx(), rest[0], (line) => process.stdout.write(`${line}\n`));
    case "menubar":
      return runMenubar(ctx(), rest[0], (line) => process.stdout.write(`${line}\n`));
    case "update":
      if (rest[0] === "--check") return process.stdout.write(`${JSON.stringify(await newer(ctx()))}\n`), 0;
      return runUpdate(ctx(), (line) => process.stdout.write(`${line}\n`));
    case "login":
      return login(ctx(), rest);
    case "cv":
      return cvByHand(rest, ctx().paths.dataDir);
    case "tracker":
      return runCvCommand("tracker", rest, ctx().paths.dataDir);
    case "skills":
      return skills(rest, system.home);
    case "start":
      return launcher(["up", ...rest]);
    case "stop":
      return launcher(["down"]);
    case "work":
      return launcher(["work"]);
    case "status":
      return launcher(["status"]);
    case "open":
      return system.interactive("open", [REVIEW_URL]);
    case "vault":
    case "on-demand":
    case "acceptance":
    case "acceptance-check":
    case "acceptance-down":
      return launcher([command, ...rest]);
    default:
      if (command === "commands" || COMMANDS.some((c) => c.name === command)) return coreCommand(ctx(), [command, ...rest]);
      const meant = nearest(command, [...WORDS, ...COMMANDS.map((c) => c.name)]);
      process.stderr.write(`There is no command ${command}.${meant ? ` Did you mean otium ${meant}?` : ""}\n\nRun \`otium help\` for the list.\n`);
      return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    process.stderr.write(`otium: ${errorMessage(error)}\n`);
    process.exit(1);
  },
);
