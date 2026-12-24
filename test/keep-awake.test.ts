// The Mac stays awake while there is work, not until a set hour: the service, as the launcher
// starts it, holds caffeinate while Autopilot has jobs under way and lets go when it is switched off. A stand-in caffeinate on PATH
// records its pid and arguments.

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import { autopilotService } from "./autopilot-service-kit.ts";
import { startCore, switchAutopilotOn } from "./core-kit.ts";

test("the Mac is kept awake while Autopilot has work: taken when it is switched on, let go when it is off", async (t) => {
  const bin = mkdtempSync(join(tmpdir(), "autopilot-awake-"));
  const log = join(bin, "log");
  writeFileSync(join(bin, "caffeinate"), `#!/bin/sh\necho "$$ $*" >> '${log}'\nexec sleep 60\n`);
  chmodSync(join(bin, "caffeinate"), 0o755);
  const started = (): { pid: number; args: string }[] =>
    existsSync(log)
      ? readFileSync(log, "utf8").trim().split("\n").map((l) => ({ pid: Number(l.split(" ")[0]), args: l.slice(l.indexOf(" ") + 1) }))
      : [];
  const alive = (pid: number): boolean => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const until = async (what: string, done: () => boolean): Promise<void> => {
    for (let i = 0; i < 100 && !done(); i++) await pause(100);
    assert.ok(done(), what);
  };
  const service = await autopilotService(t);
  const kit = await startCore(t, {
    ...service,
    env: { ...service.env, PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`, AUTOPILOT_KEEP_AWAKE: "1", AUTOPILOT_KEEP_AWAKE_CHECK_MS: "100" },
  });
  t.after(() => {
    for (const c of started()) if (alive(c.pid)) process.kill(c.pid);
    rmSync(bin, { recursive: true, force: true });
  });

  await pause(500);
  assert.equal(started().length, 0, "no work, nothing held");

  await switchAutopilotOn(kit);
  await until("held once a job is under way", () => started().length === 1);
  const first = started()[0];
  assert.ok(first);
  // No -t: there is no hour at which it lets go. -w: it never outlives the service.
  assert.match(first.args, /^-i -m -s -w \d+$/);
  await pause(500);
  assert.equal(started().length, 1, "held once, not once per check");
  assert.ok(alive(first.pid));

  assert.equal((await kit.http.give("set_autopilot", { on: false, reason: "The user stops it" })).refused, null);
  await until("let go when it is off", () => !alive(first.pid));

  assert.equal((await kit.http.give("set_autopilot", { on: true, reason: "on again" })).refused, null);
  await until("held again when it is on again", () => started().length === 2);
});
