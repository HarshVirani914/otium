// The click on Submit: recorded by the browser proxy when it is sent, never before, so that an
// attempt that ends between clearance and click is applied again, and one that ends after the
// click goes to the user. Before a clearance, a click on a control that sends the application is refused. The browser is a fake; the proxy is the real one where it matters.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { BrowserProxy, type GatePage } from "../src/accounts/browser-proxy.ts";
import { NO_FOCUS_KEEPER } from "../src/accounts/focus.ts";
import { applyingCore, clickSubmit, confirmationOf } from "./core-apply-kit.ts";
import { FakeBrowser } from "./fake-browser.ts";

const click = (target: string) => ({ target, element: "Submit application" });
/** The page as the proxy read it, with the label of the element the call targets. */
const at = (url: string | null, label: string | null = "Submit application", signIn = false) => ({ url, label, signIn });

test("after a clearance only the cleared Submit control may be clicked, once", async (t) => {
  const { give, core, jobId } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  const page = task.applyUrl as string;
  // No clearance: the proxy lets every ordinary page action through.
  assert.equal(core.submitClick("browser_click", click("e7"), at(page, "Next")), null);
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  assert.match(core.submitClick("browser_click", click("e7"), at(page)) ?? "", /only action now is browser_click on the Submit control e1/);
  assert.match(core.submitClick("browser_press_key", { key: "Enter" }, at(page)) ?? "", /cleared to submit/);
  assert.match(core.submitClick("browser_evaluate", { function: "() => document.forms[0].submit()" }, at(page)) ?? "", /cleared to submit/);
  assert.equal(core.submitClick("browser_snapshot", {}, at(page)), null, "looking is never refused");
  // The page changed its refs: a new clearance names the new control.
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e9" });
  assert.match(core.submitClick("browser_click", click("e1"), at(page)) ?? "", /e9/);
  assert.equal(core.submitClick("browser_click", click("e9"), at(page)), null);
  assert.match(core.submitClick("browser_click", click("e9"), at(page)) ?? "", /already clicked/);
  // A ref on the next page is another element, and the confirmation page may be used.
  assert.equal(core.submitClick("browser_click", click("e9"), at(confirmationOf(page))), null);
  const record = await give("get_job", { job_id: jobId });
  assert.ok(record["application"].submitClickedAt);
  assert.ok(record["events"].some((e: any) => e.kind === "submit_clicked"));
  await assert.rejects(give("ready_to_submit", { task_id: task.id, submit_ref: "e9" }), /already clicked/);
});

test("before a clearance, a click on a control that sends the application is refused, other clicks pass", async (t) => {
  const { give, core, jobId } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  const page = task.applyUrl as string;
  for (const label of ["Submit application", "Submit", "Send application", "Bewerbung absenden", "Absenden", "Jetzt Bewerbung abschicken", "Senden"]) {
    assert.match(core.submitClick("browser_click", click("e4"), at(page, label)) ?? "", /call ready_to_submit with submit_ref e4 first/i, label);
  }
  for (const label of ["Apply", "Jetzt bewerben", "Next", "Weiter", "Send verification code", "Code senden", "Upload CV"]) {
    assert.equal(core.submitClick("browser_click", click("e4"), at(page, label)), null, label);
  }
  // A sign-in or sign-up form's own Submit sends no application.
  assert.equal(core.submitClick("browser_click", click("e4"), at(page, "Submit", true)), null);
  // Enter and scripts are not judged by label: a plain Enter is normal while filling in a form.
  assert.equal(core.submitClick("browser_press_key", { key: "Enter" }, at(page, null)), null);
  const record = await give("get_job", { job_id: jobId });
  assert.equal(record["application"].submitClickedAt, null, "a refused click is not recorded");
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e4" });
  assert.equal(core.submitClick("browser_click", click("e4"), at(page)), null);
});

test("no application is sent by an agent that holds no apply task, nor on another page than the cleared one", async (t) => {
  const { give, core, browser } = await applyingCore(t);
  const page = "https://job-boards.greenhouse.io/mockco/jobs/1001";
  // The agent of a stopped run may still have its form open: what it sends would never be recorded.
  assert.match(core.submitClick("browser_click", click("e1"), at(page)) ?? "", /no application of yours/i);
  assert.equal(core.submitClick("browser_click", click("e1"), at(page, "Next")), null);
  assert.equal(core.submitClick("browser_click", click("e1"), at(page, "Submit", true)), null);
  const task = (await give("next_task"))["task"];
  browser.show(task.applyUrl);
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  // The same ref on another agent's page is another application's button.
  assert.match(core.submitClick("browser_click", click("e1"), at("https://other.example/apply")) ?? "", /not the page that was cleared/);
  assert.equal(core.submitClick("browser_click", click("e1"), at(task.applyUrl)), null);
});

test("a clearance is for the browser session it was given in, before the click and after it", async (t) => {
  const { give, core, browser } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  browser.show(task.applyUrl);
  browser.session = "mine";
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  const from = (session: string | null, url = task.applyUrl as string) => core.submitClick("browser_click", click("e1"), { ...at(url), session });
  assert.match(from("another agent's") ?? "", /not the browser session that was cleared/);
  assert.match(from(null) ?? "", /not the browser session that was cleared/);
  assert.equal(from("mine"), null);
  // Once the application is sent, another agent's form is still another application.
  assert.match(from("another agent's", "https://other.example/apply") ?? "", /not the browser session/);
  assert.equal(from("mine", confirmationOf(task.applyUrl)), null);
});

test("while an application is under way, only the browser session that opened its form can send or clear one", async (t) => {
  const { give, core, browser } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  browser.show(task.applyUrl);
  const by = (session: string, name: string, args: Record<string, unknown>, buttons = ["Submit application"]) => core.submitClick(name, args, { url: "https://other.example/apply", label: null, signIn: false, buttons, session });
  // Nobody has opened the form yet, so a page that can send one is not known to be this task's.
  assert.match(by("another agent's", "browser_press_key", { key: "Enter" }) ?? "", /click/i);
  assert.equal(by("mine", "browser_navigate", { url: task.applyUrl }), null);
  for (const [name, args] of [
    ["browser_press_key", { key: "Enter" }],
    ["browser_press_key", { key: "Control+Enter" }],
    ["browser_press_key", { key: "NumpadEnter" }],
    ["browser_press_key", { key: "Space" }],
    ["browser_type", { target: "e3", text: "x", submit: true }],
    ["browser_type", { target: "e3", text: "x\n", slowly: true }],
  ] as const) {
    assert.match(by("another agent's", name, args) ?? "", /another agent/, JSON.stringify(args));
    assert.equal(by("mine", name, args), null, "normal while filling in its own form");
  }
  assert.equal(by("another agent's", "browser_press_key", { key: "Enter" }, ["Search"]), null);
  // The browser was last used by the other agent, so what is on its page is not this form.
  browser.session = "another agent's";
  await assert.rejects(give("ready_to_submit", { task_id: task.id, submit_ref: "e1" }), /another agent used the browser/i);
  browser.session = "mine";
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  assert.equal(core.submitClick("browser_click", click("e1"), { ...at(task.applyUrl), session: "mine" }), null);
  assert.match(by("mine", "browser_press_key", { key: "Enter" }) ?? "", /already clicked/);
});

test("an agent that finds the form open already works it from there", async (t) => {
  const { give, core } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  const page = (session: string) => ({ url: task.applyUrl as string, label: null, signIn: false, buttons: ["Submit application"], session });
  assert.equal(core.submitClick("browser_press_key", { key: "Enter" }, page("mine")), null);
  assert.match(core.submitClick("browser_press_key", { key: "Enter" }, page("another agent's")) ?? "", /another agent/);
});

test("with no application under way, Enter is not pressed on a page that can send one", async (t) => {
  const { core } = await applyingCore(t);
  const form = { ...at("https://other.example/apply", null), buttons: ["Attach", "Submit application"] };
  assert.match(core.submitClick("browser_press_key", { key: "Enter" }, form) ?? "", /no application of yours/i);
  assert.match(core.submitClick("browser_type", { target: "e3", text: "x", submit: true }, form) ?? "", /no application of yours/i);
  assert.equal(core.submitClick("browser_press_key", { key: "Tab" }, form), null);
  assert.equal(core.submitClick("browser_type", { target: "e3", text: "x" }, form), null);
  assert.equal(core.submitClick("browser_press_key", { key: "Enter" }, { ...form, buttons: ["Search"] }), null);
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
  assert.equal(core.submitClick("browser_click", click("e5"), at(second.applyUrl, "Next")), null);
  await give("ready_to_submit", { task_id: second.id, submit_ref: "e1" });
  clickSubmit(core);
});

test("a lease that runs out after the click keeps the job as sent, waiting for its confirmation, never back to be submitted", async (t) => {
  const { give, pass, jobId, core } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  clickSubmit(core);
  pass(31);
  assert.equal((await give("next_task"))["task"], null);
  const record = await give("get_job", { job_id: jobId });
  assert.equal(record["progress"].state, "unconfirmed");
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

test("closing a stopped run keeps a job whose Submit was clicked as sent, waiting for its confirmation", async (t) => {
  const { give, jobId, core } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  clickSubmit(core);
  await give("stop_run");
  await give("close_run");
  const record = await give("get_job", { job_id: jobId });
  assert.equal(record["progress"].state, "unconfirmed");
  assert.match(record["progress"].why, /Submit was clicked/);
});

const fake = new FakeBrowser();
before(() => fake.start());
after(() => fake.close());
afterEach(() => fake.reset());

test("the browser proxy asks before it passes a click on, and a refused click never reaches the browser", async (t) => {
  const asked: [string, Record<string, unknown>, GatePage][] = [];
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
  assert.deepEqual(clicks.map(([, args, page]) => [args["target"], page.url, page.signIn]), [["e2", "https://careers.example.com/apply", false], ["e2", "https://careers.example.com/apply", false]]);
  assert.ok(clicks.every(([, , page]) => page.session !== null && page.session === proxy.currentSession() && page.buttons.includes("Submit application")), "and whose session it is, and what the page can send");
  assert.ok(clicks.every(([, , page]) => /Submit application/.test(page.label ?? "")), "the proxy tells the gate what the clicked control says");
});
