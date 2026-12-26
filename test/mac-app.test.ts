// The Mac app without its window: when it starts, watches and stops the services, what it says in the
// menu bar, which links it opens itself, and the notifications the service hands it. The windows
// are Electron's and are looked at by hand.

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

import { Keeper, readServices, type Services } from "../app/src/keeper.ts";
import { whereTo } from "../app/src/links.ts";
import { forgetPdfs, keepPdf } from "../app/src/pdf.ts";
import { listen, type Message } from "../app/src/socket.ts";
import { Updates, type Newer } from "../app/src/updates.ts";
import { barTitle, barWords, quitQuestion, updateQuestion } from "../app/src/words.ts";
import { MacNotifier } from "../src/review/notify.ts";

const UP: Services = { pipeline: "up", browser: "up", review: "up" };
const DOWN: Services = { pipeline: "none", browser: "none", review: "none" };

/** A keeper over services the test sets, with every command it gave. */
function kept(first: Services, fail?: () => string | null) {
  const box = { services: first, at: 0, gave: [] as string[], updateFails: null as string | null };
  const keeper = new Keeper({
    look: () => box.services,
    now: () => box.at,
    otium: async (command) => {
      box.gave.push(command);
      const problem = command === "start" ? (fail?.() ?? null) : command === "update" ? box.updateFails : null;
      if (problem === null && command !== "update") box.services = command === "start" ? UP : DOWN;
      return problem;
    },
  });
  const tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      box.at += 5_000;
      await keeper.tick();
    }
  };
  return { box, keeper, tick };
}

test("opening the app starts the services, or joins those that already run", async () => {
  const cold = kept(DOWN);
  await cold.keeper.open();
  assert.deepEqual(cold.box.gave, ["start"]);
  assert.equal(cold.keeper.state.phase, "running");

  const warm = kept(UP);
  await warm.keeper.open();
  assert.deepEqual(warm.box.gave, []);
  assert.equal(warm.keeper.state.phase, "running");
});

test("services stopped from the terminal stay stopped", async () => {
  const k = kept(UP);
  await k.keeper.open();
  k.box.services = DOWN;
  await k.tick(5);
  assert.equal(k.keeper.state.phase, "stopped");
  assert.deepEqual(k.box.gave, []);
});

test("a service that died on its own is started again, but not on the first look", async () => {
  const k = kept(UP);
  await k.keeper.open();
  k.box.services = { ...UP, pipeline: "died" };
  await k.tick();
  assert.deepEqual(k.box.gave, [], "a stop in progress looks the same for a moment");
  await k.tick();
  assert.deepEqual(k.box.gave, ["stop", "start"]);
  assert.equal(k.keeper.state.phase, "running");
});

test("while the service that applies still runs, the app asks before it restarts anything", async () => {
  const k = kept(UP);
  await k.keeper.open();
  k.box.services = { ...UP, review: "died" };
  await k.tick(5);
  assert.deepEqual(k.box.gave, [], "an application could be cut off");
  assert.equal(k.keeper.state.phase, "failed");
  assert.match(k.keeper.state.problem ?? "", /dashboard/i);
  await k.keeper.restart();
  assert.equal(k.keeper.state.phase, "running");
});

test("services that keep dying are not started for ever", async () => {
  const k = kept(UP);
  await k.keeper.open();
  for (let i = 0; i < 8; i++) {
    k.box.services = { ...UP, pipeline: "died" };
    await k.tick(2);
  }
  assert.equal(k.box.gave.filter((c) => c === "start").length, 3);
  assert.equal(k.keeper.state.phase, "failed");
});

test("a start that fails says why and can be tried again", async () => {
  let why: string | null = "Google Chrome not found";
  const k = kept(DOWN, () => why);
  await k.keeper.open();
  assert.deepEqual(k.keeper.state, { phase: "failed", problem: "Google Chrome not found" });
  await k.tick(4);
  assert.equal(k.box.gave.length, 1, "it does not try by itself");
  assert.equal(k.keeper.state.problem, "Google Chrome not found", "the reason stays");
  why = null;
  await k.keeper.restart();
  assert.equal(k.keeper.state.phase, "running");
});

test("two starts at once are one", async () => {
  const k = kept(DOWN);
  await Promise.all([k.keeper.open(), k.keeper.open(), k.tick()]);
  assert.deepEqual(k.box.gave, ["start"]);
});

test("a pid file from before the Mac restarted says nothing, whoever has that number now", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "otium-app-"));
  const file = (name: string, pid: number) => writeFileSync(join(dir, `${name}.pid`), String(pid));
  file("pipeline", process.pid);
  file("browser", 2147483000);
  const boot = new Date(Date.now() - 60_000);
  assert.deepEqual(readServices(dir, boot), { pipeline: "up", browser: "died", review: "none" });
  const before = new Date(boot.getTime() - 60_000);
  for (const name of ["pipeline", "browser"]) utimesSync(join(dir, `${name}.pid`), before, before);
  assert.deepEqual(readServices(dir, boot), DOWN);
  void t;
});

const autopilot = { on: true, practice: false, waits: null, daily: { limit: 15, sent: 9 }, agents: [] as unknown[] };

test("the menu bar shows how many went out while Autopilot sends, and says the rest in words", () => {
  assert.equal(barTitle("running", autopilot), "9");
  assert.equal(barTitle("running", { ...autopilot, on: false }), "");
  assert.equal(barTitle("running", { ...autopilot, practice: true }), "");
  assert.equal(barTitle("stopped", autopilot), "");
  assert.equal(barWords("running", autopilot, 1), "Autopilot is on. 9 of 15 sent. One job needs you.");
  assert.equal(barWords("running", { ...autopilot, waits: "The daily limit is reached" }, 0), "Autopilot waits: The daily limit is reached.");
  assert.equal(barWords("running", { ...autopilot, on: false }, 2), "Autopilot is off. 2 jobs need you.");
  assert.equal(barWords("stopped", null, 0), "Otium is stopped.");
  assert.equal(barWords("running", null, 0), "Otium is running.");
});

test("quitting asks first only when it would end something", () => {
  assert.equal(quitQuestion("running", { ...autopilot, on: false }), null);
  assert.equal(quitQuestion("stopped", autopilot), null);
  assert.match(quitQuestion("running", autopilot) ?? "", /Autopilot is on/);
  assert.match(quitQuestion("running", { ...autopilot, on: false, agents: [{}] }) ?? "", /working on a job/);
  assert.match(quitQuestion("running", null) ?? "", /cannot tell/, "what it does not know it asks about");
});

test("only the dashboard opens in the app; web pages open in the browser and nothing else opens at all", () => {
  const home = "http://127.0.0.1:6090/";
  assert.equal(whereTo("http://127.0.0.1:6090/#jobs", home), "here");
  assert.equal(whereTo("https://jobs.example.com/1", home), "browser");
  assert.equal(whereTo("mailto:jobs@example.com", home), "browser");
  for (const bad of ["http://127.0.0.1:6091/", "http://localhost:8930/mcp"]) assert.equal(whereTo(bad, home), "browser", bad);
  for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "smb://host/share", "blob:https://example.com/1", "blob:http://127.0.0.1:6090/4c0e", "not a url", "x-apple.systempreferences:"]) assert.equal(whereTo(bad, home), "nowhere", bad);
});

test("a PDF is kept under its own name for the Mac's viewer, and only until the app quits", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "otium-app-")), "shown");
  const pdf = Buffer.from("%PDF-1.7 a CV");
  const cv = keepPdf(dir, "Robin Example CV.pdf", pdf.toString("base64"));
  const other = keepPdf(dir, "Robin Example CV.pdf", pdf.toString("base64"));
  assert.equal(basename(cv ?? ""), "Robin Example CV.pdf");
  assert.notEqual(cv, other, "one that is still open is not written over");
  assert.deepEqual(readFileSync(cv ?? ""), pdf);
  assert.equal(statSync(cv ?? "").mode & 0o077, 0, "only the user can read it");
  forgetPdfs(dir);
  assert.throws(() => readdirSync(dir));
});

test("a page can have nothing but a PDF kept, and nowhere else", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "otium-app-")), "shown");
  const pdf = Buffer.from("%PDF-1.7").toString("base64");
  assert.equal(keepPdf(dir, "run.command", Buffer.from("#!/bin/sh").toString("base64")), null);
  assert.equal(keepPdf(dir, 7, pdf), null);
  assert.equal(keepPdf(dir, "a.pdf", { length: 1 }), null);
  for (const name of ["../../escape.pdf", "/etc/x.pdf", "..", ".hidden", "a\u0000b.pdf", "run.command", "", "x".repeat(400)]) {
    const path = keepPdf(dir, name, pdf) ?? "";
    assert.equal(dirname(dirname(path)), dir, name);
    assert.match(basename(path), /^[^./][^/\0]*\.pdf$/, name);
  }
});

/** A notifier with the app listening as `answer` says, and a stand-in terminal-notifier that leaves a file. */
async function notifying(t: TestContext, answer: ((m: Message) => Promise<boolean>) | null) {
  const dir = mkdtempSync(join(tmpdir(), "otium-app-"));
  const socket = join(dir, "app.sock");
  const command = join(dir, "terminal-notifier");
  const fellBack = join(dir, "fell-back");
  writeFileSync(command, `#!/bin/sh\necho "$@" > "${fellBack}"\n`, { mode: 0o755 });
  if (answer) {
    const server = await listen(socket, answer);
    t.after(() => server.close());
  }
  return { notifier: new MacNotifier("http://127.0.0.1:6090/", command, socket), fellBack };
}

const until = async (ok: () => boolean): Promise<void> => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(ok());
};
const { existsSync } = await import("node:fs");
const NOTICE = { title: "Example GmbH, AI Engineer", message: "Needs you: a CAPTCHA", jobId: "job-7" };

test("a notification goes to the app while it is open", async (t) => {
  const got: Message[] = [];
  const { notifier, fellBack } = await notifying(t, async (m) => got.push(m) > 0);
  notifier.post("text", NOTICE);
  await until(() => got.length === 1);
  assert.deepEqual(got, [{ do: "notify", ...NOTICE }]);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(existsSync(fellBack), false, "it is told once");
});

test("without the app, or when macOS does not let it notify, the notification comes the old way", async (t) => {
  for (const answer of [null, async () => false]) {
    const { notifier, fellBack } = await notifying(t, answer);
    notifier.post("text", NOTICE);
    await until(() => existsSync(fellBack));
  }
});

test("the app's socket takes only what it knows", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "otium-app-"));
  const got: Message[] = [];
  const server = await listen(join(dir, "app.sock"), async (m) => got.push(m) > 0);
  t.after(() => server.close());
  const { tell } = await import("../app/src/socket.ts");
  assert.equal(await tell(join(dir, "app.sock"), { do: "run", command: "rm" } as unknown as Message), false);
  assert.equal(await tell(join(dir, "app.sock"), { do: "relaunch" }), true);
  assert.deepEqual(got, [{ do: "relaunch" }]);
  assert.equal(await tell(join(dir, "none.sock"), { do: "relaunch" }), false);
});

const NEWER: Newer = { kind: "newer", version: "1.1.0", changes: ["A better thing"], blocked: null };

function updating(first: Services, found: Newer) {
  const k = kept(first);
  const box = { found, looks: 0 };
  const updates = new Updates({ look: async () => (box.looks++, box.found), keeper: k.keeper, now: () => 1_000 });
  return { ...k, updates, there: box };
}

test("an update stops the services, updates and starts them again", async () => {
  const u = updating(UP, NEWER);
  await u.keeper.open();
  await u.updates.look();
  assert.deepEqual(u.updates.state, { ...NEWER, checkedAt: 1_000, problem: null });
  assert.deepEqual(u.box.gave, [], "looking changes nothing");
  await u.updates.run();
  assert.deepEqual(u.box.gave, ["stop", "update", "start"]);
  assert.equal(u.keeper.state.phase, "running");
  assert.equal(u.updates.state.kind, "current");
});

test("an update of a stopped Otium starts it, as opening it would", async () => {
  const u = updating(DOWN, NEWER);
  await u.updates.run();
  assert.deepEqual(u.box.gave, ["update", "start"]);
});

test("an update that fails says why, and Otium runs again", async () => {
  const u = updating(UP, NEWER);
  await u.keeper.open();
  u.box.updateFails = "No room on the disk";
  await u.updates.run();
  assert.deepEqual(u.box.gave, ["stop", "update", "start"]);
  assert.equal(u.keeper.state.phase, "running");
  assert.equal(u.updates.state.problem, "No room on the disk");
  assert.equal(u.updates.state.kind, "newer", "it can be tried again");
});

test("nothing is stopped when there is nothing to update to, or an update could not go through", async () => {
  for (const found of [{ kind: "current", version: "1.0.0", changes: [], blocked: null }, { kind: "unknown", version: null, changes: [], blocked: null }, { ...NEWER, blocked: "You changed files." }] as Newer[]) {
    const u = updating(UP, NEWER);
    await u.keeper.open();
    await u.updates.look();
    u.there.found = found;
    await u.updates.run();
    assert.deepEqual(u.box.gave, [], found.kind);
  }
});

test("a look that finds no connection keeps what was found before", async () => {
  const u = updating(UP, NEWER);
  await u.updates.look();
  u.there.found = { kind: "unknown", version: null, changes: [], blocked: null };
  await u.updates.look();
  assert.deepEqual(u.updates.state.changes, NEWER.changes);
});

test("the services that are down for an update are not taken for dead", async () => {
  const k = kept(UP);
  await k.keeper.open();
  const done = k.keeper.update();
  assert.equal(k.keeper.state.phase, "updating");
  await Promise.all([k.tick(3), done]);
  assert.deepEqual(k.box.gave, ["stop", "update", "start"]);
});

test("updating asks first only when it would cut off a job", () => {
  assert.equal(updateQuestion("running", autopilot), null, "Autopilot goes on by itself afterwards");
  assert.match(updateQuestion("running", { ...autopilot, agents: [{}] }) ?? "", /cuts it off/);
  assert.match(updateQuestion("running", null) ?? "", /does not answer/);
  assert.equal(updateQuestion("stopped", null), null);
});
