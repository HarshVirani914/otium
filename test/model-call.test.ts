// The model roles (writer, judge, mail reader): what the settings choose, a harness call through a fake command
// (no real model), an endpoint call against a fake endpoint, each way either fails, and the
// dashboard's test button over both.

import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { macSystem, SERVICES, type System } from "../src/cli/system.ts";
import { callModel, ModelCallError, modelChoice, type CallRecord } from "../src/core/model-call.ts";
import { withModelScope } from "../src/core/model-scope.ts";
import { testTailoringModel } from "../src/review/connections.ts";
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

test("by default the writer is Claude Code and the judge and mail reader are on LISA", () => {
  const { cfg } = rig({ "model.models": ["main-model", "other"] });
  assert.deepEqual(modelChoice(cfg.settings, "writer"), { provider: "claude", model: "sonnet" });
  assert.deepEqual(modelChoice(cfg.settings, "judge"), { provider: "lisa", model: "main-model" });
  assert.deepEqual(modelChoice(cfg.settings, "mail"), { provider: "lisa", model: "main-model" });
});

test("a role on Claude Code with no model named gets the small model for the judge and mail", () => {
  const { cfg } = rig({ "models.judge": "claude", "models.mail": "claude" });
  assert.deepEqual(modelChoice(cfg.settings, "judge"), { provider: "claude", model: "haiku" });
  assert.deepEqual(modelChoice(cfg.settings, "mail"), { provider: "claude", model: "haiku" });
});

test("a role on the local model server uses its model, whatever LISA lists", () => {
  const { cfg } = rig({ "models.mail": "local", "models.local_model": "llama3:8b", "model.models": ["main-model"] });
  assert.deepEqual(modelChoice(cfg.settings, "mail"), { provider: "local", model: "llama3:8b" });
});

test("a setting that makes the judge the writer's own model is refused, whichever side is edited", () => {
  const { cfg } = rig({ "models.judge": "claude", "models.judge_model": "haiku" });
  assert.throws(() => cfg.settings.apply({ set: { "models.writer_model": "haiku" } }, "cli"), /judge must be a different model than the writer/);
  assert.throws(() => cfg.settings.apply({ set: { "models.judge_model": "sonnet" } }, "cli"), /judge must be a different model than the writer/);
  assert.throws(() => cfg.settings.apply({ set: { "models.judge": "lisa", "models.judge_model": "", "models.writer": "lisa", "model.models": ["one"] } }, "cli"), /different model/);
  assert.throws(() => cfg.settings.apply({ set: { "models.writer": "off" } }, "cli"), /one of claude, codex, opencode, lisa, local, custom/);
});

test("a stored judge that equals the writer is refused at the call too", async () => {
  const { deps } = rig({}, {});
  // The check at save time cannot see a change to the models LISA lists, so the call looks again.
  deps.settings.apply({ set: { "models.writer": "lisa", "models.writer_model": "one", "models.judge": "lisa", "model.models": ["two"] } }, "cli");
  deps.settings.apply({ set: { "model.models": ["one"] } }, "cli");
  await assert.rejects(callModel("judge", "x", { ...deps, backoffMs: [] }), failsWith("same_model", /different model/));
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

const onLisa = { "models.writer": "lisa", "models.writer_model": "main-model", "model.api": api };

test("LISA gets a chat request with the Keychain key", async () => {
  endpoint.reset();
  assert.equal(await callModel("writer", "Hello", rig(onLisa).deps), "OK");
  assert.equal(endpoint.requests[0]?.authorization, "Bearer sk-test-key");
  assert.equal(endpoint.requests[0]?.model, "main-model");
  assert.deepEqual(endpoint.requests[0]?.messages, [{ role: "user", content: "Hello" }]);
});

test("each role reaches the backend its setting names", async () => {
  const local = new FakeModel();
  const localApi = await local.start();
  try {
    endpoint.reset();
    const claude = fake("route-claude", 'echo "from claude"');
    const { deps } = rig({ "models.writer": "claude", "models.judge": "lisa", "models.mail": "local", "models.judge_model": "main-model", "models.local_api": localApi, "models.local_model": "tiny", "model.api": api }, { claude });
    assert.equal(await callModel("writer", "w", deps), "from claude");
    assert.equal(await callModel("judge", "j", deps), "OK");
    assert.equal(await callModel("mail", "m", deps), "OK");
    assert.deepEqual(endpoint.requests.map((r) => [r.model, r.authorization]), [["main-model", "Bearer sk-test-key"]]);
    assert.deepEqual(local.requests.map((r) => [r.model, r.authorization]), [["tiny", "Bearer local"]]);
  } finally {
    local.stop();
  }
});

test("a failure says which kind it is, without the key", async () => {
  endpoint.reset();
  const { deps } = rig(onLisa);
  const once = { ...deps, backoffMs: [] };
  endpoint.script({ status: 401 });
  await assert.rejects(callModel("writer", "x", once), failsWith("not_signed_in", /refused the key \(HTTP 401\)/));
  endpoint.script({ status: 400, message: "bad request sk-test-key" });
  await assert.rejects(callModel("writer", "x", once), failsWith("refused", /HTTP 400.*bad request \*\*\*/));
  endpoint.script({ status: 429, message: "slow down sk-test-key" });
  await assert.rejects(callModel("writer", "x", once), failsWith("unavailable", /HTTP 429.*slow down \*\*\*/));
  endpoint.script({ status: 200, delayMs: 2000 });
  await assert.rejects(callModel("writer", "x", { ...once, timeoutMs: 200 }), failsWith("timeout", /no answer within/));
  await assert.rejects(callModel("writer", "x", rig({ "models.writer": "lisa", "models.writer_model": "m" }).deps), failsWith("not_set_up", /No address is set for LISA/));
  await assert.rejects(callModel("mail", "x", rig({ "models.mail": "local", "models.local_model": "m" }).deps), failsWith("not_set_up", /No address is set for The local model server/));
});

test("a backend that is away is waited for and tried again, and never replaced by another", async () => {
  endpoint.reset();
  const { deps } = rig(onLisa);
  const waits: number[] = [];
  const patient = { ...deps, backoffMs: [5, 10, 20], sleep: async (ms: number) => void waits.push(ms) };
  endpoint.script({ status: 503 }, { status: 429 });
  assert.equal(await callModel("writer", "x", patient), "OK");
  assert.deepEqual(waits, [5, 10]);
  assert.equal(endpoint.requests.length, 3);
  waits.length = 0;
  endpoint.reset();
  endpoint.down = "503";
  await assert.rejects(callModel("writer", "x", patient), failsWith("unavailable", /HTTP 503/));
  assert.deepEqual(waits, [5, 10, 20]);
  assert.equal(endpoint.requests.length, 4);
  endpoint.down = false;
});

test("every call is recorded once, with what it came to", async () => {
  endpoint.reset();
  const { deps } = rig(onLisa);
  const seen: CallRecord[] = [];
  const watched = { ...deps, backoffMs: [1], sleep: async () => {}, usage: (c: CallRecord) => void seen.push(c) };
  endpoint.script({ status: 503 });
  await callModel("writer", "x", watched);
  await withModelScope({ run: "run-3", job: "job-9" }, () => callModel("writer", "x", watched).then(() => {}));
  endpoint.script({ status: 401 });
  await assert.rejects(callModel("writer", "x", watched));
  assert.deepEqual(seen.map((c) => [c.role, c.provider, c.model, c.run, c.job, c.ok, c.reason, c.attempts]), [
    ["writer", "lisa", "main-model", null, null, true, null, 2],
    ["writer", "lisa", "main-model", "run-3", "job-9", true, null, 1],
    ["writer", "lisa", "main-model", null, null, false, "not_signed_in", 1],
  ]);
  assert.ok(seen.every((c) => c.ms >= 0));
  // A sink that fails does not fail the call.
  assert.equal(await callModel("writer", "x", { ...deps, usage: () => { throw new Error("disk full"); } }), "OK");
});

test("the test button shows the answer, or why there is none", async () => {
  const good = rig({}, { claude: fake("button-ok", 'echo "I am a fake."') });
  const ok = await testTailoringModel(good.cfg, { role: "writer" });
  assert.deepEqual([ok.ok, ok.answer, ok.error], [true, "I am a fake.", null]);

  const bad = rig({ "models.judge": "claude" }, { claude: fake("button-out", 'echo "Not logged in"; exit 1') });
  const no = await testTailoringModel(bad.cfg, { role: "judge" });
  assert.deepEqual([no.ok, no.reason], [false, "not_signed_in"]);
  assert.match(no.error ?? "", /not signed in/);

  await assert.rejects(testTailoringModel(bad.cfg, { role: "reader" }), /writer, judge or mail/);
});
