// Clearing applications out of the list, as commands: archive, restore and delete for good,
// with what happens to their folders; and the timeline each listed application carries.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { openCore, type Who } from "../src/core/core.ts";

function core(t: TestContext) {
  const data = mkdtempSync(join(tmpdir(), "otium-removal-"));
  mkdirSync(join(data, "applications", "Acme_ML"), { recursive: true });
  writeFileSync(join(data, "applications", "Acme_ML", "cv.pdf"), "x");
  writeFileSync(
    join(data, "applications", "tracker.yml"),
    "- { company: Acme, role: ML Intern, status: Applied, folder: applications/Acme_ML, notes: sent }\n- { company: Beta, role: Data Student, status: Applied }\n- { company: Gamma, role: AI Intern, status: Drafting }\n",
  );
  let now = "2026-12-02T10:00:00.000Z";
  const opened = openCore(data, () => new Date(now), { stateDb: join(data, "none.db") });
  t.after(() => {
    opened.close();
    rmSync(data, { recursive: true, force: true });
  });
  const give = (command: string, input: Record<string, unknown> = {}, who: Who = "dashboard") => opened.give(command, input, who) as Promise<Record<string, any>>;
  const idOf = async (company: string) => (await give("list_ledger"))["jobs"].find((j: any) => j.company === company).id as string;
  const listed = async (archived = false) => (await give("list_applications", { archived }))["applications"].map((a: any) => a.company).sort();
  return { data, give, idOf, listed, at: (time: string) => (now = time) };
}

test("an archived application leaves the list with its folder, and restoring brings both back", async (t) => {
  const { data, give, idOf, listed } = core(t);
  const [acme, beta] = [await idOf("Acme"), await idOf("Beta")];
  assert.deepEqual(await give("archive_applications", { job_ids: [acme, beta] }), { jobs: [acme, beta], errors: [] });
  assert.deepEqual([await listed(), await listed(true)], [[], ["Acme", "Beta"]]);
  assert.ok(existsSync(join(data, "applications", "_archive", "Acme_ML", "cv.pdf")));

  await give("restore_applications", { job_ids: [acme] });
  assert.deepEqual([await listed(), await listed(true)], [["Acme"], ["Beta"]]);
  assert.ok(existsSync(join(data, "applications", "Acme_ML", "cv.pdf")));
  assert.equal((await give("list_applications"))["applications"][0].folder, "applications/Acme_ML");
});

test("only an archived application is deleted for good, and the ledger still knows the role", async (t) => {
  const { data, give, idOf, listed } = core(t);
  const acme = await idOf("Acme");
  await assert.rejects(give("delete_applications", { job_ids: [acme] }), { message: `Job ${acme} is not archived: archive it first.` });
  await give("archive_applications", { job_ids: [acme] });
  await give("delete_applications", { job_ids: [acme] });
  assert.deepEqual([await listed(), await listed(true)], [["Beta"], []]);
  assert.ok(!existsSync(join(data, "applications", "_archive", "Acme_ML")));
  const kept = (await give("list_ledger", { job_id: acme }))["jobs"][0];
  assert.deepEqual([kept.notes, kept.folder], ["", ""]);
  await assert.rejects(give("add_application", { company: "Acme", role: "ML Intern" }));
  await assert.rejects(give("restore_applications", { job_ids: [acme] }), { message: `Job ${acme} was deleted.` });
});

test("a role that is no application is refused before anything moves, and a folder in the way leaves its entry", async (t) => {
  const { data, give, idOf, listed } = core(t);
  const [acme, beta, gamma] = [await idOf("Acme"), await idOf("Beta"), await idOf("Gamma")];
  await assert.rejects(give("archive_applications", { job_ids: [acme, gamma] }), { message: `Job ${gamma} is not an application: the ledger has it as Drafting.` });
  assert.ok(existsSync(join(data, "applications", "Acme_ML")));

  mkdirSync(join(data, "applications", "_archive", "Acme_ML"), { recursive: true });
  const done = await give("archive_applications", { job_ids: [acme, beta] });
  assert.deepEqual([done["jobs"], done["errors"].map((e: any) => e.job_id)], [[beta], [acme]]);
  assert.deepEqual(await listed(), ["Acme"]);
});

test("archiving, restoring and deleting are the user's alone", async (t) => {
  const { give, idOf } = core(t);
  const acme = await idOf("Acme");
  for (const command of ["archive_applications", "restore_applications", "delete_applications"]) {
    await assert.rejects(give(command, { job_ids: [acme] }, "agent:test"));
  }
});

test("each application says when it was sent, answered and last changed", async (t) => {
  const { give, at } = core(t);
  const job = (await give("add_application", { company: "Delta", role: "Research Intern" }))["job"].id;
  at("2026-12-05T10:00:00.000Z");
  await give("update_application", { job_id: job, status: "Replied" });
  at("2026-12-08T10:00:00.000Z");
  await give("update_application", { job_id: job, status: "Interviewing" });
  at("2026-12-09T10:00:00.000Z");
  await give("update_application", { job_id: job, notes: "a note is no status change" });
  const found = (await give("list_applications"))["applications"].find((a: any) => a.id === job);
  assert.deepEqual([found.appliedAt, found.repliedAt, found.statusAt], ["2026-12-02T10:00:00.000Z", "2026-12-05T10:00:00.000Z", "2026-12-08T10:00:00.000Z"]);
  assert.deepEqual(found.history.map((h: any) => h.status), ["Applied", "Replied", "Interviewing"]);
});
