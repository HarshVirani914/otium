// Starts, watches and stops Otium's services for the Mac app. The services are plain processes of
// their own (scripts/otium.sh) that outlive the app; this reads their pid files and gives the
// `otium` command. It owns when to do so, never how a service is started.

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const NAMES = ["pipeline", "browser", "review"] as const;
/** `died`: it was started and not stopped, but its process is gone. */
export type Seen = "up" | "died" | "none";
export type Services = Record<(typeof NAMES)[number], Seen>;

export interface KeeperState {
  phase: "starting" | "updating" | "running" | "stopping" | "stopped" | "failed";
  /** Why it failed, in words for the user. */
  problem: string | null;
}

/** Whether the process a pid file names is alive. A file older than the Mac's start counts as none: its number may be anyone's by now. */
export function seenAt(pidFile: string, boot: Date): Seen {
  try {
    if (statSync(pidFile).mtimeMs < boot.getTime()) return "none";
    const pid = Number(readFileSync(pidFile, "utf8").trim());
    if (!Number.isInteger(pid) || pid <= 0) return "none";
    try {
      process.kill(pid, 0);
      return "up";
    } catch {
      return "died";
    }
  } catch {
    return "none";
  }
}

/** The three services as their pid files show them. */
export function readServices(dir: string, boot: Date): Services {
  return Object.fromEntries(NAMES.map((name) => [name, seenAt(join(dir, `${name}.pid`), boot)])) as Services;
}

interface KeeperOptions {
  look: () => Services;
  /** Milliseconds, only ever compared. */
  now: () => number;
  /** Gives `otium start`, `otium stop` or `otium update`; why it failed, or null. */
  otium: (command: "start" | "stop" | "update") => Promise<string | null>;
  changed?: (state: KeeperState) => void;
}

// Stopping removes a pid file a moment after its process ended, so one look is not enough.
const LOOKS_BEFORE_DEAD = 2;
const RESTARTS = 3;
const RESTARTS_WITHIN_MS = 10 * 60_000;

const CALLED = { pipeline: "The service that finds jobs and applies", browser: "The agent's browser", review: "The dashboard" } as const;

export class Keeper {
  state: KeeperState = { phase: "stopped", problem: null };
  readonly #o: KeeperOptions;
  #working: Promise<void> | null = null;
  #deadLooks = 0;
  #restarts: number[] = [];

  constructor(options: KeeperOptions) {
    this.#o = options;
  }

  /** Has the services running: joins those that run, starts them when none does. */
  open(): Promise<void> {
    const seen = Object.values(this.#o.look());
    if (!this.#working && seen.every((s) => s === "up")) {
      this.#set("running");
      return Promise.resolve();
    }
    return this.#once(() => this.#start(seen.some((s) => s !== "none")));
  }

  /** Stops what runs and starts all of it, because the user asked. */
  restart(): Promise<void> {
    this.#restarts = [];
    return this.#once(() => this.#start(Object.values(this.#o.look()).some((s) => s !== "none")));
  }

  stop(): Promise<void> {
    return this.#once(async () => {
      this.#set("stopping");
      const problem = await this.#o.otium("stop");
      this.#set(problem === null ? "stopped" : "failed", problem);
    });
  }

  /** Puts a newer Otium in place with the services down, and starts them again whether that worked or not; why it did not, or null. */
  async update(): Promise<string | null> {
    let problem: string | null = "Otium was busy starting or stopping. Try again.";
    await this.#once(async () => {
      this.#set("updating");
      this.#restarts = [];
      const up = Object.values(this.#o.look()).some((s) => s !== "none");
      const stuck = up ? await this.#o.otium("stop") : null;
      problem = stuck ?? (await this.#o.otium("update"));
      await this.#start(stuck !== null);
    });
    return problem;
  }

  /** One look at the services. Starts them again only when the one that applies is down, as nothing can be cut off then. */
  async tick(): Promise<void> {
    if (this.#working) return this.#working;
    const services = this.#o.look();
    const died = NAMES.filter((name) => services[name] === "died");
    if (died.length === 0) {
      this.#deadLooks = 0;
      if (NAMES.every((name) => services[name] === "up")) this.#set("running");
      // Someone else is starting or stopping them while only some are there.
      else if (NAMES.every((name) => services[name] === "none") && this.state.phase !== "failed") this.#set("stopped");
      return;
    }
    if (++this.#deadLooks < LOOKS_BEFORE_DEAD || this.state.phase === "failed") return;
    const names = died.map((name) => CALLED[name]).join(". ");
    const recent = this.#restarts.filter((at) => this.#o.now() - at < RESTARTS_WITHIN_MS);
    if (services.pipeline === "up") return this.#set("failed", `${names} stopped by itself. Otium may be in the middle of an application, so restart it when that suits you.`);
    if (recent.length >= RESTARTS) return this.#set("failed", `${names} keeps stopping. What it said last is in runs/services.`);
    this.#restarts = [...recent, this.#o.now()];
    return this.#once(() => this.#start(true));
  }

  async #start(stopFirst: boolean): Promise<void> {
    this.#set("starting");
    this.#deadLooks = 0;
    // The launcher refuses to start beside what is left of an earlier start.
    const problem = (stopFirst ? await this.#o.otium("stop") : null) ?? (await this.#o.otium("start"));
    this.#set(problem === null ? "running" : "failed", problem);
  }

  /** Runs one piece of work at a time; whoever asks meanwhile waits for the one under way. */
  #once(work: () => Promise<void>): Promise<void> {
    this.#working ??= work().finally(() => {
      this.#working = null;
    });
    return this.#working;
  }

  #set(phase: KeeperState["phase"], problem: string | null = null): void {
    if (this.state.phase === phase && this.state.problem === problem) return;
    this.state = { phase, problem };
    this.#o.changed?.(this.state);
  }
}
