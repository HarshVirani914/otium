// What a person reads from the terminal: a command's answer laid out as text, JSON for pipes and
// on request, and the nearest name for a mistyped command.

import assert from "node:assert/strict";
import { test } from "node:test";

import { nearest, readable } from "../src/cli/readable.ts";
import { runCoreCli } from "../src/core/cli.ts";
import { tailoringCore } from "./core-tasks-kit.ts";

test("fields read as lines, lists as indented entries, and empty values are said to be none", () => {
  const text = readable({ run: { id: "run-1", dryRun: true, paused: null, leftOut: [] }, jobs: [{ id: "job-1", notes: "", why: "a CAPTCHA" }] });
  assert.equal(text, "run\n  id: run-1\n  dry run: yes\n  paused: none\n  left out: none\njobs\n  - id: job-1\n    why: a CAPTCHA");
});

test("a terminal gets text; --json and a pipe get JSON", async (t) => {
  const { core } = await tailoringCore(t);
  const ask = async (args: string[], tty: boolean) => {
    let out = "";
    assert.equal(await runCoreCli(args, core, (line) => (out += line), () => {}, { tty }), 0);
    return out;
  };
  assert.match(await ask(["get_autopilot"], true), /^on: yes\npractice: no/);
  assert.equal(JSON.parse(await ask(["get_autopilot", "--json"], true)).on, true);
  assert.equal(JSON.parse(await ask(["get_autopilot"], false)).on, true);
});

test("a switch takes a true or false after it, and none means on", async (t) => {
  const { core } = await tailoringCore(t);
  const give = async (...args: string[]) => {
    let out = "";
    let err = "";
    const code = await runCoreCli(["set_autopilot", ...args], core, (line) => (out += line), (line) => (err += line));
    assert.equal(code, 0, err);
    const { on, practice } = JSON.parse(out);
    return [on, practice];
  };
  assert.deepEqual(await give("--on", "false"), [false, false]);
  assert.deepEqual(await give("--on", "true", "--practice", "true"), [true, true]);
  assert.deepEqual(await give("--on", "--practice=false"), [true, false]);
});

test("a mistyped word finds the nearest name, and an unrelated one finds none", () => {
  const names = ["status", "start", "stop", "list_needs_you"];
  assert.equal(nearest("stauts", names), "status");
  assert.equal(nearest("list-needs-you", names), "list_needs_you");
  assert.equal(nearest("banana", names), null);
});
