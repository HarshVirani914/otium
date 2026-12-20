// One profile: core_profile is the only store of the user's facts. Covers the one-time move of
// what only core_facts held (idempotent, backed up, never over a value the user set, conflicts
// reported), what the readers take from core_profile, and that no code reads the old store.
// The earlier text is seeded through SQL (the story card table) because no command can create a row of it any more.

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { openCoreDatabase } from "../src/core/db.ts";
import { guardFromProfile } from "../src/collect/guard.ts";
import { applicationDetailsOf, logisticsOf, skillsOf } from "../src/profile/facts.ts";
import { profileShape } from "../src/profile/profile.ts";
import { keptProfile } from "../src/profile/store.ts";

const EXAMPLE = new URL("./fixtures/old-profile.yml", import.meta.url).pathname;
const SRC = new URL("../src", import.meta.url).pathname;
const AT = "2026-12-20T09:00:00.000Z";

function dataDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "otium-one-profile-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A database whose core_facts holds the example profile, as an earlier version of Otium left it. */
function withOldFacts(dir: string, yaml = readFileSync(EXAMPLE, "utf8")): void {
  const db = openCoreDatabase(dir);
  db.prepare("INSERT INTO core_story_cards (path, version, content, who, note, at) VALUES (?, 1, ?, 'user', 'imported', ?)").run("profile/personal_profile.yml", yaml, AT);
  db.close();
}

const events = (dir: string): { kind: string; change: string }[] => {
  const db = openCoreDatabase(dir);
  try {
    return db.prepare("SELECT kind, change FROM core_events WHERE kind = 'profile_migrated'").all() as { kind: string; change: string }[];
  } finally {
    db.close();
  }
};

test("opening a database that only core_facts filled moves the example profile into core_profile", (t) => {
  const dir = dataDir(t);
  withOldFacts(dir);
  const db = openCoreDatabase(dir);
  const kept = keptProfile(db);
  db.close();
  assert.ok(kept, "a profile is kept");
  const p = kept.profile;
  assert.deepEqual([p.about.name, p.about.email], ["Alex Muster", "alex@example.com"]);
  assert.deepEqual([p.forms.street, p.forms.postalCode, p.forms.city, p.forms.country], ["Musterstraße 1", "90402", "Nürnberg", "Germany"]);
  assert.deepEqual(p.availability.places, ["Nuremberg area"]);
  assert.deepEqual(p.availability.occasionalPlaces, ["Munich area"]);
  assert.deepEqual([p.availability.remote, p.availability.noticeDays, p.availability.monthEndCutoffDay], ["any", 14, 21]);
  assert.deepEqual([p.availability.hoursSemester, p.availability.hoursBreaks, p.availability.studentUntil], [20, 40, "2027-09"]);
  assert.ok(p.skills.includes("React") && p.skills.includes("Python"), "every skill group is kept");
});

test("the move backs otium.db up first and a second open changes nothing", (t) => {
  const dir = dataDir(t);
  withOldFacts(dir);
  openCoreDatabase(dir).close();
  const backups = readdirSync(dir).filter((f) => f.startsWith("otium.db.before-one-profile-"));
  assert.equal(backups.length, 1, "one backup, made before the move");
  const first = events(dir);
  assert.equal(first.length, 1);

  const db = openCoreDatabase(dir);
  const versions = (db.prepare("SELECT COUNT(*) AS n FROM core_profile").get() as { n: number }).n;
  db.close();
  assert.equal(versions, 1, "no second version");
  assert.equal(events(dir).length, 1, "no second report");
  assert.equal(readdirSync(dir).filter((f) => f.startsWith("otium.db.before-one-profile-")).length, 1, "no second backup");
});

test("a database with nothing in core_facts is neither backed up nor changed", (t) => {
  const dir = dataDir(t);
  openCoreDatabase(dir).close();
  openCoreDatabase(dir).close();
  assert.equal(existsSync(join(dir, "otium.db")), true);
  assert.deepEqual(readdirSync(dir).filter((f) => f.includes(".before-")), []);
  assert.deepEqual(events(dir), []);
});

test("a value the user already set in core_profile is never overwritten, and each difference is reported", (t) => {
  const dir = dataDir(t);
  // The user had edited their profile on the Profile page before the move ran: seeded through SQL, as the earlier text is.
  const first = openCoreDatabase(dir);
  first.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (1, ?, 'user', ?)").run(JSON.stringify(profileShape.parse({ about: { name: "Sam Example" }, skills: ["Rust"] })), AT);
  first.prepare("INSERT INTO core_story_cards (path, version, content, who, note, at) VALUES (?, 1, ?, 'user', 'imported', ?)").run("profile/personal_profile.yml", readFileSync(EXAMPLE, "utf8"), AT);
  first.close();

  const db = openCoreDatabase(dir);
  const p = keptProfile(db)!.profile;
  db.close();
  assert.equal(p.about.name, "Sam Example", "the user's name stays");
  assert.deepEqual(p.skills, ["Rust"], "the user's skills stay");
  assert.equal(p.about.email, "alex@example.com", "an empty field is filled from the old store");
  const report = JSON.parse(JSON.parse(events(dir)[0]!.change).to) as { conflicts: { field: string }[] };
  assert.ok(report.conflicts.some((c) => c.field === "about.name"), "the name difference is listed");
  assert.ok(report.conflicts.some((c) => c.field === "skills"), "the skills difference is listed");
});

test("the readers take their values from the profile alone", (t) => {
  const dir = dataDir(t);
  withOldFacts(dir);
  const db = openCoreDatabase(dir);
  const p = keptProfile(db)!.profile;
  db.close();

  const l = logisticsOf(p);
  assert.deepEqual(l.onsiteWithoutRelocation, ["Nuremberg area"]);
  assert.deepEqual([l.remotePreference, l.noticeDays, l.monthEndCutoffDay, l.relocationWilling], ["any", 14, 21, true]);
  assert.equal(l.studentUntil?.toISOString().slice(0, 10), "2027-09-30");
  assert.ok(skillsOf(p).includes("react") && skillsOf(p).includes("fastapi"));

  const d = applicationDetailsOf(p) as Record<string, any>;
  assert.deepEqual([d["address"].street, d["nationality"], d["contact"].first_name, d["contact"].last_name], ["Musterstraße 1", "German", "Alex", "Muster"]);
  assert.equal(d["job"].job_title, "Working Student Software Development");
  assert.equal(d["logistics"].weekly_hours_semester, 20);
  assert.equal(d["notice"].days, 14);
  assert.equal(guardFromProfile(p, "k".repeat(32)).hmacSha256.length >= 2, true, "the guard names the email and the name");
});

test("a profile without logistics or skills is refused with the field named", () => {
  const empty = profileShape.parse({});
  assert.throws(() => logisticsOf(empty), /availability/i);
  assert.throws(() => skillsOf(empty), /skills/i);
});

test("no code reads core_facts, the .approved folder or the YAML profile outside the one move", () => {
  const offenders: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".ts")) {
        const text = readFileSync(path, "utf8");
        // The CV builder (src/cv, handed a file by cv-handoff.ts) goes when the base CVs replace it; the move reads the old text once.
        const allowed = /src\/(profile\/migrate|profile\/cv-handoff|core\/db)\.ts$/.test(path) || path.includes("/src/cv/");
        if (!allowed && /core_facts|\.approved["`/]|personal_profile\.yml|loadLogistics|loadSkills|loadApplicationDetails/.test(text)) offenders.push(path.replace(`${SRC}/`, "src/"));
      }
    }
  };
  walk(SRC);
  assert.deepEqual(offenders, []);
});

test("the CV builder is handed the story of each job and a profile file that is never missing while another command rebuilds it", async () => {
  const { cvProfile, cvDirFor } = await import("../src/profile/cv-handoff.ts");
  const p = profileShape.parse(JSON.parse(readFileSync(new URL("../examples/user-data/profile/profile.json", import.meta.url), "utf8")));
  const jobs = (cvProfile(p)["experience"] as { id: string; story?: string }[]);
  assert.equal(jobs.find((j) => j.id === "northwind_dev")?.story, "northwind", "a job keeps the story it was told from");

  // Another command may be reading the folder while this one rebuilds it: files are replaced in
  // place, never removed first, so a folder entry made by a reader survives a rebuild.
  const dir = mkdtempSync(join(tmpdir(), "otium-handoff-"));
  const db = openCoreDatabase(dir);
  db.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (1, ?, 'user', ?)").run(JSON.stringify(p), AT);
  db.prepare("INSERT INTO core_story_cards (path, version, content, who, note, at) VALUES ('stories/northwind.yml', 1, 'id: northwind\\n', 'user', 'x', ?)").run(AT);
  db.close();
  const view = cvDirFor(dir);
  assert.ok(existsSync(join(view, "profile", "personal_profile.yml")) && existsSync(join(view, "stories", "northwind.yml")));
  writeFileSync(join(view, "profile", "held-open"), "x");
  writeFileSync(join(view, "stories", "held-open"), "x");
  cvDirFor(dir);
  assert.ok(existsSync(join(view, "profile", "held-open")) && existsSync(join(view, "stories", "held-open")), "the folders are not recreated");
  assert.ok(existsSync(join(view, "profile", "personal_profile.yml")) && existsSync(join(view, "stories", "northwind.yml")));
  rmSync(dir, { recursive: true, force: true });
});

test("the folder handed to the CV builder is inside the user's data folder, private, and a link planted in the shared temp folder is never followed", async () => {
  const { cvDirFor } = await import("../src/profile/cv-handoff.ts");
  const { createHash } = await import("node:crypto");
  const { lstatSync, symlinkSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "otium-handoff-"));
  const aim = mkdtempSync(join(tmpdir(), "otium-aim-"));
  const old = join(tmpdir(), `otium-cv-${createHash("sha256").update(dir).digest("hex").slice(0, 12)}`);
  symlinkSync(aim, old);
  try {
    const p = profileShape.parse(JSON.parse(readFileSync(new URL("../examples/user-data/profile/profile.json", import.meta.url), "utf8")));
    const db = openCoreDatabase(dir);
    db.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (1, ?, 'user', ?)").run(JSON.stringify(p), AT);
    db.close();
    const view = cvDirFor(dir);
    assert.ok(view.startsWith(`${dir}/`), `the folder is ${view}, not inside ${dir}`);
    assert.equal(lstatSync(view).mode & 0o077, 0, "only the user can open it");
    assert.deepEqual(readdirSync(aim), [], "nothing was written where the planted link points");
  } finally {
    rmSync(old, { force: true });
    rmSync(aim, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});
