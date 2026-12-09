// The page left open for the user when applying hands a job over: recorded when the job is
// parked, kept from the agent by the browser proxy while the job needs the user, brought to the
// front by show_tab (which works with no agent running), and free again when the job moves on.

import assert from "node:assert/strict";
import { after, afterEach, before, describe, test, type TestContext } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { BrowserProxy } from "../src/accounts/browser-proxy.ts";
import type { HeldTab } from "../src/core/left-tabs.ts";
import { openCoreDatabase } from "../src/core/db.ts";
import { keepRoute } from "../src/core/routes.ts";
import { applyingCore } from "./core-apply-kit.ts";
import { FakeBrowser } from "./fake-browser.ts";

const fake = new FakeBrowser();
before(() => fake.start());
after(() => fake.close());
afterEach(() => fake.reset());

const FORM = "https://boards.example.test/acme/apply";
const OTHER = "https://news.example.test/";

/** The browser proxy in front of the fake Playwright MCP, holding what `held` returns, with an agent connected. */
async function proxied(t: TestContext, held: () => HeldTab[]) {
  const proxy = new BrowserProxy(fake.origin, async () => [], null, () => null, undefined, held);
  const url = await proxy.listen(0, "127.0.0.1");
  t.after(() => proxy.close());
  const client = new Client({ name: "agent", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
  t.after(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
    return { isError: res.isError === true, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") };
  };
  return { proxy, call };
}

describe("the browser proxy keeps a tab left for the user", () => {
  const held = (): HeldTab[] => [{ job: "job-48", url: FORM, title: "Apply to Fiege" }];

  test("it is not closed, by index or as the current tab, and not navigated away, until the job lets it go", async (t) => {
    let now = held();
    const { call } = await proxied(t, () => now);
    fake.tabs[0] = { ...fake.tabs[0]!, url: OTHER, title: "News" };
    fake.openTab(FORM, "Apply to Fiege");

    const byIndex = await call("browser_tabs", { action: "close", index: 1 });
    assert.equal(byIndex.isError, true);
    assert.match(byIndex.text, /left for the user: job-48 needs them/);
    const current = await call("browser_tabs", { action: "close" });
    assert.match(current.text, /left for the user/);
    for (const [tool, args] of [["browser_navigate", { url: OTHER }], ["browser_navigate_back", {}]] as const) {
      const res = await call(tool, args);
      assert.equal(res.isError, true, tool);
      assert.match(res.text, /It is not navigated away/);
    }
    assert.deepEqual(fake.tabs.map((x) => x.url), [OTHER, FORM]);

    // The agent's other tabs are its own, and a new tab is the way on.
    assert.equal((await call("browser_tabs", { action: "close", index: 0 })).isError, false);
    assert.equal((await call("browser_tabs", { action: "new" })).isError, false);
    assert.equal((await call("browser_navigate", { url: OTHER })).isError, false);

    // The job has left needs you: the tab is the agent's again.
    now = [];
    fake.current = 0;
    assert.equal((await call("browser_tabs", { action: "close", index: 0 })).isError, false);
    assert.deepEqual(fake.tabs.map((x) => x.url), [OTHER]);
  });

  test("the page the agent last looked at is the one a parked job records", async (t) => {
    const { proxy, call } = await proxied(t, () => []);
    fake.openTab(FORM, "Apply to Fiege");
    await call("browser_snapshot");
    assert.deepEqual(proxy.currentTab(), { url: FORM, title: "Apply to Fiege" });
  });
});

describe("a job parked from applying", () => {
  test("holds the tab it was parked on until it moves on, and show_tab brings that tab to the front", async (t) => {
    const kit = await applyingCore(t);
    kit.env["AUTOPILOT_BROWSER_UPSTREAM"] = fake.origin;
    const task = (await kit.give("next_task"))["task"];
    kit.browser.show(task.applyUrl);
    fake.tabs[0] = { ...fake.tabs[0]!, url: task.applyUrl, title: "Application" };
    fake.openTab(OTHER);
    assert.deepEqual(kit.core.leftTabs(), []);

    const record = await kit.give("report_task", { task_id: task.id, outcome: "needs_you", reason: "a login the agent cannot do" });
    assert.equal(record["progress"].state, "needs_you");
    assert.deepEqual(kit.core.leftTabs(), [{ job: kit.jobId, url: task.applyUrl, title: "Application" }]);

    // No agent is working, and the user's own surfaces give the command.
    const shown = await kit.give("show_tab", { job_id: kit.jobId }, "cli");
    assert.deepEqual(shown, { job_id: kit.jobId, shown: "tab", url: task.applyUrl });
    assert.equal(fake.current, 0);
    assert.equal(fake.tabs.length, 2);

    await kit.give("hand_back_job", { job_id: kit.jobId }, "cli");
    assert.deepEqual(kit.core.leftTabs(), []);
  });

  test("show_tab opens the posting in a new tab when the tab is gone, and is the user's to give", async (t) => {
    const kit = await applyingCore(t);
    kit.env["AUTOPILOT_BROWSER_UPSTREAM"] = fake.origin;
    const task = (await kit.give("next_task"))["task"];
    kit.browser.show(task.applyUrl);
    await kit.give("report_task", { task_id: task.id, outcome: "needs_you", reason: "a CAPTCHA" });

    assert.equal(fake.tabs.length, 1);
    const shown = await kit.give("show_tab", { job_id: kit.jobId }, "dashboard");
    assert.equal(shown["shown"], "posting");
    assert.equal(fake.tabs.length, 2);
    assert.equal(fake.url, shown["url"]);
    assert.equal(fake.current, 1);

    await assert.rejects(kit.give("show_tab", { job_id: kit.jobId }, "agent:a"), /not yours to give/);
    await assert.rejects(kit.give("show_tab", { job_id: "job-999" }, "cli"), /job-999/);
  });

  test("show_tab never opens an address on this machine in the agent's browser", async (t) => {
    const kit = await applyingCore(t);
    kit.env["AUTOPILOT_BROWSER_UPSTREAM"] = fake.origin;
    const task = (await kit.give("next_task"))["task"];
    await kit.give("report_task", { task_id: task.id, outcome: "needs_you", reason: "a CAPTCHA" });
    // Seeded through the store: no tool lets the user or an agent point a job's route at a made-up address.
    const db = openCoreDatabase(kit.data);
    keepRoute(db, kit.jobId, { system: "other", url: "http://127.0.0.1:6090/", site: null });
    db.close();
    await assert.rejects(kit.give("show_tab", { job_id: kit.jobId }, "cli"), /never opened in the agent's browser/);
    assert.equal(fake.tabs.length, 1);
  });

  test("show_tab says so when no browser is set up", async (t) => {
    const kit = await applyingCore(t);
    kit.env["AUTOPILOT_BROWSER_UPSTREAM"] = "";
    await assert.rejects(kit.give("show_tab", { job_id: kit.jobId }, "cli"), /not set up/);
  });
});
