// `otium app`: building Otium.app on the user's Mac, putting it in Applications and keeping it
// current. npm, Electron's packager and `open` are stand-ins; the folders are real.

import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { listen, type Message } from "../app/src/socket.ts";
import { refreshApp, runApp } from "../src/cli/app.ts";
import { loadContext } from "../src/cli/context.ts";
import { macSystem, type System } from "../src/cli/system.ts";

const REPO = join(import.meta.dirname, "..");

function scratch(options: { buildFails?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), "oa-"));
  const apps = join(root, "Applications");
  mkdirSync(apps);
  mkdirSync(join(root, "runs", "services"), { recursive: true });
  cpSync(join(REPO, "app"), join(root, "app"), { recursive: true, filter: (f) => !f.includes("node_modules") });
  writeFileSync(join(root, "package.json"), '{"version":"1.2.3"}');
  const ran: string[] = [];
  const real = macSystem();
  const system: System = {
    ...real,
    interactive: async (c, args) => (ran.push([c, ...args.map((a) => a.replaceAll(root, "."))].join(" ")), 0),
    run: async (c, args) => {
      if (args[0]?.endsWith("build.ts")) {
        ran.push("build");
        if (options.buildFails) return { code: 1, stdout: "", stderr: "no room on the disk\n" };
        const bundle = join(args[1] as string, "Otium-darwin", "Otium.app");
        mkdirSync(join(bundle, "Contents", "Resources"), { recursive: true });
        cpSync(args[2] as string, join(bundle, "Contents", "Resources", "otium.json"));
        writeFileSync(join(bundle, "Contents", "Info.plist"), "dev.otium.app");
        return { code: 0, stdout: `${bundle}\n`, stderr: "" };
      }
      if (c === "open") return ran.push(`open ${args.map((a) => a.replaceAll(root, ".")).join(" ")}`), { code: 0, stdout: "", stderr: "" };
      return real.run(c, args);
    },
  };
  const said: string[] = [];
  const ctx = loadContext(root, system, { AUTOPILOT_APPS_DIR: apps, PATH: "/custom/bin:/usr/bin" });
  const app = join(apps, "Otium.app");
  return { root, app, ran, said, ctx, say: (l: string) => void said.push(l) };
}

const configOf = (app: string) => JSON.parse(readFileSync(join(app, "Contents", "Resources", "otium.json"), "utf8")) as Record<string, string>;

/** A running app, as its socket shows it. */
async function running(t: TestContext, root: string): Promise<Message[]> {
  const got: Message[] = [];
  const server = await listen(join(root, "runs", "services", "app.sock"), async (m) => got.push(m) > 0);
  t.after(() => server.close());
  return got;
}

test("install builds the app for this copy of Otium, puts it in Applications and opens it", async () => {
  const s = scratch();
  assert.equal(await runApp(s.ctx, "install", s.say), 0);
  assert.deepEqual(s.ran, ["npm ci --no-audit --no-fund", "build", "open ./Applications/Otium.app"]);
  const config = configOf(s.app);
  assert.equal(config["root"], s.root);
  assert.equal(config["dashboard"], "http://127.0.0.1:6090/");
  assert.match(config["path"] ?? "", /\/custom\/bin/, "the launcher finds the user's programs");
  assert.match(s.said.join("\n"), /In Applications/);
});

test("a build that fails says why and leaves the installed app alone", async () => {
  const s = scratch({ buildFails: true });
  mkdirSync(join(s.app, "Contents", "Resources"), { recursive: true });
  writeFileSync(join(s.app, "Contents", "Info.plist"), "dev.otium.app");
  writeFileSync(join(s.app, "Contents", "Resources", "otium.json"), JSON.stringify({ root: s.root, build: "old" }));
  assert.equal(await runApp(s.ctx, "install", s.say), 1);
  assert.match(s.said.join("\n"), /no room on the disk/);
  assert.equal(configOf(s.app)["build"], "old");
});

test("another program called Otium is never replaced or removed", async () => {
  const s = scratch();
  mkdirSync(join(s.app, "Contents"), { recursive: true });
  writeFileSync(join(s.app, "Contents", "Info.plist"), "com.example.other");
  assert.equal(await runApp(s.ctx, "install", s.say), 1);
  assert.equal(await runApp(s.ctx, "uninstall", s.say), 1);
  assert.equal(readFileSync(join(s.app, "Contents", "Info.plist"), "utf8"), "com.example.other");
  assert.deepEqual(s.ran, []);
});

test("an update rebuilds an installed app only when the app changed, and has an open one start again", async (t) => {
  const s = scratch();
  assert.equal(await refreshApp(s.ctx, s.say), false, "an update never installs it");
  await runApp(s.ctx, "install", s.say);
  s.ran.length = 0;
  assert.equal(await refreshApp(s.ctx, s.say), false);
  assert.deepEqual(s.ran, []);

  writeFileSync(join(s.root, "app", "src", "words.ts"), "// changed\n");
  const told = await running(t, s.root);
  assert.equal(await refreshApp(s.ctx, s.say), true);
  assert.deepEqual(told, [{ do: "relaunch" }]);
  assert.ok(!s.ran.join("\n").includes("open "), "a closed app is not opened by an update");
});

test("an app that belongs to another copy of Otium is left to that copy's updates", async () => {
  const s = scratch();
  await runApp(s.ctx, "install", s.say);
  const file = join(s.app, "Contents", "Resources", "otium.json");
  writeFileSync(file, JSON.stringify({ ...configOf(s.app), root: "/elsewhere", build: "old" }));
  s.ran.length = 0;
  assert.equal(await refreshApp(s.ctx, s.say), false);
  assert.deepEqual(s.ran, []);
});

test("uninstall removes the app and nothing of the user's", async () => {
  const s = scratch();
  await runApp(s.ctx, "install", s.say);
  assert.equal(await runApp(s.ctx, "uninstall", s.say), 0);
  assert.equal(existsSync(s.app), false);
  assert.ok(existsSync(join(s.root, "runs")));
  assert.equal(await runApp(s.ctx, "bogus", s.say), 2);
});
