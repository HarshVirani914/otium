// Harnesses as extensions: a harness defined in a test is chosen for a role and answers with no
// edit to the model-call code; Claude Code, Codex and OpenCode are such definitions; a custom
// harness is set from the terminal only and never goes through a shell. Written before the code.

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { HARNESSES, type HarnessDefinition } from "../src/harnesses/index.ts";
import { macSystem } from "../src/cli/system.ts";
import { callModel, describeChoice, ModelCallError, modelChoice } from "../src/core/model-call.ts";
import { openCore } from "../src/core/core.ts";
import { previewSettings } from "../src/review/settings-api.ts";
import { makeReady, MODEL_ENV } from "./core-kit.ts";
import { seeded } from "./settings-kit.ts";
import { Settings } from "../src/settings/store.ts";

const dir = mkdtempSync(join(tmpdir(), "otium-harness-test-"));

/** A harness stand-in: records its arguments, folder and stdin, then does what `body` says. */
function fake(name: string, body: string): string {
  const file = join(dir, name);
  writeFileSync(file, `#!/bin/bash\nprintf '%s\\n' "$@" > "${file}.args"\npwd > "${file}.cwd"\ncat > "${file}.stdin"\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

/** The opt-in that lets a role run on a harness that can use tools. */
const ALLOW = { "models.allow_tool_harnesses": true };

/** Codex's answer is the file named after --output-last-message; this stand-in writes `text` there. */
const codexAnswer = (text: string): string => `while [ $# -gt 0 ]; do [ "$1" = --output-last-message ] && echo "${text}" > "$2"; shift; done`;

const args = (file: string): string[] => readFileSync(`${file}.args`, "utf8").split("\n").slice(0, -1);

function rig(set: Record<string, unknown> = {}, env: Record<string, string> = {}) {
  const settings = seeded({});
  if (Object.keys(set).length > 0) settings.apply({ set }, "cli");
  return { settings, deps: { settings, env: { AUTOPILOT_CLAUDE_COMMAND: join(dir, "absent"), ...env }, system: macSystem(), backoffMs: [] as number[] } };
}

const failsWith = (reason: string, message: RegExp) => (error: unknown) => {
  assert.ok(error instanceof ModelCallError, String(error));
  assert.equal(error.reason, reason, error.message);
  assert.match(error.message, message);
  return true;
};

// The acceptance test of "pluggable": a harness that exists only in this file.
const echo: HarnessDefinition = {
  id: "echo",
  label: "Echo",
  commands: ["echo-harness"],
  prompt: { args: (model) => ["--model", model], input: "stdin", answer: "stdout", tools: "none", signedOut: /logged out/i, refused: /limit/i, signIn: "echo login", failureLine: "first" },
};

test("a harness defined in a test is chosen for a role and answers, with no edit to the model-call code", async () => {
  const command = fake("echo-ok", 'echo "  from echo  "');
  const { settings, deps } = rig({}, { AUTOPILOT_ECHO_COMMAND: command });
  const chosen = { get: (key: string) => (key === "models.writer" ? "echo" : key === "models.writer_model" ? "m1" : settings.get(key)) };
  const answer = await callModel("writer", "Write.", { ...deps, settings: chosen, harnesses: [...HARNESSES, echo] });
  assert.equal(answer, "from echo");
  assert.deepEqual(args(command), ["--model", "m1"]);
  assert.equal(readFileSync(`${command}.stdin`, "utf8"), "Write.");
  assert.deepEqual(modelChoice(chosen, "writer"), { provider: "echo", model: "m1" });
  assert.match(describeChoice({ provider: "echo", model: "m1" }, [...HARNESSES, echo]), /Echo, m1/);
});

test("a role on a harness nobody defined fails with the known ones, and settings refuse the id", async () => {
  const { settings, deps } = rig();
  const odd = { get: (key: string) => (key === "models.writer" ? "ghost" : settings.get(key)) };
  await assert.rejects(callModel("writer", "x", { ...deps, settings: odd }), failsWith("not_set_up", /No harness called ghost.*claude, codex, opencode/));
  assert.throws(() => settings.apply({ set: { "models.writer": "ghost" } }, "cli"), /one of .*claude.*codex.*opencode.*lisa.*local/);
});

test("Claude Code, Codex and OpenCode are definitions with a prompt, and say whether tools run", () => {
  const by = Object.fromEntries(HARNESSES.map((h) => [h.id, h]));
  assert.deepEqual(Object.keys(by).sort(), ["claude", "codex", "opencode"]);
  assert.equal(by["claude"]?.prompt?.tools, "none");
  assert.equal(by["codex"]?.prompt?.tools, "sandboxed");
  assert.equal(by["opencode"]?.prompt?.tools, "open");
});

test("Codex gets the prompt on stdin, a read-only sandbox, no saved session, and answers through its last-message file", async () => {
  const command = fake("codex-ok", 'while [ $# -gt 0 ]; do [ "$1" = --output-last-message ] && echo "the answer" > "$2"; shift; done\necho progress');
  const { deps } = rig({ ...ALLOW, "models.judge": "codex", "models.judge_model": "some-model" }, { AUTOPILOT_CODEX_COMMAND: command });
  assert.equal(await callModel("judge", "Judge this.", deps), "the answer");
  assert.equal(readFileSync(`${command}.stdin`, "utf8"), "Judge this.");
  const given = args(command);
  assert.deepEqual(given.slice(0, 7), ["exec", "--skip-git-repo-check", "--sandbox", "read-only", "--ephemeral", "--ignore-user-config", "--ignore-rules"]);
  assert.equal(given[given.indexOf("--model") + 1], "some-model");
  assert.equal(given.at(-1), "-");
  assert.match(readFileSync(`${command}.cwd`, "utf8"), /otium-model-/);
});

test("OpenCode gets the prompt as its message and is never told to approve anything", async () => {
  const command = fake("opencode-ok", 'echo "opencode says hi"');
  const { deps } = rig({ ...ALLOW, "models.mail": "opencode", "models.mail_model": "anthropic/claude-haiku" }, { AUTOPILOT_OPENCODE_COMMAND: command });
  assert.equal(await callModel("mail", "Which mail?", deps), "opencode says hi");
  const given = args(command);
  assert.equal(given[0], "run");
  assert.equal(given[given.indexOf("--model") + 1], "anthropic/claude-haiku");
  assert.equal(given.at(-1), "Which mail?");
  assert.ok(!given.includes("--auto"), "no automatic approval of permissions");
  assert.match(readFileSync(`${command}.cwd`, "utf8"), /otium-model-/);
});

test("each harness reads signed out, a usage limit and a crash as its own kinds", async () => {
  const cases: [role: "writer" | "judge" | "mail", set: Record<string, unknown>, env: string, body: string, reason: string, message: RegExp][] = ([
    ["judge", { "models.judge": "codex" }, "AUTOPILOT_CODEX_COMMAND", 'echo "Please run codex login" >&2; exit 1', "not_signed_in", /not signed in.*codex login/],
    ["judge", { "models.judge": "codex" }, "AUTOPILOT_CODEX_COMMAND", 'echo "usage limit reached" >&2; exit 1', "refused", /Codex refused the request/],
    ["judge", { "models.judge": "codex" }, "AUTOPILOT_CODEX_COMMAND", 'echo "segfault" >&2; exit 3', "failed", /Codex failed: segfault/],
    ["mail", { "models.mail": "opencode" }, "AUTOPILOT_OPENCODE_COMMAND", 'echo "not logged in" >&2; exit 1', "not_signed_in", /OpenCode is not signed in/],
    ["mail", { "models.mail": "opencode" }, "AUTOPILOT_OPENCODE_COMMAND", 'echo "rate limit" >&2; exit 1', "refused", /OpenCode refused/],
    ["mail", { "models.mail": "opencode" }, "AUTOPILOT_OPENCODE_COMMAND", "exit 0", "empty", /answered with nothing/],
  ] as typeof cases).map(([role, set, ...rest]) => [role, { ...ALLOW, ...set }, ...rest]);
  for (const [i, [role, set, variable, body, reason, message]] of cases.entries()) {
    const { deps } = rig(set, { [variable]: fake(`fail-${i}`, body) });
    await assert.rejects(callModel(role, "x", deps), failsWith(reason, message));
  }
  await assert.rejects(callModel("judge", "x", rig({ ...ALLOW, "models.judge": "codex" }, { AUTOPILOT_CODEX_COMMAND: join(dir, "absent") }).deps), failsWith("not_found", /Codex is not found/));
});

test("the custom harness is chosen only once its command is set, and {model} is filled in", async () => {
  const command = fake("custom-ok", 'echo "from custom"');
  const { settings, deps } = rig();
  assert.throws(() => settings.apply({ set: { ...ALLOW, "models.writer": "custom" } }, "cli"), /custom harness.*command/i);
  settings.apply({ set: { ...ALLOW, "harness.custom.command": command, "harness.custom.args": ["--ask", "--model={model}"], "harness.custom.input": "stdin", "models.writer": "custom", "models.writer_model": "tiny" } }, "cli");
  assert.equal(await callModel("writer", "Hello", deps), "from custom");
  assert.deepEqual(args(command), ["--ask", "--model=tiny"]);
  assert.equal(readFileSync(`${command}.stdin`, "utf8"), "Hello");
  settings.apply({ set: { "harness.custom.input": "arg" } }, "cli");
  await callModel("writer", "Second", deps);
  assert.deepEqual(args(command), ["--ask", "--model=tiny", "Second"]);
});

test("nothing in a prompt or a model name is run by a shell", async () => {
  const command = fake("custom-safe", 'echo "safe"');
  const mark = join(dir, "touched");
  const { settings, deps } = rig();
  settings.apply({ set: { ...ALLOW, "harness.custom.command": command, "harness.custom.args": ["{model}"], "harness.custom.input": "arg", "models.writer": "custom", "models.writer_model": "m" } }, "cli");
  assert.equal(await callModel("writer", `x; touch ${mark}; \`touch ${mark}\` $(touch ${mark})`, deps), "safe");
  assert.equal(existsSync(mark), false);
  assert.throws(() => settings.apply({ set: { "models.writer_model": `m; touch ${mark}` } }, "cli"), /not a model name/);
});

test("the dashboard cannot change the custom harness", () => {
  const { settings } = rig();
  const cfg = { settings, env: {}, system: macSystem() };
  for (const key of ["harness.custom.command", "harness.custom.args", "harness.custom.input"]) {
    assert.throws(() => previewSettings(cfg, { set: { [key]: "x" } }), /terminal only/);
  }
});

/** Saves settings in the data directory a running core reads, as the terminal does. */
function keep(data: string, set: Record<string, unknown>): void {
  const settings = Settings.open(data);
  try {
    settings.apply({ set }, "cli");
  } finally {
    settings.close();
  }
}

test("list_harnesses says which harnesses can answer a prompt, and shows the custom one once it is set", async (t: TestContext) => {
  const data = mkdtempSync(join(tmpdir(), "autopilot-harness-"));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  makeReady(data);
  const core = openCore(data, () => new Date("2026-12-20T08:00:00.000Z"), { env: { ...MODEL_ENV, AUTOPILOT_PIPELINE_TOKEN: "t".repeat(64), AUTOPILOT_CODEX_COMMAND: join(dir, "absent") } });
  t.after(() => core.close());
  const rows = async () => ((await core.give("list_harnesses", {}, "cli"))["harnesses"] as Record<string, any>[]);
  const first = await rows();
  assert.deepEqual(first.map((r) => [r.harness, r.capabilities.includes("prompt")]), [["claude", true], ["codex", true], ["opencode", true], ["hermes", false]]);
  assert.equal(first.find((r) => r.harness === "codex")?.found, false);
  const command = fake("custom-list", "true");
  keep(data, { "harness.custom.command": command });
  assert.deepEqual((await rows()).at(-1)?.harness, "custom");
});

test("the health check of a role names a harness that is not installed and how to fix it", async (t: TestContext) => {
  const data = mkdtempSync(join(tmpdir(), "autopilot-harness-"));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  makeReady(data);
  const core = openCore(data, () => new Date("2026-12-20T08:00:00.000Z"), { env: { ...MODEL_ENV, AUTOPILOT_PIPELINE_TOKEN: "t".repeat(64), AUTOPILOT_CODEX_COMMAND: join(dir, "absent") } });
  t.after(() => core.close());
  keep(data, { ...ALLOW, "models.judge": "codex" });
  const checked = (await core.give("check_health", { reason: "test" }, "cli"))["health"] as Record<string, any>[];
  const judge = checked.find((h) => h.name === "judge model");
  assert.equal(judge?.level, "fail");
  assert.match(judge?.detail ?? judge?.message ?? "", /Codex is not found/);
});

test("the model-call code names no harness: they live in src/harnesses only", () => {
  for (const file of ["src/core/model-call.ts", "src/core/preflight/health.ts"]) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /["'`](claude|codex|opencode)["'`]/i, `${file} writes a harness name`);
  }
});

test("a harness that can use tools is refused for a role until the user allows it, at save and at the call", async () => {
  const command = fake("tools-ok", codexAnswer("fine"));
  const { settings, deps } = rig({}, { AUTOPILOT_CODEX_COMMAND: command });
  for (const id of ["codex", "opencode"]) assert.throws(() => settings.apply({ set: { "models.mail": id } }, "cli"), /can use tools.*allow_tool_harnesses/s);
  settings.apply({ set: { "harness.custom.command": command } }, "cli");
  assert.throws(() => settings.apply({ set: { "models.mail": "custom" } }, "cli"), /allow_tool_harnesses/);
  settings.apply({ set: { "models.mail": "claude" } }, "cli");
  // Allowed, chosen, then the allowance withdrawn: the next call refuses instead of running it.
  settings.apply({ set: { ...ALLOW, "models.mail": "codex" } }, "cli");
  assert.equal(await callModel("mail", "x", deps), "fine");
  settings.apply({ set: { "models.allow_tool_harnesses": false } }, "cli");
  await assert.rejects(callModel("mail", "x", deps), failsWith("not_set_up", /can use tools.*allow_tool_harnesses/s));
  // Claude Code cannot use tools, so it needs no allowance.
  settings.apply({ set: { "models.mail": "claude" } }, "cli");
});

test("the harness's program gets no token, key, password or secret from Otium's environment", async () => {
  const command = fake("env-check", `env > "$0.env"\n${codexAnswer("ok")}`);
  const { deps } = rig({ ...ALLOW, "models.judge": "codex" }, {
    AUTOPILOT_CODEX_COMMAND: command,
    AUTOPILOT_PIPELINE_TOKEN: "t".repeat(40),
    AUTOPILOT_MODEL_KEY: "sk-secret-value",
    SOME_API_KEY: "k-secret-value",
    VAULT_PASSWORD: "p-secret-value",
    KEEP_ME: "plain",
  });
  assert.equal(await callModel("judge", "x", deps), "ok");
  const seen = readFileSync(`${command}.env`, "utf8");
  assert.doesNotMatch(seen, /secret-value|t{40}/);
  assert.match(seen, /^PATH=/m);
  assert.match(seen, /^HOME=/m);
  assert.match(seen, /KEEP_ME=plain/);
});
