// Accounts on company portals in the core: the applying agent makes the account with the
// dedicated address, has the vaulted password typed and reads the verification link, only on
// the site of the job it holds; the run summary names the accounts made; the dashboard lists
// them and shows a password only when the user asks. The browser and the mailbox are fakes.

import assert from "node:assert/strict";
import { join } from "node:path";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { generateX25519Identity } from "age-encryption";

import type { MailQuery } from "../src/accounts/mail.ts";
import { Vault } from "../src/accounts/vault.ts";
import type { PageBrowser } from "../src/applying/page.ts";
import { createReviewServer } from "../src/review/server.ts";
import { Settings } from "../src/settings/store.ts";
import { FAKE_CV, readyToStage, setSetting, tailorNext } from "./core-apply-kit.ts";
import { tailoringCore } from "./core-tasks-kit.ts";
import { NOW } from "./fixture-boards.ts";

/** A browser with one page open and one focused field, which key presses type into. */
function formBrowser() {
  const page = { url: "about:blank", field: "", email: null as string | null };
  const browser: PageBrowser = {
    async callTool(name, args) {
      if (name === "browser_press_key") {
        const key = String(args["key"]);
        if (key === "Backspace") page.field = "";
        else if (key !== "ControlOrMeta+A") page.field += key;
        return { isError: false, text: "", images: [] };
      }
      const info = { url: page.url, tag: "INPUT", type: "password", length: page.field.length, email: page.email };
      return { isError: false, text: `AUTOPILOT_PROBE_${Buffer.from(JSON.stringify(info)).toString("base64")}`, images: [] };
    },
    scrub: async (text) => text,
  };
  return { page, browser };
}

async function portal(t: TestContext, batch = 1) {
  const dir = mkdtempSync(join(tmpdir(), "otium-vault-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const identity = await generateX25519Identity();
  const vaultPath = join(dir, "vault.age");
  const vault = new Vault(vaultPath, identity, () => new Date(NOW));
  const asked: MailQuery[] = [];
  const inbox: { receivedAt: string; text: string }[] = [];
  const form = formBrowser();
  const kit = await tailoringCore(t, {
    batch,
    env: { AUTOPILOT_CV_SCRIPT: FAKE_CV },
    browser: form.browser,
    vault,
    mail: { source: { find: async (q) => (asked.push(q), inbox.map((m) => ({ ...m, id: "m1", from: "no-reply@greenhouse.io", to: q.to, subject: "Verify" }))) }, senders: {} },
  });
  await readyToStage(kit.data);
  setSetting(kit.data, "pipeline.accounts.address", "jordan+jobs@example.com");
  const jobId = await tailorNext(kit.give);
  await kit.settle(jobId, "staged");
  const task = (await kit.give("next_task"))["task"];
  form.page.url = task.applyUrl;
  const on = (command: string, input: Record<string, unknown> = {}) => kit.give(command, { task_id: task.id, ...input });
  return { ...kit, task, on, page: form.page, vault, vaultAccess: { path: vaultPath, key: () => identity }, asked, inbox, dir };
}

test("the agent registers with the dedicated address, and the password is typed but never returned", async (t) => {
  const kit = await portal(t);
  const before = await kit.on("get_account");
  assert.deepEqual([before["email"], before["exists"]], ["jordan+jobs@example.com", false]);
  const filled = await kit.on("fill_password");
  assert.deepEqual([filled["email"], filled["created"]], ["jordan+jobs@example.com", true]);
  assert.equal(kit.page.field, await kit.vault.password(filled["site"]));
  assert.ok(!JSON.stringify(filled).includes(kit.page.field));
  const confirmed = await kit.on("account_outcome", { outcome: "signed-up" });
  assert.deepEqual([confirmed["confirmed"], confirmed["next"]], [true, "Go on with the application."]);
});

test("the vault records the address the form really holds, when it is the account or reserve address", async (t) => {
  const kit = await portal(t);
  setSetting(kit.data, "pipeline.accounts.reserve", "jordan+reserve@example.com");
  kit.page.email = "Jordan+Reserve@example.com";
  const filled = await kit.on("fill_password");
  assert.equal(filled["email"], "jordan+reserve@example.com");
  // An entry made earlier with the account address follows the form's address on the next call.
  const site = new URL(kit.task.applyUrl).host;
  assert.equal((await kit.vault.entry(site))?.email, "jordan+reserve@example.com");
  kit.page.email = "jordan+jobs@example.com";
  await kit.on("fill_password");
  assert.equal((await kit.vault.entry(site))?.email, "jordan+jobs@example.com");
});

test("a form holding any other address is refused without touching the vault or echoing the page", async (t) => {
  const kit = await portal(t);
  kit.page.email = "someone@elsewhere.example";
  await assert.rejects(kit.on("fill_password"), (e: Error) => /type exactly jordan\+jobs@example\.com/.test(e.message) && !e.message.includes("elsewhere"));
  assert.equal(kit.page.field, "");
  assert.equal(await kit.vault.entry(new URL(kit.task.applyUrl).host), undefined);
});

test("verification mail gives only the links to the job's site and the codes", async (t) => {
  const kit = await portal(t);
  await kit.on("fill_password");
  const link = new URL("/verify?t=1", kit.task.applyUrl).href;
  kit.inbox.push({ receivedAt: NOW, text: `Your code: 482913\nOpen ${link} or https://elsewhere.test/x` });
  const found = await kit.on("get_verification", { since: NOW });
  assert.deepEqual(found["mails"], [{ receivedAt: NOW, links: [link], codes: ["482913"] }]);
  assert.equal(kit.asked[0]?.to, "jordan+jobs@example.com");
});

test("verification mail is also read from the portal's own domain, where a company's portal sends its passcode from", async (t) => {
  const kit = await portal(t);
  await kit.on("fill_password");
  kit.inbox.push({ receivedAt: NOW, text: "Your one-time password is 104938" });
  await kit.on("get_verification", { since: NOW });
  const accepts = kit.asked[0]?.from;
  const host = new URL(kit.task.applyUrl).hostname.split(".").slice(-2).join(".");
  assert.equal(accepts?.(`no-reply-jobs@hr.${host}`), true);
  assert.equal(accepts?.("no-reply@elsewhere.example"), false);
});

test("a mail that asks to confirm an application is found without an account, sent to the application address", async (t) => {
  const kit = await portal(t);
  const link = new URL("/confirm?t=9", kit.task.applyUrl).href;
  kit.inbox.push({ receivedAt: NOW, text: `Please confirm your application within 24 hours: ${link}` });
  const found = await kit.on("get_verification", { since: NOW });
  assert.deepEqual(found["mails"].map((m: { links: string[] }) => m.links), [[link]]);
  assert.equal(kit.asked[0]?.to, "jordan+jobs@example.com");
});

test("with no account, the reserve address is read too, since the form may have used the CV's address", async (t) => {
  const kit = await portal(t);
  setSetting(kit.data, "pipeline.accounts.reserve", "jordan+reserve@example.com");
  kit.inbox.push({ receivedAt: NOW, text: "Confirm: https://careers.example.com/confirm?t=1" });
  await kit.on("get_verification", { since: NOW });
  assert.deepEqual(kit.asked.map((q) => q.to), ["jordan+jobs@example.com", "jordan+reserve@example.com"]);
});

test("accounts are refused on any other site, and for a task another agent holds", async (t) => {
  const kit = await portal(t);
  kit.page.url = "https://elsewhere.test/login";
  await assert.rejects(kit.on("fill_password"), { name: "Refusal", message: /not on job .*'s site; accounts are used only there/ });
  assert.equal(kit.page.field, "");
  await assert.rejects(kit.give("get_account", { task_id: kit.task.id }, "agent:b"), { name: "Refusal" });
});

test("a refused reserve address sends the job to the user in the core's words", async (t) => {
  const kit = await portal(t);
  await assert.rejects(kit.on("use_reserve_address"), { name: "Refusal", message: /report the task needs_you/ });
});

// A job's account steps are events on it: the site, the login email and whether the site confirmed it.
test("each account step is an event on the job, with no password in it, a result or a log", async (t) => {
  const logged: string[] = [];
  for (const level of ["log", "error", "warn"] as const) t.mock.method(console, level, (...args: unknown[]) => void logged.push(args.join(" ")));
  const kit = await portal(t);
  const results: unknown[] = [await kit.on("get_account"), await kit.on("fill_password")];
  const password = kit.page.field;
  assert.ok(password.length >= 8);
  results.push(await kit.on("account_outcome", { outcome: "signed-up" }), await kit.on("account_outcome", { outcome: "signed-in" }));
  const record = await kit.give("get_job", { job_id: kit.task.jobId });
  const steps = record["events"].filter((e: any) => e.kind.startsWith("account_"));
  const site = new URL(kit.task.applyUrl).host;
  assert.deepEqual(
    steps.map((e: any) => [e.kind, e.who, e.change, e.reason]),
    [
      // fill_password made the account; the site had not said anything yet.
      ["account_made", steps[0].who, { from: "jordan+jobs@example.com", to: site }, "site confirmed it: no"],
      ["account_made", steps[1].who, { from: "jordan+jobs@example.com", to: site }, "site confirmed it: yes"],
      ["account_signed_in", steps[2].who, { from: "jordan+jobs@example.com", to: site }, "site confirmed it: yes"],
    ],
  );
  const listed = await kit.give("list_job_accounts", { job_id: kit.task.jobId }, "dashboard");
  assert.deepEqual(listed["uses"].map((u: any) => [u.kind, u.site, u.email, u.confirmed, u.job.id]), [
    ["account_made", site, "jordan+jobs@example.com", false, kit.task.jobId],
    ["account_made", site, "jordan+jobs@example.com", true, kit.task.jobId],
    ["account_signed_in", site, "jordan+jobs@example.com", true, kit.task.jobId],
  ]);
  assert.equal(listed["uses"][2].made, listed["uses"][1].at);
  // The agent reads its own job through get_account only; the list is the user's.
  await assert.rejects(kit.give("list_job_accounts", {}), { name: "Refusal" });
  for (const seen of [JSON.stringify(record), JSON.stringify(listed), JSON.stringify(results), JSON.stringify(logged)]) assert.ok(!seen.includes(password));
});

test("a rejected sign-in is an event too, and says the site had not confirmed the account", async (t) => {
  const kit = await portal(t);
  await kit.on("fill_password");
  const answer = await kit.on("account_outcome", { outcome: "rejected" });
  assert.equal(answer["exists"], false);
  const listed = await kit.give("list_job_accounts", { job_id: kit.task.jobId }, "dashboard");
  assert.deepEqual(listed["uses"].map((u: any) => [u.kind, u.confirmed]), [["account_made", false], ["account_rejected", false]]);
  assert.equal("outcome" in answer, false);
});

test("get_account tells the agent which of the user's other jobs used the site, so it signs in", async (t) => {
  const kit = await portal(t, 2);
  const first = kit.task;
  await kit.on("fill_password");
  await kit.on("account_outcome", { outcome: "signed-up" });
  assert.deepEqual((await kit.on("get_account"))["usedBy"], []);
  await kit.give("report_task", { task_id: first.id, outcome: "needs_you", reason: "done here" });
  const jobId = await tailorNext(kit.give);
  await kit.settle(jobId, "staged");
  const second = (await kit.give("next_task"))["task"];
  assert.notEqual(second.jobId, first.jobId);
  kit.page.url = first.applyUrl;
  const sameSite = new URL(second.applyUrl).host === new URL(first.applyUrl).host;
  assert.ok(sameSite, "the fixture's postings share a site");
  const account = await kit.give("get_account", { task_id: second.id });
  // Only ids and facts of the steps reach the agent, never posting text such as a company or a role.
  assert.deepEqual(account["usedBy"], [{ job: first.jobId, step: "made", confirmed: true, at: account["usedBy"][0].at }]);
  assert.equal(account["exists"], true);
});

test("an account made but not yet reported is on the job, so a CAPTCHA stop still shows it", async (t) => {
  const kit = await portal(t);
  await kit.on("fill_password");
  await kit.on("report_task", { outcome: "needs_you", reason: "captcha" });
  const uses = (await kit.give("list_job_accounts", { job_id: kit.task.jobId }, "dashboard"))["uses"];
  assert.deepEqual(uses.map((u: any) => [u.kind, u.email, u.confirmed]), [["account_made", "jordan+jobs@example.com", false]]);
});

test("a second fill for the same account adds no event of its own", async (t) => {
  const kit = await portal(t);
  await kit.on("fill_password");
  await kit.on("fill_password");
  await kit.on("account_outcome", { outcome: "signed-up" });
  const uses = (await kit.give("list_job_accounts", { job_id: kit.task.jobId }, "dashboard"))["uses"];
  assert.deepEqual(uses.map((u: any) => u.kind), ["account_made", "account_made"]);
});

test("usedBy keeps one entry per job, and a job's own steps are left out of its own answer", async (t) => {
  const kit = await portal(t, 2);
  const first = kit.task;
  await kit.on("fill_password");
  await kit.on("account_outcome", { outcome: "signed-up" });
  await kit.give("report_task", { task_id: first.id, outcome: "needs_you", reason: "done here" });
  const jobId = await tailorNext(kit.give);
  await kit.settle(jobId, "staged");
  const second = (await kit.give("next_task"))["task"];
  for (let i = 0; i < 6; i++) await kit.give("account_outcome", { task_id: second.id, outcome: "signed-in" });
  // Six sign-ins of the second job must not push out the job that made the account.
  const own = await kit.give("get_account", { task_id: second.id });
  assert.deepEqual(own["usedBy"].map((u: any) => [u.job, u.step]), [[first.jobId, "made"]]);
});

test("a rejected sign-in names the email the account had, even after the vault forgot it", async (t) => {
  const kit = await portal(t);
  setSetting(kit.data, "pipeline.accounts.reserve", "jordan+reserve@example.com");
  await kit.on("fill_password");
  await kit.on("use_reserve_address");
  await kit.on("fill_password");
  await kit.on("account_outcome", { outcome: "rejected" });
  const uses = (await kit.give("list_job_accounts", { job_id: kit.task.jobId }, "dashboard"))["uses"];
  assert.deepEqual(uses.filter((u: any) => u.kind === "account_rejected").map((u: any) => u.email), ["jordan+reserve@example.com"]);
});

test("the list finds a site whatever the case of its name, and made is the newest account made there", async (t) => {
  const kit = await portal(t);
  await kit.on("fill_password");
  await kit.on("account_outcome", { outcome: "signed-up" });
  const site = new URL(kit.task.applyUrl).host;
  const found = (await kit.give("list_job_accounts", { site: site.toUpperCase() }, "dashboard"))["uses"];
  assert.equal(found.length, 2);
  assert.equal(found[0].made, found[1].at);
});

test("the run summary names the accounts the agent made, with no password in it", async (t) => {
  const kit = await portal(t);
  kit.env["AUTOPILOT_SUMMARY_DIR"] = join(kit.dir, "summaries");
  await kit.on("fill_password");
  const password = kit.page.field;
  await kit.on("account_outcome", { outcome: "signed-up" });
  await kit.on("report_task", { outcome: "needs_you", reason: "captcha" });
  await kit.give("stop_run", { reason: "done" });
  const path = join(kit.dir, "summaries", "core", "run-1.json");
  const halt = kit.orchestrate();
  for (const end = Date.now() + 20_000; Date.now() < end && !existsSync(path); ) await sleep(20);
  await halt();
  const summary = JSON.parse(readFileSync(path, "utf8"));
  const site = new URL(kit.task.applyUrl).host;
  // The sign-up and the site's confirmation are two made events but one account.
  assert.deepEqual(summary.accountsMade.map((a: any) => [a.jobId, a.site, a.email]), [[kit.task.jobId, site, "jordan+jobs@example.com"]]);
  const text = readFileSync(join(kit.dir, "summaries", "core", "run-1.md"), "utf8");
  assert.match(text, new RegExp(`## Portal accounts made \\(1\\)[\\s\\S]*${site.replace(/\./g, "\\.")} as jordan\\+jobs@example\\.com`));
  for (const seen of [JSON.stringify(summary), text]) assert.ok(!seen.includes(password));
});

/** The dashboard's server over the kit's core and vault, listening on `host`; requests go to `reach`. */
async function dashboard(t: TestContext, kit: Awaited<ReturnType<typeof portal>>, host = "127.0.0.1", reach = host) {
  const settings = Settings.open(kit.data);
  const server = createReviewServer({ core: kit.core, staticDir: null, vault: kit.vaultAccess, control: { settings, env: {} }, hosts: [reach] });
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    settings.close();
  });
  const origin = `http://${reach}:${(server.address() as AddressInfo).port}`;
  const read = async (res: Response) => ({ status: res.status, text: await res.text() });
  return {
    get: async (path: string) => read(await fetch(origin + path)),
    post: async (path: string, body: unknown = {}, headers: Record<string, string> = { "content-type": "application/json", origin }) =>
      read(await fetch(origin + path, { method: "POST", headers, body: JSON.stringify(body) })),
  };
}

test("the dashboard lists the accounts with the job each was made for, and never a password", async (t) => {
  const kit = await portal(t);
  await kit.on("fill_password");
  const password = kit.page.field;
  await kit.on("account_outcome", { outcome: "signed-up" });
  const site = new URL(kit.task.applyUrl).host;
  const api = await dashboard(t, kit);
  const listed = await api.get("/api/vault/accounts");
  assert.equal(listed.status, 200, listed.text);
  const { sites, fixed } = JSON.parse(listed.text);
  assert.equal(fixed, null);
  assert.deepEqual(
    sites.map((s: any) => [s.site, s.email, s.created, s.usesFixed, s.jobs.map((j: any) => j.id)]),
    [[site, "jordan+jobs@example.com", NOW, false, [kit.task.jobId]]],
  );
  assert.ok(!listed.text.includes(password));
});

test("a password is revealed only by a POST from the dashboard on this Mac, and leaves no trace", async (t) => {
  const logged: string[] = [];
  for (const level of ["log", "error", "warn", "info"] as const) t.mock.method(console, level, (...args: unknown[]) => void logged.push(args.join(" ")));
  const write = process.stderr.write.bind(process.stderr);
  t.mock.method(process.stderr, "write", (chunk: unknown, ...rest: unknown[]) => (logged.push(String(chunk)), write(chunk as string, ...(rest as []))));
  const kit = await portal(t);
  await kit.on("fill_password");
  const password = kit.page.field;
  const site = new URL(kit.task.applyUrl).host;
  const api = await dashboard(t, kit);
  const answers: string[] = [];
  const asGet = await api.get(`/api/vault/login?site=${site}`);
  assert.equal(asGet.status, 405);
  const notJson = await api.post("/api/vault/login", { site }, { "content-type": "text/plain" });
  assert.equal(notJson.status, 403);
  const otherSite = await api.post("/api/vault/login", { site }, { "content-type": "application/json", origin: "https://elsewhere.example" });
  assert.equal(otherSite.status, 403);
  answers.push(asGet.text, notJson.text, otherSite.text);
  for (const refused of answers) assert.ok(!refused.includes(password));
  const shown = await api.post("/api/vault/login", { site });
  assert.equal(shown.status, 200, shown.text);
  const login = JSON.parse(shown.text);
  assert.deepEqual([login.site, login.email], [site, "jordan+jobs@example.com"]);
  // Compared without printing it: a failed assertion would write the password into the test output.
  assert.ok(login.password === password, "the revealed password is the vault's");
  const unknown = await api.post("/api/vault/login", { site: "nowhere.example" });
  assert.equal(unknown.status, 404);
  const record = await kit.give("get_job", { job_id: kit.task.jobId }, "dashboard");
  const uses = await kit.give("list_job_accounts", {}, "dashboard");
  for (const seen of [JSON.stringify(record), JSON.stringify(uses), unknown.text, logged.join("\n")]) assert.ok(!seen.includes(password));
});

test("a password is refused to a connection from another machine, whatever host name it uses", async (t) => {
  const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
  if (!lan) return t.skip("this machine has no network address besides loopback");
  const kit = await portal(t);
  await kit.on("fill_password");
  const password = kit.page.field;
  const api = await dashboard(t, kit, "0.0.0.0", lan);
  // The list carries no password and is allowed; the reveal is not.
  assert.equal((await api.get("/api/vault/accounts")).status, 200);
  const shown = await api.post("/api/vault/login", { site: new URL(kit.task.applyUrl).host });
  assert.equal(shown.status, 403);
  assert.ok(!shown.text.includes(password));
});

test("the fixed password is set in the dashboard, never sent back, used by new sites and shown only when asked", async (t) => {
  const kit = await portal(t);
  const api = await dashboard(t, kit);
  const fixedPassword = "Fixed-Test-Pass-42";
  const saved = await api.post("/api/vault/fixed", { password: fixedPassword });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(JSON.parse(saved.text).email, "jordan+jobs@example.com");
  assert.equal((await api.post("/api/vault/fixed", { password: "short" })).status, 400);
  await kit.on("fill_password");
  const listed = await api.get("/api/vault/accounts");
  const view = JSON.parse(listed.text);
  assert.deepEqual([view.fixed.email, view.sites[0].usesFixed], ["jordan+jobs@example.com", true]);
  assert.equal((await api.get("/api/vault/fixed/login")).status, 405);
  const shown = await api.post("/api/vault/fixed/login");
  const login = JSON.parse(shown.text);
  assert.equal(login.email, "jordan+jobs@example.com");
  assert.ok(login.password === fixedPassword, "the revealed password is the fixed one");
  for (const seen of [saved.text, listed.text]) assert.ok(!seen.includes(fixedPassword));
});

test("no agent tool can read a password: none takes or returns one", async (t) => {
  const kit = await portal(t);
  // The agent tools are exactly the agent's commands (src/core/mcp.ts publishes core.commands for the agent).
  const tools = kit.core.commands("agent:a");
  assert.ok(tools.some((c) => c.name === "fill_password"), "the account tools are in the list");
  const keys = (schema: unknown): string[] =>
    typeof schema !== "object" || schema === null ? [] : Object.entries(schema).flatMap(([k, v]) => [k, ...keys(v)]);
  for (const tool of tools) {
    assert.doesNotMatch(tool.name, /vault|reveal|login|secret/i, tool.name);
    const output = keys(tool.output);
    assert.ok(!output.some((k) => /password|secret|otp|token/i.test(k)), `${tool.name} returns no password`);
  }
  // The dashboard's list of job accounts is the user's, not the agent's.
  assert.ok(!tools.some((c) => c.name === "list_job_accounts"));
});
