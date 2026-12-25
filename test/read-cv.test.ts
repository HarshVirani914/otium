// Reading the user's own CV into profile entries they confirm: contact details are found by code
// and never reach the model, what the file does not say is pointed out, and nothing is saved.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { startCore, type Kit } from "./core-kit.ts";
import { fakePdf } from "./fake-pdf.ts";

const CV = `Robin Beispiel
robin@example.com | +49 151 23456789 | linkedin.com/in/robin-beispiel | github.com/robin-example
Hamburg

EXPERIENCE
Working student, Northwind Logistics, Hamburg, October 2023 to today
Built a tool that reads delivery notes. Dispatchers check 3 fields instead of typing 12.

PROJECTS
Bike price tracker, 2022
Compares prices of used bikes.

EDUCATION
MSc Computer Science, Example University, 2023 to 2026

SKILLS
Python, SQL

LANGUAGES
German C1, English C2
`;

const ANSWER = {
  name: "Robin Beispiel",
  city: "Hamburg",
  experience: [{ title: "Working student", company: "Northwind Logistics", location: "Hamburg", start: "2023-10", end: "", what: "Built a tool that reads delivery notes. Dispatchers check 3 fields instead of typing 12.", skills: ["Python", "Kubernetes"] }],
  projects: [{ title: "Bike price tracker", start: "2022", end: "2022", what: "Compares prices of used bikes for about 30 friends.", skills: [] }],
  education: [{ degree: "MSc Computer Science", school: "Sample College", start: "2023", end: "2026" }],
  skills: ["Python", "SQL", "Kubernetes"],
  languages: [{ name: "German", level: "C1" }],
  certifications: [],
};

/** A service whose writer answers with `answer` and keeps the prompt it was given. */
async function start(t: TestContext, answer: string): Promise<{ kit: Kit; prompt: () => string }> {
  const dir = mkdtempSync(join(tmpdir(), "read-cv-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const command = join(dir, "reader.sh");
  const prompt = join(dir, "prompt.txt");
  writeFileSync(command, `#!/bin/bash\ncat > '${prompt}'\ncat <<'ANSWER'\n${answer}\nANSWER\n`);
  chmodSync(command, 0o755);
  const kit = await startCore(t, { facts: false, documents: false, env: { AUTOPILOT_CLAUDE_COMMAND: command } });
  return { kit, prompt: () => (existsSync(prompt) ? readFileSync(prompt, "utf8") : "") };
}

const read = (kit: Kit, file: string, content: string | Buffer) => kit.http.give("read_cv", { file, content: Buffer.from(content).toString("base64") });

test("a CV becomes entries to confirm, each with what the file does not say", async (t) => {
  const { kit } = await start(t, JSON.stringify(ANSWER));
  const { refused, data } = await read(kit, "cv.txt", CV);
  assert.equal(refused, null);
  assert.deepEqual(data["about"], { name: "Robin Beispiel", city: "Hamburg", email: "robin@example.com", phone: "+49 151 23456789", linkedin: "linkedin.com/in/robin-beispiel", github: "github.com/robin-example" });
  const [job] = data["experience"];
  assert.equal(job.entry.company, "Northwind Logistics");
  assert.deepEqual(job.entry.skills, ["Python"], "a skill the CV does not name is left out");
  assert.deepEqual(job.doubts, []);
  assert.deepEqual(data["projects"][0].doubts, ["The number 30 is not in your CV."]);
  assert.deepEqual(data["education"][0].doubts, ["“Sample College” is not in your CV."]);
  assert.deepEqual(data["skills"], ["Python", "SQL"]);
  assert.deepEqual(data["languages"], [{ name: "German", level: "C1" }]);
  assert.deepEqual(data["left_out"], ["Kubernetes"]);
});

test("nothing is kept until the user confirms it", async (t) => {
  const { kit } = await start(t, JSON.stringify(ANSWER));
  await read(kit, "cv.txt", CV);
  assert.equal((await kit.http.give("get_profile")).data["version"], 0);
});

test("the model is not given the contact details", async (t) => {
  const { kit, prompt } = await start(t, JSON.stringify(ANSWER));
  await read(kit, "cv.txt", CV.replace("Hamburg\n", "Beispielstraße 12, 20095 Hamburg\nGeburtsdatum: 03.04.1999\n"));
  assert.match(prompt(), /Northwind Logistics/);
  for (const own of ["robin@example.com", "23456789", "linkedin.com/in/robin", "github.com/robin", "Beispielstraße", "1999"]) assert.ok(!prompt().includes(own), own);
});

test("the details are kept from the model however they are written, and the work is not", async (t) => {
  const { kit, prompt } = await start(t, JSON.stringify(ANSWER));
  const own = [
    "geb. 03.05.1998", "geb.: 04.05.1998 in Kiel", "Born: 5 May 1998", "born on May 6, 1998", "DOB 07/05/1998", "Date of birth\n08.05.1998", "Geburtstag: 09.05.1998",
    "Musterstraße 12a", "Am Alten Weg 7", "Hohe Bleichen 14, 20354 Hamburg", "221B Baker Street", "15 Old Mill Road",
    "+49.151.23.45.6780", "0151/99887766", "(040) 555 12345", "Mobile: 555-123-4567", "+49 40 1234567   +49 40 7654321",
    "https://www.linkedin.com/in/robin-second", "github.com/robin-other/bikes",
  ];
  const work = ["Research assistant, Max-Born-Institut, 2021 to 2022", "Max Born Institute, Berlin", "Data Engineering 2, grade 1.3", "Trained 12 people on the road", "Northwind Logistics, 01.02.2020 - 03.04.2021", "Internship 01/2019 - 03/2019"];
  await read(kit, "cv.txt", [CV, ...own, ...work].join("\n"));
  const given = prompt();
  for (const detail of ["03.05.1998", "04.05.1998", "5 May 1998", "May 6, 1998", "07/05/1998", "08.05.1998", "09.05.1998", "Musterstraße", "Alten Weg", "Hohe Bleichen", "Baker Street", "Old Mill Road", "6780", "99887766", "12345", "123-4567", "1234567", "7654321", "robin-second", "robin-other"]) {
    assert.ok(!given.includes(detail), `${detail} reached the model`);
  }
  for (const line of work) assert.ok(given.includes(line), `${line} is work and stays`);
  assert.ok(given.includes("Hamburg"));
});

test("a period of years is no phone number", async (t) => {
  const { kit } = await start(t, JSON.stringify(ANSWER));
  const { data } = await read(kit, "cv.txt", CV.replace("+49 151 23456789 | ", "").replace("October 2023 to today", "01.10.2023 - 31.12.2025"));
  assert.equal(data["about"].phone, "");
});

test("a file without text, of another kind or with an answer that is none is refused, and says what to do", async (t) => {
  const { kit } = await start(t, "I could not do that.");
  assert.match((await read(kit, "cv.pdf", fakePdf("scan"))).refused!, /picture|scan/i);
  assert.match((await read(kit, "cv.pdf", "not a pdf at all")).refused!, /could not be read/i);
  assert.match((await read(kit, "photo.png", CV)).refused!, /PDF, Word or text/);
  assert.match((await read(kit, "cv.txt", CV)).refused!, /by hand/);
});

test("a file on this computer is judged by what it is, not by the name given for it", async (t) => {
  const { kit, prompt } = await start(t, JSON.stringify(ANSWER));
  const dir = mkdtempSync(join(tmpdir(), "read-cv-path-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const other = join(dir, "settings.conf");
  writeFileSync(other, CV);
  symlinkSync(other, join(dir, "link.txt"));
  for (const input of [{ path: other, file: "cv.txt" }, { path: join(dir, "link.txt") }]) {
    assert.match((await kit.http.give("read_cv", input)).refused ?? "", /not a PDF, Word or text file/);
  }
  assert.equal(prompt(), "", "nothing reached the model");
  assert.match((await kit.http.give("read_cv", { path: join(dir, "none.txt") })).refused ?? "", /no file at/);
  writeFileSync(join(dir, "cv.txt"), CV);
  assert.equal((await kit.http.give("read_cv", { path: join(dir, "cv.txt") })).refused, null);
});

test("a Word file is read too", { skip: process.platform !== "darwin" }, async (t) => {
  const { kit, prompt } = await start(t, JSON.stringify(ANSWER));
  const docx = execFileSync("textutil", ["-convert", "docx", "-format", "txt", "-inputencoding", "UTF-8", "-stdin", "-stdout"], { input: CV });
  assert.equal((await read(kit, "cv.docx", docx)).refused, null);
  assert.match(prompt(), /Northwind Logistics/);
});
