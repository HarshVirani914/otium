// What the CV builder is handed of the profile: a data directory made fresh from otium.db for
// each command, holding the profile and story cards in the files that builder reads and links to
// the rest of the user data directory. Owns that translation; nothing reads it back, so the
// builder's file format is not a second store. It goes when the base CVs replace the builder.

import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { stringify } from "yaml";

import { cardRows } from "../core/cards.ts";
import { handleOf } from "./facts.ts";
import type { Profile } from "./profile.ts";
import { keptProfile } from "./store.ts";

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const some = <T>(v: T | ""): T | undefined => (v === "" ? undefined : v);

/** The profile as the CV builder's profile file lays it out. */
export function cvProfile(p: Profile): Record<string, unknown> {
  const a = p.availability;
  const first = p.about.name.trim().split(/\s+/)[0] ?? "";
  const link = (url: string) => (url ? { handle: handleOf(url), url } : undefined);
  return {
    personal: {
      full_name: p.about.name,
      preferred_name: first,
      email: p.about.email,
      phone: { display: p.about.phone },
      location: { display: p.about.city, display_de: p.about.city, city: p.forms.city || p.about.city },
      links: { linkedin: link(p.about.linkedin), github: link(p.about.github), portfolio: some(p.about.website) },
      photo: p.about.photo ? { path: p.about.photo } : {},
      current_focus: p.about.headline ? p.about.headline.split(/,\s*/) : [],
    },
    education: p.education.map((e, i) => ({
      id: e.id || `education-${i + 1}`,
      degree: e.degree,
      degree_de: some(e.degreeDe),
      institution: e.school,
      institution_de: some(e.schoolDe),
      field_of_study: some(e.field),
      location: some(e.location),
      start_date: some(e.start),
      ...(e.expectedEnd ? { expected_graduation: e.expectedEnd } : { end_date: some(e.end) }),
      grading: { display_en: some(e.grade), display_de: some(e.gradeDe), german_equivalent: some(e.gradeDe) },
    })),
    awards: p.awards.map((x) => ({ title: x.name, organization: some(x.issuer), year: some(x.date), proof_url: some(x.link) })),
    certifications: p.certifications.map((x) => ({ id: x.id || slug(x.name), name: x.name, issuer: some(x.issuer), date: some(x.date), credential_url: some(x.link) })),
    languages: p.languages.map((l) => ({ language: l.name, level: l.level, cefr: l.level, display: l.level })),
    availability: { start_date: a.startDate, weekly_hours: a.hoursPerWeek },
    experience: p.experience.map((e, i) => ({ id: e.id || `experience-${i + 1}`, story: some(e.story), title: e.title, company: e.company, location: some(e.location), start_date: e.start, end_date: some(e.end) ?? null })),
    skills: { skills: p.skills },
    research: p.research.map((r) => ({ topic: r.title, summary: some(r.what) })),
    logistics: {
      current_location: p.forms.city || p.about.city,
      onsite_without_relocation: a.places,
      reachable_for_occasional_office_days: a.occasionalPlaces,
      relocation: { willing: a.willRelocate },
      remote_preference: a.remote,
      ...(a.noticeDays !== null && a.monthEndCutoffDay !== null ? { earliest_start: { notice_days: a.noticeDays, month_end_cutoff_day: a.monthEndCutoffDay } } : {}),
      ...(a.hoursSemester !== null && a.hoursBreaks !== null ? { weekly_hours: { semester: a.hoursSemester, breaks: a.hoursBreaks } } : {}),
      ...(a.studentUntil ? { study_end: { available_as_student_until: a.studentUntil } } : {}),
      mandatory_internship: a.mandatoryInternship,
      ...(a.permitFullDaysPerYear !== null ? { permit_full_days_per_year: a.permitFullDaysPerYear } : {}),
      excluded_role_types: a.excludedRoleTypes,
    },
  };
}

/** The folder under the data directory that holds what the CV builder is handed. */
const VIEW = ".cv-view";

const present = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

/** Writes a file so that a command reading it never sees half of it. */
function put(file: string, text: string): void {
  const next = `${file}.${process.pid}.next`;
  rmSync(next, { force: true });
  writeFileSync(next, text, { mode: 0o600, flag: "wx" });
  renameSync(next, file);
}

/**
 * The directory the CV builder reads, made from the kept profile and story cards of otium.db and
 * linked to everything else in the user data directory. The same directory is made again on every
 * call, so it is never older than the database. Before a profile is kept there is none to hand over.
 */
export function cvDirFor(dataDir: string): string {
  const root = resolve(dataDir);
  // Inside the user's own folder, not a shared temp folder where another account could plant a link.
  const view = join(root, VIEW);
  const db = existsSync(join(root, "otium.db")) ? new DatabaseSync(join(root, "otium.db"), { readOnly: true }) : null;
  let profile: Profile | undefined;
  let cards: { path: string; content: string }[] = [];
  try {
    db?.exec("PRAGMA busy_timeout = 10000;");
    profile = db ? (keptProfile(db)?.profile ?? undefined) : undefined;
    cards = db ? cardRows(db) : [];
  } finally {
    db?.close();
  }
  for (const folder of ["applications", "library"]) mkdirSync(join(root, folder), { recursive: true });
  // Another command may be reading this folder right now: files are replaced in place and only
  // the ones that are no longer kept are removed, so a reader never finds one missing.
  mkdirSync(view, { recursive: true, mode: 0o700 });
  for (const folder of ["profile", "stories"]) mkdirSync(join(view, folder), { recursive: true, mode: 0o700 });
  for (const name of readdirSync(root)) {
    if (name !== VIEW && name !== "profile" && name !== "stories" && !name.startsWith("otium.db") && !present(join(view, name))) symlinkSync(join(root, name), join(view, name));
  }
  if (profile) put(join(view, "profile", "personal_profile.yml"), stringify(cvProfile(profile)));
  else rmSync(join(view, "profile", "personal_profile.yml"), { force: true });
  const kept = new Set(cards.map((c) => c.path));
  for (const name of readdirSync(join(view, "stories"))) if (!kept.has(`stories/${name}`) && name.endsWith(".yml")) rmSync(join(view, "stories", name), { force: true });
  for (const { path, content } of cards) put(join(view, path), content);
  return view;
}
