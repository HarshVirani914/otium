// The click on Submit: recorded by the browser proxy when it is sent, never before, so that an
// attempt that ends between clearance and click is applied again, and one that ends after the
// click goes to the user. The browser is a fake; the proxy is the real one where it matters.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { BrowserProxy } from "../src/accounts/browser-proxy.ts";
import { NO_FOCUS_KEEPER } from "../src/accounts/focus.ts";
import { applyingCore, clickSubmit, confirmationOf } from "./core-apply-kit.ts";
import { FakeBrowser } from "./fake-browser.ts";

const click = (target: string) => ({ target, element: "Submit application" });

test("after a clearance only the cleared Submit control may be clicked, once", async (t) => {
  const { give, core, jobId } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  const page = task.applyUrl as string;
  // No clearance: the proxy lets every call through.
  assert.equal(core.submitClick("browser_click", click("e7"), page), null);
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  assert.match(core.submitClick("browser_click", click("e7"), page) ?? "", /only action now is browser_click on the Submit control e1/);
  assert.match(core.submitClick("browser_press_key", { key: "Enter" }, page) ?? "", /cleared to submit/);
  assert.match(core.submitClick("browser_evaluate", { function: "() => document.forms[0].submit()" }, page) ?? "", /cleared to submit/);
  assert.equal(core.submitClick("browser_snapshot", {}, page), null, "looking is never refused");
  // The page changed its refs: a new clearance names the new control.
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e9" });
  assert.match(core.submitClick("browser_click", click("e1"), page) ?? "", /e9/);
  assert.equal(core.submitClick("browser_click", click("e9"), page), null);
  assert.match(core.submitClick("browser_click", click("e9"), page) ?? "", /already clicked/);
  // A ref on the next page is another element, and the confirmation page may be used.
  assert.equal(core.submitClick("browser_click", click("e9"), confirmationOf(page)), null);
  const record = await give("get_job", { job_id: jobId });
  assert.ok(record["application"].submitClickedAt);
  assert.ok(record["events"].some((e: any) => e.kind === "submit_clicked"));
  await assert.rejects(give("ready_to_submit", { task_id: task.id, submit_ref: "e9" }), /already clicked/);
});

test("a lease that runs out after the clearance but before the click sends the job back to be applied again", async (t) => {
  const { give, pass, jobId, core } = await applyingCore(t);
  const first = (await give("next_task"))["task"];
  await give("ready_to_submit", { task_id: first.id, submit_ref: "e1" });
  pass(31);
  const second = (await give("next_task"))["task"];
  assert.deepEqual([second.kind, second.jobId, second.submitClickedAt], ["apply", jobId, null]);
  const record = await give("get_job", { job_id: jobId });
  assert.ok(record["events"].some((e: any) => e.kind === "job_moved" && /nothing was sent/.test(e.reason ?? "")));
  // The old clearance is gone: the new task's clicks are free until it clears again.
  assert.equal(core.submitClick("browser_click", click("e5"), second.applyUrl), null);
  await give("ready_to_submit", { task_id: second.id, submit_ref: "e1" });
  clickSubmit(core);
});

test("a lease that runs out after the click sends the job to the user, never back to be submitted", async (t) => {
  const { give, pass, jobId, core } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  clickSubmit(core);
  pass(31);
  assert.equal((await give("next_task"))["task"], null);
  const record = await give("get_job", { job_id: jobId });
  assert.equal(record["progress"].state, "needs_you");
  assert.match(record["progress"].why, /Submit was clicked/);
});

test("a new run closes a stopped one: its job cleared but not clicked is applied again in the new run", async (t) => {
  const { give, jobId } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  await give("stop_run");
  const started = await give("start_run");
  assert.equal(started["run"].id, "run-2");
  const again = (await give("next_task"))["task"];
  assert.deepEqual([again.kind, again.jobId], ["apply", jobId]);
  assert.notEqual(again.id, task.id);
});

test("closing a stopped run sends a job whose Submit was clicked to the user", async (t) => {
  const { give, jobId, core } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  clickSubmit(core);
  await give("stop_run");
  await give("close_run");
  const record = await give("get_job", { job_id: jobId });
  assert.equal(record["progress"].state, "needs_you");
  assert.match(record["progress"].why, /Submit was clicked/);
});

const fake = new FakeBrowser();
before(() => fake.start());
after(() => fake.close());
afterEach(() => fake.reset());

test("the browser proxy asks before it passes a click on, and a refused click never reaches the browser", async (t) => {
  const asked: [string, Record<string, unknown>, string | null][] = [];
  let refuse: string | null = null;
  const proxy = new BrowserProxy(fake.origin, async () => [], null, () => null, NO_FOCUS_KEEPER, () => [], (name, args, page) => (asked.push([name, args, page]), refuse));
  const url = await proxy.listen(0, "127.0.0.1");
  t.after(() => proxy.close());
  const client = new Client({ name: "agent", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
  t.after(() => client.close());
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as CallToolResult;
  await call("browser_navigate", { url: "https://careers.example.com/apply" });
  fake.tree = '- main [ref=e1]:\n  - button "Submit application" [ref=e2]';
  refuse = "Refused by the autopilot: Submit was already clicked.";
  const refused = await call("browser_click", { target: "e2", element: "Submit application" });
  assert.equal(refused.isError, true);
  assert.deepEqual(fake.clicked, []);
  refuse = null;
  const sent = await call("browser_click", { target: "e2", element: "Submit application" });
  assert.notEqual(sent.isError, true, JSON.stringify(sent.content));
  assert.deepEqual(fake.clicked, ["e2"]);
  const clicks = asked.filter(([name]) => name === "browser_click");
  assert.deepEqual(clicks.map(([, args, page]) => [args["target"], page]), [["e2", "https://careers.example.com/apply"], ["e2", "https://careers.example.com/apply"]]);
});
