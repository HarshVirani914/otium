// A posting that comes back in a later run finds the folder an earlier run made for it.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { folderOfPosting } from "../src/core/application-folders.ts";

function folder(data: string, name: string, company: string, role: string, url: string, age = 0): void {
  const dir = join(data, "applications", name);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "job_posting.md");
  writeFileSync(file, `---\ncompany: "${company}"\nrole: "${role}"\nurl: "${url}"\n---\n\ntext\n`);
  const at = new Date(Date.now() - age * 1000);
  utimesSync(file, at, at);
}

test("a returning posting reuses the newest folder of its company and role, not a lookalike", (t) => {
  const data = mkdtempSync(join(tmpdir(), "otium-folders-"));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  folder(data, "Fiege_Werkstudent", "FIEGE Logistik Stiftung & Co. KG", "Werkstudent (m/w/d) AI & Software Innovation", "https://a.example/1", 900);
  folder(data, "Fiege_Werkstudent_2", "FIEGE Logistik Stiftung & Co. KG", "Werkstudent AI & Software Innovation", "https://b.example/2", 100);
  folder(data, "Mercedes_Systems", "Mercedes-Benz Group AG", "Praktikant*in Systems Engineering", "https://m.example/1");
  const posting = { company: "Fiege Logistik Holding Stiftung & Co. KG", role: "Werkstudent (m/w/d) AI & Software Innovation", urls: ["https://c.example/3"] };
  assert.equal(folderOfPosting(data, posting, new Set()), "Fiege_Werkstudent_2");
  assert.equal(folderOfPosting(data, posting, new Set(["Fiege_Werkstudent_2"])), "Fiege_Werkstudent");
  assert.equal(folderOfPosting(data, { company: "Mercedes-Benz Group AG", role: "Praktikant*in Agentische Automatisierung in CAD und CAE", urls: [] }, new Set()), null);
  assert.equal(folderOfPosting(data, { company: "Other GmbH", role: "Werkstudent", urls: ["https://a.example/1"] }, new Set()), null);
});
