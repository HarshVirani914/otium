// The writer and judge models: what the settings choose, a harness call through a fake command
// (no real model), an endpoint call against a fake endpoint, each way either fails, and the
// dashboard's test button over both.

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { macSystem, SERVICES, type System } from "../src/cli/system.ts";
import { callModel, ModelCallError, modelChoice, sameModelNote } from "../src/core/model-call.ts";
import { tailoringView, testTailoringModel } from "../src/review/connections.ts";
import type { ControlConfig } from "../src/review/control-config.ts";
import { FakeModel } from "./fake-model.ts";
import { seeded } from "./settings-kit.ts";

const dir = mkdtempSync(join(tmpdir(), "otium-model-test-"));
const endpoint = new FakeModel();
const api = await endpoint.start();
after(() => endpoint.stop());

/** A harness stand-in: records its arguments, folder and stdin, then does what `body` says. */
function fake(name: string, body: string): string {
  const file = join(dir, name);
  writeFileSync(file, `#!/bin/bash\nprintf '%s\\n' "$@" > "${file}.args"\npwd > "${file}.cwd"\ncat > "${file}.stdin"\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

function rig(set: Record<string, unknown> = {}, commands: { claude?: string; codex?: string } = {}, key: string | null = "sk-test-key") {
  const settings = seeded({});
  if (Object.keys(set).length > 0) settings.apply({ set }, "cli");
  const system: System = {
    ...macSystem(),
    keychain: { has: async () => key !== null, get: async (s) => (s === SERVICES.model ? key : null), set: async () => {}, remove: async () => {} },
  };
  const env = { AUTOPILOT_CLAUDE_COMMAND: commands.claude ?? join(dir, "absent"), AUTOPILOT_CODEX_COMMAND: commands.codex ?? join(dir, "absent") };
  const cfg: ControlConfig = { settings, env, system };
  return { cfg, deps: { settings, env, system } };
}

const failsWith = (reason: string, message: RegExp) => (error: unknown) => {
  assert.ok(error instanceof ModelCallError, String(error));
  assert.equal(error.reason, reason, error.message);
  assert.match(error.message, message);
  return true;
};

test("by default the judge is off", () => {
  assert.deepEqual(modelChoice(rig().cfg.settings, "judge"), { provider: "off", model: "" });
});

test("turned on, the judge is a smaller Claude Code model than the writer", () => {
  const { cfg } = rig({ "tailoring.judge": "claude" });
  assert.deepEqual(modelChoice(cfg.settings, "writer"), { provider: "claude", model: "sonnet" });
  assert.deepEqual(modelChoice(cfg.settings, "judge"), { provider: "claude", model: "haiku" });
  assert.equal(sameModelNote(cfg.settings), null);
});

test("one model for both is allowed, with a note", () => {
  const { cfg } = rig({ "tailoring.judge": "claude", "tailoring.judge_model": "sonnet" });
  assert.match(tailoringView(cfg).note ?? "", /same model as the writer/);
});

test("a judge that is off is never called, and the test button says so", async () => {
  const claude = fake("never", "echo called");
  const { cfg, deps } = rig({ "tailoring.judge": "off", "tailoring.judge_model": "sonnet" }, { claude });
  assert.deepEqual(modelChoice(cfg.settings, "judge"), { provider: "off", model: "" });
  assert.equal(tailoringView(cfg).note, null);
  await assert.rejects(callModel("judge", "x", deps), failsWith("off", /judge is off/));
  const result = await testTailoringModel(cfg, { role: "judge" });
  assert.deepEqual([result.ok, result.reason], [false, "off"]);
  assert.ok(!existsSync(`${claude}.args`), "nothing was run");
  assert.throws(() => cfg.settings.apply({ set: { "tailoring.writer": "off" } }, "cli"), /one of claude, codex, endpoint/);
});

test("an empty model name follows the provider", () => {
  const { cfg } = rig({ "tailoring.writer": "codex", "tailoring.judge": "endpoint", "model.models": ["main-model", "other"] });
  assert.deepEqual(modelChoice(cfg.settings, "writer"), { provider: "codex", model: "" });
  assert.deepEqual(modelChoice(cfg.settings, "judge"), { provider: "endpoint", model: "main-model" });
});

test("Claude Code gets the prompt on stdin, no tools, no saved session, in an empty folder", async () => {
  const claude = fake("claude-ok", 'echo "  Dear team,  "');
  const { deps } = rig({}, { claude });
  assert.equal(await callModel("writer", "Write a letter.", deps), "Dear team,");
  assert.equal(readFileSync(`${claude}.stdin`, "utf8"), "Write a letter.");
  const args = readFileSync(`${claude}.args`, "utf8").split("\n");
  assert.deepEqual(args.slice(0, -1), ["-p", "--safe-mode", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--model", "sonnet"]);
  assert.match(readFileSync(`${claude}.cwd`, "utf8"), /otium-model-/);
});

test("Codex answers through its last-message file, not its progress output", async () => {
  const codex = fake("codex-ok", 'while [ $# -gt 0 ]; do [ "$1" = --output-last-message ] && echo "the answer" > "$2"; shift; done\necho progress');
  const { deps } = rig({ "tailoring.judge": "codex", "tailoring.judge_model": "some-model" }, { codex });
  assert.equal(await callModel("judge", "Judge this.", deps), "the answer");
  assert.match(readFileSync(`${codex}.args`, "utf8"), /--ephemeral[\s\S]*--model\nsome-model\n-\n$/);
});

test("a harness failure says which kind it is", async () => {
  const cases: [string, string, string, RegExp][] = [
    ["signed-out", 'echo "Not logged in · Please run /login"; exit 1', "not_signed_in", /not signed in.*claude \/login/],
    ["limit", 'echo "You have hit your usage limit"; exit 1', "refused", /refused the request: You have hit/],
    ["crash", 'echo "segmentation fault" >&2; exit 3', "failed", /segmentation fault/],
    ["silent", "exit 0", "empty", /answered with nothing/],
  ];
  for (const [name, body, reason, message] of cases) {
    const { deps } = rig({}, { claude: fake(name, body) });
    await assert.rejects(callModel("writer", "x", deps), failsWith(reason, message));
  }
  await assert.rejects(callModel("writer", "x", rig().deps), failsWith("not_found", /Claude Code is not found/));
});

test("a harness that hangs is stopped at the time limit, with what it started", async () => {
  const { deps } = rig({}, { claude: fake("slow", "sleep 30") });
  const started = Date.now();
  await assert.rejects(callModel("writer", "x", { ...deps, timeoutMs: 500 }), failsWith("timeout", /no answer within/));
  assert.ok(Date.now() - started < 10_000);
});

const onEndpoint = { "tailoring.writer": "endpoint", "tailoring.writer_model": "main-model", "model.api": api };

test("an endpoint gets a chat request with the Keychain key", async () => {
  endpoint.reset();
  assert.equal(await callModel("writer", "Hello", rig(onEndpoint).deps), "OK");
  assert.equal(endpoint.requests[0]?.authorization, "Bearer sk-test-key");
  assert.equal(endpoint.requests[0]?.model, "main-model");
  assert.deepEqual(endpoint.requests[0]?.messages, [{ role: "user", content: "Hello" }]);
});

test("an endpoint failure says which kind it is, without the key", async () => {
  endpoint.reset();
  const { deps } = rig(onEndpoint);
  endpoint.script({ status: 401 });
  await assert.rejects(callModel("writer", "x", deps), failsWith("not_signed_in", /refused the key \(HTTP 401\)/));
  endpoint.script({ status: 429, message: "slow down sk-test-key" });
  await assert.rejects(callModel("writer", "x", deps), (e: Error) => failsWith("refused", /HTTP 429.*slow down \*\*\*/)(e));
  endpoint.script({ status: 200, delayMs: 2000 });
  await assert.rejects(callModel("writer", "x", { ...deps, timeoutMs: 200 }), failsWith("timeout", /no answer within/));
  await assert.rejects(callModel("writer", "x", rig({ "tailoring.writer": "endpoint", "tailoring.writer_model": "m" }).deps), failsWith("not_set_up", /No endpoint is set/));
});

test("the test button shows the answer, or why there is none", async () => {
  const good = rig({}, { claude: fake("button-ok", 'echo "I am a fake."') });
  const ok = await testTailoringModel(good.cfg, { role: "writer" });
  assert.deepEqual([ok.ok, ok.answer, ok.error], [true, "I am a fake.", null]);

  const bad = rig({ "tailoring.judge": "claude" }, { claude: fake("button-out", 'echo "Not logged in"; exit 1') });
  const no = await testTailoringModel(bad.cfg, { role: "judge" });
  assert.deepEqual([no.ok, no.reason], [false, "not_signed_in"]);
  assert.match(no.error ?? "", /not signed in/);

  await assert.rejects(testTailoringModel(bad.cfg, { role: "reader" }), /writer or judge/);
});
