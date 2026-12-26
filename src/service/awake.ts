// Keeps the Mac awake while applications are worked on, by holding `caffeinate`.
// `-w` ties it to this process so a crash lets the Mac sleep too; `-s` holds only on AC power.
// Asks its caller whether there is such work; it starts and ends none.
// Settings: see docs/reference/settings.md.

import { spawn, type ChildProcess } from "node:child_process";

import { errorMessage } from "../util/error.ts";

const CHECK_MS = 15_000;

/** Starts the watch; returns a function that stops it and lets the Mac sleep. */
export function watchAwake(running: () => boolean, checkMs = CHECK_MS): () => void {
  let holder: ChildProcess | null = null;
  let lastProblem = "";
  const problem = (error: unknown): void => {
    const text = errorMessage(error);
    if (text === lastProblem) return;
    lastProblem = text;
    process.stderr.write(`keep awake: ${text}\n`);
  };
  const release = (): void => {
    holder?.kill();
    holder = null;
  };
  const tick = (): void => {
    try {
      if (!running()) return release();
      if (holder) return;
      const child = spawn("caffeinate", ["-i", "-m", "-s", "-w", String(process.pid)], { stdio: "ignore" });
      holder = child;
      // Gone without being let go: the next check takes it again.
      const gone = (): void => {
        if (holder === child) holder = null;
      };
      child.on("exit", gone);
      child.on("error", (error) => {
        gone();
        problem(error);
      });
      child.unref();
    } catch (error) {
      // A locked database does not mean the work is over: keep what is held and look again.
      problem(error);
    }
  };
  tick();
  const timer = setInterval(tick, checkMs);
  timer.unref();
  return () => {
    clearInterval(timer);
    release();
  };
}