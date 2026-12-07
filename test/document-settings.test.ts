// The upload rules a user kept before documents had settings are carried into settings once,
// without losing a file, a name, a role type or the order of the merged PDF. The test opens a
// database, seeds the earlier rules as the earlier version kept them (no command writes them
// any more), and reads the settings.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { openCoreDatabase } from "../src/core/db.ts";
import { carryOldRules } from "../src/core/document-settings.ts";
import { listDocuments, rulesOf, settingsOf } from "../src/core/documents.ts";

const OLD = {
  documents: [
    { id: "cv", from: "application", file: "cv.pdf", name: { en: "Alex_CV.pdf", de: "Alex_Lebenslauf.pdf" } },
    { id: "cover-letter", from: "application", file: "cover-letter.pdf", name: "Alex_Letter.pdf", when: { cover_letter: true } },
    { id: "transcript", file: { en: "transcript_en.pdf", de: "transcript_de.pdf" }, name: { en: "Alex_Transcript.pdf", de: "Alex_Notenspiegel.pdf" } },
    { id: "enrollment", file: "enrollment.pdf", name: "Alex_Enrollment.pdf", when: { role_types: ["werkstudent", "internship"] } },
  ],
  anlagen: { name: { en: "Alex_Attachments.pdf", de: "Alex_Anlagen.pdf" }, order: ["cover-letter", "cv", "transcript", "enrollment"] },
};

function database(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), "otium-settings-"));
  const db = openCoreDatabase(dir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return db;
}

test("earlier upload rules become settings: a file for each language, names, role types and order kept, and an uploaded PDF no rule named still listed", (t) => {
  const db = database(t);
  db.prepare("INSERT INTO core_document_rules (version, config, who, note, at) VALUES (1, ?, 'dashboard', 'imported', ?)").run(JSON.stringify(OLD), new Date().toISOString());
  db.prepare("INSERT INTO core_documents (file, version, sha, bytes, pages, content, who, at) VALUES ('orphan.pdf', 1, 'x', 1, 1, x'00', 'dashboard', ?)").run(new Date().toISOString());
  carryOldRules(db);

  const settings = settingsOf(db);
  assert.deepEqual([settings.cv, settings.letter, settings.merged], [{ name: OLD.documents[0]?.name }, { name: "Alex_Letter.pdf" }, { name: OLD.anlagen.name }]);
  assert.deepEqual(settings.files, [
    { file: "transcript_en.pdf", name: "Alex_Transcript.pdf", language: "en", roleTypes: null },
    { file: "transcript_de.pdf", name: "Alex_Notenspiegel.pdf", language: "de", roleTypes: null },
    { file: "enrollment.pdf", name: "Alex_Enrollment.pdf", language: null, roleTypes: ["werkstudent", "internship"] },
    { file: "orphan.pdf", name: "orphan.pdf", language: null, roleTypes: null },
  ]);
  assert.deepEqual(settings.order, ["letter", "cv", "transcript_en.pdf", "transcript_de.pdf", "enrollment.pdf", "orphan.pdf"]);
  assert.deepEqual(rulesOf(db).order.length, 6);
  assert.deepEqual(listDocuments(db).files.map((f) => f.file), ["orphan.pdf"], "only a file that was uploaded is listed, a named one never uploaded is not");
});

test("carrying over happens once, and never over settings the user already has", (t) => {
  const db = database(t);
  carryOldRules(db);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM core_document_settings").get()?.["n"], 0, "no earlier rules, nothing to carry");
  db.prepare("INSERT INTO core_document_rules (version, config, who, note, at) VALUES (1, ?, 'dashboard', 'imported', ?)").run(JSON.stringify(OLD), new Date().toISOString());
  carryOldRules(db);
  carryOldRules(db);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM core_document_settings").get()?.["n"], 1);
});
