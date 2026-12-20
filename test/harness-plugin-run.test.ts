// The registry beyond model roles: plugin install, the plugin's connection check, the schedule and the
// agent start all take their harnesses from src/harnesses. A harness defined inside this file gets all
// four through the public commands with no edit to plugins.ts, schedule.ts or commands.ts. Written before the code.

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { HARNESSES, type HarnessDefinition } from "../src/harnesses/index.ts";
import { openCore, type Core } from "../src/core/core.ts";
import { makeReady } from "./core-kit.ts";

/** A harness that exists only here: plugin and run capabilities, installed by writing one file. */
function fakeHarness(): HarnessDefinition {
  return {
    id: "fake",
    label: "Fake",
    commands: ["fake-harness"],
    plugin: {
      sharesSkills: false,
      present: (_home, dataDir) => existsSync(join(dataDir, ".plugins", "fake", "installed")),
      install: async (t) => {
        const folder = join(t.dataDir, ".plugins", "fake");
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, "installed"), t.urls.core);
        return { harness: "fake", folder, steps: ["wrote the fake plugin"], notes: [] };
      },
      remove: async (t) => {
        const folder = join(t.dataDir, ".plugins", "fake");
        rmSync(folder, { recursive: true, force: true });
        return { harness: "fake", folder, steps: ["removed the fake plugin"], notes: [] };
      },
      connects: async () => ({ connects: true, said: "fake connects" }),
    },
    run: { commandLine: (t, prompt) => [t.command, "--go", prompt] },
  };
}

function machine(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "otium-harness-run-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = join(dir, "home");
  const agents = join(dir, "agents");
  mkdirSync(home);
  mkdirSync(agents);
  const log = join(dir, "log");
  writeFileSync(log, "");
  const script = (name: string, body: string): string => {
    const file = join(dir, name);
    writeFileSync(file, `#!/bin/sh\n${body}\n`);
    chmodSync(file, 0o755);
    return file;
  };
  const stand = (name: string): string => script(name, `echo "${name} $*" >> "${log}"`);
  const env: Record<string, string> = {
    HOME: home,
    AUTOPILOT_LAUNCH_AGENTS: agents,
    AUTOPILOT_LAUNCHCTL: script("launchctl", "true"),
    AUTOPILOT_CLAUDE_COMMAND: stand("claude"),
    AUTOPILOT_CODEX_COMMAND: stand("codex"),
    AUTOPILOT_OPENCODE_COMMAND: join(dir, "no-opencode"),
    AUTOPILOT_FAKE_COMMAND: stand("fake"),
    AUTOPILOT_PIPELINE_MCP_URL: "http://127.0.0.1:8930/mcp",
    PLAYWRIGHT_MCP_URL: "http://127.0.0.1:8932/mcp",
  };
  const data = join(dir, "data");
  makeReady(data);
  return { dir, data, env, said: () => readFileSync(log, "utf8").trim().split("\n").filter(Boolean) };
}

function open(t: TestContext, m: ReturnType<typeof machine>, harnesses: readonly HarnessDefinition[] = [...HARNESSES, fakeHarness()]): Core {
  const core = openCore(m.data, () => new Date("2026-12-20T08:00:00.000Z"), { env: m.env, harnesses });
  t.after(() => core.close());
  return core;
}

const give = (core: Core, name: string, input: Record<string, unknown> = {}) => core.give(name, input, "cli");

test("a harness defined in a test is installed, checked, scheduled, started and removed through the public commands", async (t) => {
  const m = machine(t);
  const core = open(t, m);
  const row = ((await give(core, "list_harnesses"))["harnesses"] as Record<string, any>[]).find((h) => h["harness"] === "fake");
  assert.deepEqual(row?.["capabilities"], ["plugin", "run"]);

  const installed = await give(core, "install_plugin", { harness: "fake" });
  assert.equal(installed["harness"], "fake");
  assert.equal(readFileSync(join(m.data, ".plugins", "fake", "installed"), "utf8"), "http://127.0.0.1:8930/mcp");
  assert.equal(((await give(core, "list_harnesses"))["harnesses"] as Record<string, any>[]).find((h) => h["harness"] === "fake")?.["installed"], true);
  assert.equal((await give(core, "check_harness", { harness: "fake" }))["said"], "fake connects");

  const set = (await give(core, "set_schedule", { harness: "fake", days: ["mon"], time: "08:30", dry_run: true }))["schedule"] as Record<string, any>;
  assert.equal(set["harness"], "fake");
  const wrapper = readFileSync(String(set["wrapper"]), "utf8");
  assert.match(wrapper, /'--go' 'Use the otium-run skill\./);
  assert.ok(existsSync(join(m.data, ".schedule", "run-fake.sh")));

  const started = await give(core, "start_agent", { harness: "fake", dry_run: true, force: true });
  assert.equal(started["harness"], "fake");
  for (let i = 0; i < 40 && !m.said().some((l) => l.startsWith("fake --go")); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(m.said().some((l) => l.startsWith("fake --go Use the otium-run skill.") && /Your worker id is auto-/.test(l)), m.said().join("\n"));

  await give(core, "remove_plugin", { harness: "fake" });
  assert.equal(existsSync(join(m.data, ".plugins", "fake")), false);
  await give(core, "remove_schedule");
  assert.equal(existsSync(join(m.data, ".schedule", "run-fake.sh")), false);
});

test("a harness id nobody defined is refused with the ones that are, by every command that names one", async (t) => {
  const m = machine(t);
  const core = open(t, m);
  const plugin = /Unknown harness "nobody".*claude, codex, opencode, fake/;
  const run = /Unknown harness "nobody".*claude, codex, fake/;
  await assert.rejects(give(core, "install_plugin", { harness: "nobody" }), plugin);
  await assert.rejects(give(core, "remove_plugin", { harness: "nobody" }), plugin);
  await assert.rejects(give(core, "check_harness", { harness: "nobody" }), plugin);
  await assert.rejects(give(core, "set_schedule", { harness: "nobody", days: ["mon"], time: "08:30" }), run);
  await assert.rejects(give(core, "start_agent", { harness: "nobody" }), /Unknown harness "nobody".*claude, codex, fake, hermes/);
  // OpenCode has a plugin but no run capability: it is refused for the schedule.
  await assert.rejects(give(core, "set_schedule", { harness: "opencode", days: ["mon"], time: "08:30" }), /Unknown harness "opencode".*claude, codex, fake/);
});

test("installing with no harness named installs only those found on this computer and says which it skipped", async (t) => {
  const m = machine(t);
  const core = open(t, m);
  const result = await give(core, "install_plugin");
  assert.deepEqual(result["installed"], ["claude", "codex", "fake"]);
  assert.deepEqual((result["skipped"] as { harness: string }[]).map((s) => s.harness), ["opencode"]);
  assert.match(String((result["skipped"] as { why: string }[])[0]?.why), /OpenCode is not found/);
  assert.deepEqual(m.said().filter((l) => l.startsWith("claude plugin install")).length, 1);
  assert.ok(existsSync(join(m.data, ".plugins", "fake", "installed")));
  // Named, it is the same answer as before: that harness alone.
  const one = await give(core, "install_plugin", { harness: "codex" });
  assert.deepEqual([one["installed"], one["skipped"]], [["codex"], []]);
  await assert.rejects(give(core, "remove_plugin"), /Name the harness to remove/);
});

test("the harness list and the schedule's start choice come from the registry", async (t) => {
  const m = machine(t);
  const core = open(t, m, HARNESSES.filter((h) => h.id !== "opencode"));
  const ids = ((await give(core, "list_harnesses"))["harnesses"] as { harness: string }[]).map((h) => h.harness);
  assert.deepEqual(ids, ["claude", "codex", "hermes"]);
});

test("no harness is named as a string literal in src/core outside src/harnesses", () => {
  const roots = ["src/core"];
  const found: string[] = [];
  for (const root of roots) {
    for (const name of readdirSync(new URL(`../${root}`, import.meta.url), { recursive: true, encoding: "utf8" })) {
      if (!name.endsWith(".ts")) continue;
      const text = readFileSync(new URL(`../${root}/${name}`, import.meta.url), "utf8");
      text.split("\n").forEach((line, i) => {
        if (/["'`](claude|codex|opencode)["'`]/.test(line)) found.push(`${root}/${name}:${i + 1}`);
      });
    }
  }
  assert.deepEqual(found, []);
});
