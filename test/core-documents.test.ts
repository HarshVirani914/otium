// The documents the user keeps in the core: uploaded, checked on the way in, kept as versions,
// set for the employer's file names, language and role types, and what a job is staged from.
// An import only seeds an empty database. The test gives commands and reads what they show.

import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { PDFDocument } from "pdf-lib";

import { startCore, type Surface } from "./core-kit.ts";
import { FRONT_MATTER, tailoringCore } from "./core-tasks-kit.ts";

const LIBRARY = new URL("./fixtures/resumes/library", import.meta.url).pathname;

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

const refused = async (surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<string> => (await surface.give(command, input)).refused ?? "";

async function pdf(pages = 1): Promise<Buffer> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (let i = 0; i < pages; i++) doc.addPage();
  return Buffer.from(await doc.save());
}

const fileNames = (list: Record<string, any>): string[] => list["files"].map((f: any) => `${f.file} v${f.version}`);
const b64 = (bytes: Buffer): string => bytes.toString("base64");

test("a user starts with the documents of the seed, named for the employer and in the order of the merged PDF", async (t) => {
  const { mcp } = await startCore(t);
  const list = await done(mcp, "list_documents");
  assert.deepEqual(fileNames(list), ["transcript.pdf v1", "enrollment-certificate.pdf v1"]);
  assert.deepEqual(list["order"], ["letter", "cv", "transcript.pdf", "enrollment-certificate.pdf"]);
  assert.deepEqual(list["merged"], { name: { en: "Alex_Muster_Attachments.pdf", de: "Alex_Muster_Anlagen.pdf" } });
  assert.deepEqual(list["files"].find((f: any) => f.file === "enrollment-certificate.pdf").roleTypes, ["werkstudent", "internship"]);
});

test("only a PDF within the size limit is taken, and a replaced one keeps its earlier version", async (t) => {
  const first = await pdf(1);
  const second = await pdf(2);
  const { http, cli } = await startCore(t);
  const upload = (file: string, content: Buffer) => ({ file, content: b64(content) });
  assert.equal(await refused(http, "upload_document", upload("notes.pdf", Buffer.from("plain text"))), "notes.pdf is not a PDF.");
  assert.equal(await refused(http, "upload_document", upload("notes.txt", second)), "Give the document a plain file name ending in .pdf, not notes.txt.");
  assert.equal(await refused(http, "upload_document", upload("../out.pdf", second)), "Give the document a plain file name ending in .pdf, not ../out.pdf.");
  assert.equal(await refused(http, "upload_document", upload("big.pdf", Buffer.concat([second, Buffer.alloc(10 * 1024 * 1024)]))), "big.pdf is larger than 10 MB.");

  await done(http, "upload_document", upload("language.pdf", first));
  assert.equal(await refused(http, "upload_document", upload("language.pdf", first)), "language.pdf already holds exactly this.");
  assert.deepEqual(await done(http, "upload_document", upload("language.pdf", second)), { file: "language.pdf", version: 2, pages: 2, bytes: second.length });
  assert.equal((await done(http, "get_document", { file: "language.pdf", version: 1 }))["content"], b64(first));
  assert.equal((await done(http, "restore_document", { file: "language.pdf", version: 1 }))["version"], 3);
  const kept = (await done(http, "list_documents"))["files"].find((f: any) => f.file === "language.pdf");
  assert.deepEqual([kept.version, kept.pages, kept.versions.map((v: any) => v.version)], [3, 1, [3, 2, 1]]);
  assert.deepEqual([kept.name, kept.language, kept.roleTypes], ["language.pdf", null, null]);

  const folder = mkdtempSync(join(tmpdir(), "otium-upload-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, "reference.pdf"), second);
  assert.equal((await done(cli, "upload_document", { path: join(folder, "reference.pdf") }))["file"], "reference.pdf");
});

test("what the employer sees, who gets a file and the order of the merged PDF are settings of each file", async (t) => {
  const { http } = await startCore(t);
  const first = await pdf(1);
  await done(http, "upload_document", { file: "language.pdf", content: b64(first) });

  const set = await done(http, "set_document", { file: "language.pdf", name: "Alex_Muster_Language.pdf", language: "de", role_types: ["werkstudent"] });
  const file = set["files"].find((f: any) => f.file === "language.pdf");
  assert.deepEqual([file.name, file.language, file.roleTypes], ["Alex_Muster_Language.pdf", "de", ["werkstudent"]]);
  const again = await done(http, "set_document", { file: "language.pdf", language: "any", role_types: [] });
  assert.deepEqual([again["files"].find((f: any) => f.file === "language.pdf").language, again["files"].find((f: any) => f.file === "language.pdf").roleTypes], [null, null]);

  assert.equal(await refused(http, "set_document", { file: "language.pdf", name: "no/slash.pdf" }), "The settings would not be valid: files.2.name: a plain .pdf file name");
  assert.match(await refused(http, "set_document", { file: "language.pdf", role_types: ["astronaut"] }), /astronaut is not a role type/);
  assert.equal(await refused(http, "set_document", { file: "nobody.pdf", name: "A.pdf" }), "No document of yours is called nobody.pdf.");

  const built = await done(http, "set_built_names", { cv: "Alex_CV.pdf", letter: { en: "Alex_Letter.pdf", de: "Alex_Anschreiben.pdf" } });
  assert.deepEqual([built["cv"], built["letter"]], [{ name: "Alex_CV.pdf" }, { name: { en: "Alex_Letter.pdf", de: "Alex_Anschreiben.pdf" } }]);

  const order = ["cv", "letter", "language.pdf", "transcript.pdf", "enrollment-certificate.pdf"];
  assert.deepEqual((await done(http, "set_document_order", { order }))["order"], order);
  assert.match(await refused(http, "set_document_order", { order: ["cv", "letter"] }), /Name every document once/);
  assert.match(await refused(http, "set_document_order", { order: [...order, "ghost.pdf"] }), /ghost\.pdf, which are not documents/);
});

test("a removed file is no longer sent, its versions stay, and uploading it again lists it again", async (t) => {
  const { http } = await startCore(t);
  const removed = await done(http, "remove_document", { file: "transcript.pdf" });
  assert.deepEqual(fileNames(removed), ["enrollment-certificate.pdf v1"]);
  assert.deepEqual(removed["order"], ["letter", "cv", "enrollment-certificate.pdf"]);
  assert.equal((await done(http, "get_document", { file: "transcript.pdf" }))["version"], 1);
  assert.equal(await refused(http, "remove_document", { file: "transcript.pdf" }), "No document of yours is called transcript.pdf.");

  const bytes = await pdf(1);
  await done(http, "upload_document", { file: "transcript.pdf", content: b64(bytes) });
  assert.deepEqual(fileNames(await done(http, "list_documents")).sort(), ["enrollment-certificate.pdf v1", "transcript.pdf v2"]);
});

test("an import seeds an empty database from a folder and its documents.json, and is refused once documents are kept", async (t) => {
  const bytes = await pdf();
  const { http } = await startCore(t, { documents: false });
  assert.deepEqual((await done(http, "list_documents"))["files"], []);
  const folder = mkdtempSync(join(tmpdir(), "otium-seed-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, "references.pdf"), bytes);
  writeFileSync(join(folder, "broken.pdf"), "not a pdf");
  writeFileSync(
    join(folder, "documents.json"),
    JSON.stringify({ cv: { name: "Mine_CV.pdf" }, letter: { name: "Mine_Letter.pdf" }, merged: { name: "Mine.pdf" }, files: [{ file: "references.pdf", name: "Mine_References.pdf", language: "en", roleTypes: null }], order: ["references.pdf", "cv", "letter"] }),
  );

  assert.match(await refused(http, "import_documents", { folder: "relative" }), /absolute path/);
  const imported = await done(http, "import_documents", { folder });
  assert.deepEqual(imported["added"], ["references.pdf"]);
  assert.deepEqual(imported["skipped"].map((x: any) => x.file), ["broken.pdf"]);
  const list = await done(http, "list_documents");
  assert.deepEqual([list["cv"], list["files"][0].name, list["files"][0].language, list["order"]], [{ name: "Mine_CV.pdf" }, "Mine_References.pdf", "en", ["references.pdf", "cv", "letter"]]);
  assert.equal(await refused(http, "import_documents", { folder }), "Documents are kept already. An import fills an empty database; change them on the Documents page.");
});

test("export writes the kept PDFs and their settings, keeping a copy of any file it replaces, and a seed can read it back", async (t) => {
  const second = await pdf(2);
  const { http } = await startCore(t);
  await done(http, "upload_document", { file: "transcript.pdf", content: b64(second) });
  const folder = mkdtempSync(join(tmpdir(), "otium-export-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "transcript.pdf"), "an older file");
  const out = await done(http, "export_documents", { folder });
  assert.deepEqual(out["written"].sort(), ["documents.json", "enrollment-certificate.pdf", "transcript.pdf"]);
  assert.deepEqual(readFileSync(join(folder, "transcript.pdf")), second);
  assert.equal(readFileSync(out["backups"][0], "utf8"), "an older file");
  assert.equal(JSON.parse(readFileSync(join(folder, "documents.json"), "utf8")).files.length, 2);
  assert.equal(existsSync(join(folder, "documents.yml")), false);
});

test("a job is staged from the database, with the files the settings send", async (t) => {
  const bytes = await pdf(3);
  const kit = await tailoringCore(t, { batch: 1, env: { AUTOPILOT_CV_SCRIPT: new URL("./fixtures/fake-cv.mjs", import.meta.url).pathname } });
  cpSync(LIBRARY, join(kit.data, "library"), { recursive: true });
  await kit.give("upload_document", { file: "transcript.pdf", content: b64(bytes) }, "dashboard");
  const task = (await kit.give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => kit.give(command, { task_id: task.id, ...input });
  await on("record_job_posting", { front_matter: { ...FRONT_MATTER, must_haves: ["Python experience"] } });
  await on("run_cv", { command: "fit" });
  await on("record_fit", { judgements: [], verdict: "apply", reason: "fits" });
  await on("build_application");
  await on("report_task", { outcome: "done" });
  const record = await kit.settle(task.jobId, "needs_you");
  const staged = record["stages"].find((s: any) => s.stage === "staged");
  assert.deepEqual(staged["produced"].warnings, []);
  assert.deepEqual(readFileSync(join(staged["produced"].folder, "Alex_Muster_Transcript.pdf")).length, bytes.length);
});
