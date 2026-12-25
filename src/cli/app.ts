// `otium app install|open|status|uninstall`: Otium's Mac app (app/), built on the user's own Mac so
// that macOS opens it without a paid developer signature, and put in Applications. Owns the build's
// inputs, where the app goes and when an update rebuilds it; what the app does is its own.

import { createHash } from "node:crypto";
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";

import { readConfig, type AppConfig } from "../../app/src/config.ts";
import { tell } from "../../app/src/socket.ts";
import type { Context } from "./context.ts";

type Say = (line: string) => void;

const BUNDLE_ID = "dev.otium.app";
const DASHBOARD = "http://127.0.0.1:6090/";
const SYSTEM_PATH = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"];

function writable(dir: string): boolean {
  try {
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** Where the app is, or would go: the Mac's Applications folder, or the user's own where that one is locked. */
function place(ctx: Context): string {
  const own = join(ctx.system.home, "Applications");
  const folders = ctx.env["AUTOPILOT_APPS_DIR"] ? [ctx.env["AUTOPILOT_APPS_DIR"]] : ["/Applications", own];
  const there = folders.map((dir) => join(dir, "Otium.app"));
  return there.find((app) => existsSync(app)) ?? join(folders.find(writable) ?? own, "Otium.app");
}

const socketOf = (ctx: Context): string => join(ctx.env["AUTOPILOT_SERVICES_DIR"] ?? join(ctx.root, "runs", "services"), "app.sock");

/** Whether what stands at `app` is this app and not another program by that name. */
const isOurs = (app: string): boolean => existsSync(join(app, "Contents", "Info.plist")) && readFileSync(join(app, "Contents", "Info.plist"), "utf8").includes(BUNDLE_ID);

function installed(ctx: Context): { app: string; config: AppConfig } | null {
  const app = place(ctx);
  if (!existsSync(app) || !isOurs(app)) return null;
  try {
    return { app, config: readConfig(join(app, "Contents", "Resources", "otium.json")) };
  } catch {
    return null;
  }
}

/** One name for the app's source, the copy of Otium and the Node it uses: another name means it has to be built again. */
function buildOf(ctx: Context): string {
  const hash = createHash("sha256").update(`${ctx.root}\n${dirname(process.execPath)}\n`);
  const add = (dir: string, at: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (entry.name === "node_modules" || entry.name === ".DS_Store") continue;
      if (entry.isDirectory()) add(join(dir, entry.name), `${at}${entry.name}/`);
      else hash.update(`${at}${entry.name}\n`).update(readFileSync(join(dir, entry.name)));
    }
  };
  add(join(ctx.root, "app"), "");
  return hash.digest("hex").slice(0, 16);
}

/** Builds the app and puts it at `app`; why that failed, or null. The one that is there stays until the new one is ready. */
async function build(ctx: Context, app: string, say: Say): Promise<string | null> {
  say("Building the Mac app. The first time this downloads Electron (about 110 MB).");
  if ((await ctx.system.interactive("npm", ["ci", "--no-audit", "--no-fund"], { cwd: join(ctx.root, "app") })) !== 0) return "npm could not install what the build needs.";
  const out = join(ctx.root, "runs", "app");
  mkdirSync(out, { recursive: true });
  // The PATH of the terminal this runs in, as the app gets none that knows the user's programs.
  const path = [dirname(process.execPath), ...(ctx.env["PATH"] ?? "").split(delimiter).filter(isAbsolute), join(ctx.system.home, ".local", "bin"), ...SYSTEM_PATH];
  const config: AppConfig = { root: ctx.root, dashboard: DASHBOARD, path: [...new Set(path)].join(delimiter), build: buildOf(ctx) };
  const file = join(out, "config.json");
  writeFileSync(file, JSON.stringify(config, null, 2));
  const { version } = JSON.parse(readFileSync(join(ctx.root, "package.json"), "utf8")) as { version: string };
  const built = await ctx.system.run(process.execPath, [join(ctx.root, "app", "build.ts"), out, file, version], { cwd: join(ctx.root, "app") });
  const bundle = built.stdout.trim().split("\n").at(-1) ?? "";
  if (built.code !== 0 || !existsSync(bundle)) return built.stderr.trim().split("\n").slice(-3).join("\n") || "The build made no app.";
  mkdirSync(dirname(app), { recursive: true });
  const next = `${app}.new`;
  rmSync(next, { recursive: true, force: true });
  const copied = await ctx.system.run("ditto", [bundle, next]);
  if (copied.code !== 0) return `The app could not be put in ${dirname(app)}: ${copied.stderr.trim()}`;
  rmSync(app, { recursive: true, force: true });
  renameSync(next, app);
  rmSync(out, { recursive: true, force: true });
  return null;
}

/** Rebuilds an installed app of this copy of Otium when its source changed and has an open one start again; true when it did. Never installs it. */
export async function refreshApp(ctx: Context, say: Say): Promise<boolean> {
  const there = installed(ctx);
  if (!there || there.config.root !== ctx.root || there.config.build === buildOf(ctx)) return false;
  const problem = await build(ctx, there.app, say);
  if (problem) {
    say(`The Mac app was not updated: ${problem}`);
    return false;
  }
  await tell(socketOf(ctx), { do: "relaunch" });
  return true;
}

/** Runs one subcommand and returns the exit code; `say` prints a line. */
export async function runApp(ctx: Context, action: string | undefined, say: Say): Promise<number> {
  const app = place(ctx);
  switch (action) {
    case "install": {
      if (process.platform !== "darwin") return say("The app is for the Mac."), 1;
      if (existsSync(app) && !isOurs(app)) return say(`${app} is another program, so nothing was changed.`), 1;
      const problem = await build(ctx, app, say);
      if (problem) return say(problem), 1;
      say(`In Applications: ${app}`);
      // An open one takes the new version's place by itself.
      if (await tell(socketOf(ctx), { do: "relaunch" })) return 0;
      return (await ctx.system.run("open", [app])).code;
    }
    case "open":
      if (!installed(ctx)) return say("The app is not installed. Run: otium app install"), 1;
      return (await ctx.system.run("open", [app])).code;
    case "status": {
      const there = installed(ctx);
      if (!there) return say("Not installed. Run: otium app install"), 0;
      const other = there.config.root === ctx.root ? "" : ` It belongs to the copy of Otium in ${there.config.root}.`;
      say(`Installed: ${there.app}${other || (there.config.build === buildOf(ctx) ? "" : " It is older than this copy of Otium: otium app install")}`);
      return 0;
    }
    case "uninstall":
      if (!existsSync(app)) return say("The app is not installed."), 0;
      if (!isOurs(app)) return say(`${app} is another program, so nothing was changed.`), 1;
      rmSync(app, { recursive: true });
      say("Removed the app. Quit it if it is still open. Your data and the services are as they were.");
      return 0;
    default:
      say("otium app install|open|status|uninstall");
      return 2;
  }
}
