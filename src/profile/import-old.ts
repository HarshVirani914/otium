// The one-time import of an earlier setup: reads the old profile file's text and the old stories
// into a profile. The only place that still knows the old shapes; it changes no file and saves
// nothing.

import { parse } from "yaml";

import type { Story } from "../core/old-stories.ts";
import { profileShape, type Profile } from "./profile.ts";

type Old = Record<string, any>;

const text = (v: unknown): string => (v === undefined || v === null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

/** The story a job or project points at, written as its id or as its file's path. */
const storyId = (ref: unknown): string => text(ref).replace(/^.*\//, "").replace(/\.yml$/, "");

/** One fact as a sentence; a qualifier it does not already say follows it, so the claim stays as small. */
function sentence({ says, qualifiers }: Story["facts"][number]): string {
  const unsaid = qualifiers.filter((q) => !says.toLowerCase().includes(q.toLowerCase()));
  return `${says.replace(/[.\s]+$/, "")}${unsaid.length ? ` (${unsaid.join(", ")})` : ""}.`;
}

const whatOf = (story: Story | undefined): string => story?.facts.map(sentence).join(" ") ?? "";
const toolsOf = (story: Story | undefined): string[] => [...new Set(story?.facts.flatMap((f) => f.tools) ?? [])];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The months a story's free-text dates name, or its semester; both empty when it names neither. */
function datesOf({ dates }: Story): { start: string; end: string } {
  const found = [...dates.matchAll(/(\d{4}-\d{2})|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{4})/gi)].map(
    (m) => m[1] ?? `${m[3]}-${String(MONTHS.indexOf(m[2]!.toLowerCase()) + 1).padStart(2, "0")}`,
  );
  const [start = /(summer|winter) semester \d{4}(\/\d{2})?/i.exec(dates)?.[0] ?? "", second] = found;
  const ongoing = /\b(present|now|still)\b/i.test(dates);
  return { start, end: ongoing ? "" : (second ?? start) };
}

/** The profile an earlier setup describes. A story is the text of its job or degree, research if it is the thesis, and a project otherwise, so none is lost. */
export function importOld(profileYaml: string, stories: Story[]): Profile {
  const old = (parse(profileYaml) ?? {}) as Old;
  const personal: Old = old["personal"] ?? {};
  const logistics: Old = old["logistics"] ?? {};
  const details: Old = old["application_details"] ?? {};
  const used = new Set<string>();

  const experience = ((old["experience"] ?? []) as Old[]).map((e) => {
    const story = stories.find((s) => s.id === storyId(e["story"] ?? e["id"]));
    if (story) used.add(story.id);
    return { id: text(e["id"]), story: story?.id ?? "", title: text(e["title"]), company: text(e["company"]), location: text(e["location"]), start: text(e["start_date"]), end: text(e["end_date"]), what: whatOf(story), skills: toolsOf(story) };
  });

  const schools = ((old["education"] ?? []) as Old[]).map((e) => {
    // A coursework story that names the school tells what was studied there, not one project.
    const story = stories.find((s) => !used.has(s.id) && (s.id === storyId(e["story"]) || (s.id.includes("coursework") && s.for_whom.includes(text(e["institution"])))));
    if (story) used.add(story.id);
    const grading: Old = e["grading"] ?? {};
    return {
      id: text(e["id"]),
      degree: text(e["degree"]),
      degreeDe: text(e["degree_de"]),
      school: text(e["institution"]),
      schoolDe: text(e["institution_de"]),
      field: text(e["field_of_study"]),
      expectedEnd: text(e["expected_graduation"]),
      gradeDe: text(grading["german_equivalent"]),
      location: text(e["location"]),
      start: text(e["start_date"]),
      end: text(e["end_date"] ?? e["expected_graduation"]),
      grade: text(grading["display_en"]),
      what: whatOf(story),
    };
  });

  const thesis: Old | undefined = old["thesis"];
  const thesisStory = stories.find((s) => s.id === "thesis");
  const thesisEntry =
    thesis || thesisStory
      ? [
          {
            title: thesis ? `Thesis: ${text(thesis["title"])}` : thesisStory!.for_whom,
            ...(thesisStory ? datesOf(thesisStory) : {}),
            what: whatOf(thesisStory) || [thesis?.["scope"], thesis?.["status_detail"]].map(text).filter(Boolean).join(" ").trim(),
          },
        ]
      : [];
  if (thesisStory) used.add(thesisStory.id);
  const papers = ((old["research"] ?? []) as Old[]).map((r) => ({ title: text(r["topic"]), what: text(r["summary"]) }));

  // The old file's own project list names the stories and links them.
  const listed = (old["projects"] ?? []) as Old[];
  const listedAs = (id: string): Old | undefined => listed.find((p) => p["id"] === id || storyId(p["story"]) === id);
  const told = stories
    .filter((s) => !used.has(s.id))
    .map((s) => {
      const meta = listedAs(s.id);
      return { title: text(meta?.["name"]) || s.for_whom, link: text(meta?.["live_demo"] || meta?.["github"]), ...datesOf(s), what: whatOf(s), skills: toolsOf(s) };
    });
  const untold = listed
    .filter((p) => !stories.some((s) => listedAs(s.id) === p))
    .map((p) => ({ title: text(p["name"]), link: text(p["live_demo"] || p["github"]), what: text(p["summary"] ?? p["status"]) }));
  const coursework = ((old["academic_projects"] ?? []) as Old[]).map((p) => ({ title: text(p["topic"]), what: text(p["summary"]) }));
  const awards = ((old["awards"] ?? []) as Old[]).map((a) => ({ id: "", name: text(a["title"]), issuer: text(a["organization"]), date: text(a["year"]), link: text(a["proof_url"] || a["news_url"]) }));

  return profileShape.parse({
    about: {
      name: text(personal["full_name"]),
      email: text(personal["email"]),
      phone: text(personal["phone"]?.display),
      city: text(personal["location"]?.display),
      headline: ((personal["current_focus"] ?? []) as string[]).join(", "),
      linkedin: text(personal["links"]?.linkedin?.url),
      github: text(personal["links"]?.github?.url),
      website: text(personal["links"]?.portfolio),
      photo: text(personal["photo"]?.path),
    },
    experience,
    projects: [...told, ...untold, ...coursework],
    research: [...thesisEntry, ...papers],
    education: schools,
    skills: [...new Set(Object.values((old["skills"] ?? {}) as Record<string, unknown[]>).flat().map(text))],
    languages: ((old["languages"] ?? []) as Old[]).map((l) => ({ name: text(l["language"]), level: text(l["display"] ?? l["level"] ?? l["cefr"]) })),
    certifications: ((old["certifications"] ?? []) as Old[]).map((c) => ({ id: text(c["id"]), name: text(c["name"]), issuer: text(c["issuer"]), date: text(c["date"]), link: text(c["credential_url"]) })),
    awards,
    availability: {
      startDate: text(old["availability"]?.start_date),
      hoursPerWeek: text(old["availability"]?.weekly_hours),
      // An earlier profile named a study end only for a student.
      enrolled: text(logistics["study_end"]?.available_as_student_until) !== "",
      studentUntil: text(logistics["study_end"]?.available_as_student_until),
      places: ((logistics["onsite_without_relocation"] ?? []) as unknown[]).map(text),
      willRelocate: logistics["relocation"]?.willing === true,
      occasionalPlaces: ((logistics["reachable_for_occasional_office_days"] ?? []) as unknown[]).map(text),
      remote: text(logistics["remote_preference"]) || "any",
      noticeDays: logistics["earliest_start"]?.notice_days ?? null,
      monthEndCutoffDay: logistics["earliest_start"]?.month_end_cutoff_day ?? null,
      hoursSemester: logistics["weekly_hours"]?.semester ?? null,
      hoursBreaks: logistics["weekly_hours"]?.breaks ?? null,
      excludedRoleTypes: Object.fromEntries(Object.entries((logistics["excluded_role_types"] ?? {}) as Old).map(([k, v]) => [k, text(v)])),
      permitFullDaysPerYear: logistics["permit_full_days_per_year"] ?? null,
      mandatoryInternship: logistics["mandatory_internship"] === true,
      workPermit: [personal["visa_and_work"]?.permit_text_en, logistics["work_limits_from_permit"], logistics["work_permit"]].map(text).find(Boolean) ?? "",
    },
    forms: {
      street: text(details["address"]?.street),
      postalCode: text(details["address"]?.postal_code),
      city: text(details["address"]?.city),
      country: text(details["address"]?.country),
      nationality: text(details["nationality"]),
      salutation: text(details["salutation"]?.en),
      salutationDe: text(details["salutation"]?.de),
      salaryByRole: Object.fromEntries(Object.entries((details["salary_expectation"] ?? {}) as Old).filter(([, v]) => v).map(([k, v]) => [k, text(v)])),
      dateOfBirth: text(details["date_of_birth"]),
      salary: Object.entries((details["salary_expectation"] ?? {}) as Old)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k.replace(/_/g, " ")}: ${text(v)}`)
        .join(", "),
    },
  });
}
