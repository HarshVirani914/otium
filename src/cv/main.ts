// The CV commands, run from the repository root against the user data directory
// (see src/config/data-dir.ts):
//
//   node src/cv/main.ts tracker list [--status Rejected] [--all]
//   node src/cv/main.ts tracker add --company "X" --role "Y" --folder applications/X_Y [--url U] [--status Drafting] [--verdict apply] [--channel manual|autopilot]
//   node src/cv/main.ts tracker set <query> <Status>      query = folder name or part of "company role"
//   node src/cv/main.ts tracker note <query> "text"
//   node src/cv/main.ts tracker archive <query>           move the folder to applications/_archive/, keep the row
//   node src/cv/main.ts tracker clean [--status Rejected,Withdrawn] [--delete] [--yes]
//        default: a dry run listing what would be archived; --yes does it;
//        --delete removes rows and folders permanently instead of archiving.
//
// Tailoring one application ({app} = applications/{Company}_{Role}, relative to the data
// directory), in this order. write is for a posting found by hand; a run does the same itself:
//   node src/cv/main.ts fit {app}                  hard filters and must-haves -> fit.md, a proposed verdict
//   node src/cv/main.ts write {app}                cv.json and cover-letter.json from an approved base CV (model calls)
//   node src/cv/main.ts build {app}                cv.html/pdf and cover-letter.html/pdf (Chromium)
//   node src/cv/main.ts ats-check {app}            the PDFs read back in order (needs poppler)
//
// A command prints what it did and exits 0, or prints "✗ <reason>" to stderr and exits 1.

import { basename, resolve } from "node:path";

import { dataPaths } from "../config/data-dir.ts";
import { atsCheckCommand, buildCommand } from "./build.ts";
import { CvData } from "./data.ts";
import { fitCommand } from "./fit.ts";
import { archive, byHand, noteByQuery, one, put, remove, setByQuery, tracked } from "../core/by-hand.ts";
import type { LedgerJob } from "../core/ledger.ts";
import { CHANNELS, TRACKER_STATUSES } from "../core/statuses.ts";

type Flags = Record<string, string | true>;

export function parseArgs(args: string[]): { flags: Flags; pos: string[] } {
  const flags: Flags = {};
  const pos: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a.startsWith("--")) {
      const next = args[i + 1];
      flags[a.slice(2)] = next !== undefined && !next.startsWith("--") ? (i++, next) : true;
    } else pos.push(a);
  }
  return { flags, pos };
}

const flag = (flags: Flags, name: string): string | undefined => (typeof flags[name] === "string" ? (flags[name] as string) : undefined);

function table(entries: LedgerJob[]): string {
  if (!entries.length) return "(none)";
  return entries
    .map((e) => `${e.status.padEnd(12)} ${e.addedAt.slice(0, 10)}  ${e.company} — ${e.role}${e.channel === "autopilot" ? "  [autopilot]" : ""}${e.archived ? "  [archived]" : ""}\n${" ".repeat(13)}${e.folder}`)
    .join("\n");
}

/** Runs one tracker command against the data directory and returns what it prints; throws for a folder that could not be touched. */
export function tracker(dataDir: string, args: string[]): string {
  const [cmd, ...rest] = args;
  const { flags, pos } = parseArgs(rest);
  // Reported after the change is kept: one folder that cannot be touched does not undo the others.
  const report = (heading: string[], done: string[], errors: { folder: string; message: string }[], verb: string): string => {
    if (errors.length) throw new Error(errors.map((e) => `${e.folder}: ${e.message}`).join("\n"));
    return [...heading, ...done.map((f) => `✓ ${verb} ${f}`)].join("\n");
  };
  const run = byHand(dataDir, (c): (() => string) => {
    switch (cmd) {
      case "list": {
        let rows = tracked(c.db, { all: Boolean(flags["all"]) });
        const status = flag(flags, "status");
        if (status) rows = rows.filter((e) => status.split(",").includes(e.status));
        return () => table(rows);
      }
      case "add": {
        const company = flag(flags, "company");
        const role = flag(flags, "role");
        if (!company || !role) throw new Error("add needs --company and --role");
        put(c, {
          company,
          role,
          folder: flag(flags, "folder"),
          url: flag(flags, "url"),
          status: flag(flags, "status"),
          verdict: flag(flags, "verdict"),
          channel: flag(flags, "channel"),
        });
        return () => `✓ ${company} — ${role}`;
      }
      case "set": {
        const [query, status] = pos;
        if (!query || !status) throw new Error(`usage: set <query> <${TRACKER_STATUSES.join("|")}>`);
        const { before, after } = setByQuery(c, query, status);
        return () => `✓ ${after.company} — ${after.role}: ${before.status} → ${after.status}`;
      }
      case "note": {
        const [query, text] = pos;
        if (!query) throw new Error("usage: note <query> <text>");
        const e = noteByQuery(c, query, text ?? "");
        return () => `✓ note saved for ${e.company}`;
      }
      case "archive": {
        const r = archive(c, dataDir, [one(c.db, pos[0] ?? "")]);
        return () => report([], r.moved, r.errors, "archived");
      }
      case "clean": {
        const statuses = (flag(flags, "status") ?? "Rejected").split(",");
        const deleting = Boolean(flags["delete"]);
        // What is already put away has nothing left to move, or to delete once its folder is gone.
        const targets = tracked(c.db, { all: true }).filter((e) => statuses.includes(e.status) && !(e.archived && (!deleting || e.folder === "")));
        if (!targets.length) return () => `nothing to clean (status: ${statuses.join(", ")})`;
        const heading = [`${deleting ? "DELETE permanently" : "Archive"} ${targets.length} application(s):`, table(targets)];
        if (!flags["yes"]) return () => [...heading, "", "Dry run. Add --yes to do it."].join("\n");
        if (deleting) {
          const r = remove(c, dataDir, targets);
          return () => report(heading, r.removed, r.errors, "deleted");
        }
        const r = archive(c, dataDir, targets);
        return () => report(heading, r.moved, r.errors, "archived");
      }
      default:
        return () => `usage: node src/cv/main.ts tracker <list|add|set|note|archive|clean> …  (see src/cv/main.ts)
statuses: ${TRACKER_STATUSES.join(", ")}
channels: ${CHANNELS.join(", ")}`;
    }
  });
  return run();
}

type Outcome = { ok: boolean; out: string };
type Command = (dataDir: string, args: string[]) => Outcome | Promise<Outcome>;

/** The application folder a command names: relative to the data directory, or absolute. */
function application(dataDir: string, args: string[]): { appDir: string; app: string } {
  const arg = args.find((a) => !a.startsWith("--"));
  if (!arg) throw new Error("name the application folder, for example applications/Acme_AIIntern");
  return { appDir: resolve(dataDir, arg), app: arg };
}

const passed = (out: string): Outcome => ({ ok: true, out });

const COMMANDS: Record<string, Command> = {
  tracker: (dataDir, args) => passed(tracker(dataDir, args)),
  fit: (dataDir, args) => {
    const { appDir, app } = application(dataDir, args);
    return passed(fitCommand(new CvData(dataDir), appDir, app));
  },
  write: async (dataDir, args) => {
    const { app } = application(dataDir, args);
    // Loaded here alone: the writer needs the core, which the other commands do not. The list
    // goes first, since the stages import one another through the task queue.
    await import("../core/work/list.ts");
    const { writeByHand } = await import("../core/work/tailor.ts");
    return writeByHand({ dataDir, env: process.env }, basename(app));
  },
  build: async (dataDir, args) => {
    const { appDir, app } = application(dataDir, args);
    return passed(await buildCommand(appDir, app));
  },
  "ats-check": (dataDir, args) => {
    const { appDir } = application(dataDir, args);
    return atsCheckCommand(appDir);
  },
};

/** The names `otium cv` accepts; `otium tracker ...` is `otium cv tracker ...`. */
export const CV_COMMANDS = Object.keys(COMMANDS);

/** Runs one CV command against `dataDir`, prints what it did and returns the exit code. */
export async function runCvCommand(command: string | undefined, args: string[], dataDir: string): Promise<number> {
  const run = command ? COMMANDS[command] : undefined;
  if (!run) {
    console.log(`usage: <${CV_COMMANDS.join("|")}> …`);
    return command ? 1 : 0;
  }
  try {
    const { ok, out } = await run(dataDir, args);
    if (ok) {
      console.log(out);
      return 0;
    }
    console.error(out);
    return 1;
  } catch (err) {
    console.error(`✗ ${(err as Error).message}`);
    return 1;
  }
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  process.exitCode = await runCvCommand(command, args, dataPaths(process.env).dataDir);
}
