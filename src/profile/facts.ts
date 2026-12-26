// What the rest of Otium reads from the profile: the logistics the filters need, the skills the
// scoring matches and the details a form asks for. Owns the mapping from the profile's shape to
// those readers' shapes; it reads no file and no table, so every reader sees the one profile.

import { earliestStart, LogisticsError, REMOTE_PREFERENCES, startOfDay, type Logistics } from "./logistics.ts";
import { ProfileSkillsError, skillForms } from "./skills.ts";
import type { Profile } from "./profile.ts";

const filled = (v: string): v is string => v.trim() !== "";

/** The profile's logistics as the hard filters read them; throws LogisticsError naming the field that is not answered. */
export function logisticsOf(p: Profile): Logistics {
  const a = p.availability;
  // Enrolment is a fact only a student has: without it, nothing asks for a study end.
  const month = a.enrolled ? /(\d{4})-(\d{2})/.exec(a.studentUntil) : null;
  if (a.enrolled && !month) throw new LogisticsError("availability.studentUntil has no YYYY-MM date, and the profile says the user is enrolled.");
  if (a.noticeDays === null) throw new LogisticsError("availability.noticeDays is not answered.");
  if (a.monthEndCutoffDay === null) throw new LogisticsError("availability.monthEndCutoffDay is not answered.");
  if (!(REMOTE_PREFERENCES as readonly string[]).includes(a.remote)) throw new LogisticsError(`availability.remote must be one of ${REMOTE_PREFERENCES.join(", ")}.`);
  return {
    onsiteWithoutRelocation: a.places,
    reachableForOccasionalOfficeDays: a.occasionalPlaces,
    relocationWilling: a.willRelocate,
    remotePreference: a.remote,
    noticeDays: a.noticeDays,
    monthEndCutoffDay: a.monthEndCutoffDay,
    // Day 0 of the following month is the last day of the named month.
    studentUntil: month ? new Date(Date.UTC(Number(month[1]), Number(month[2]), 0)) : null,
  };
}

/**
 * The logistics with nothing assumed where the profile does not answer, so that an open question rules no job out:
 * the job list is of use before the profile is filled in. Applying needs the answers and reads logisticsOf.
 */
export function answeredLogisticsOf(p: Profile): Logistics {
  const a = p.availability;
  return logisticsOf({
    ...p,
    availability: {
      ...a,
      enrolled: a.enrolled && /\d{4}-\d{2}/.test(a.studentUntil),
      noticeDays: a.noticeDays ?? 0,
      // No month has this day, so the start is never moved to the next one.
      monthEndCutoffDay: a.monthEndCutoffDay ?? 32,
      willRelocate: a.willRelocate || (a.places.length === 0 && a.occasionalPlaces.length === 0),
    },
  });
}

/** The user's skills, every form of every entry; throws ProfileSkillsError when the profile names none. */
export function skillsOf(p: Profile): string[] {
  if (p.skills.length === 0) throw new ProfileSkillsError("Profile field skills is not answered.");
  return [...new Set(p.skills.flatMap(skillForms))];
}

const both = (en: string, de: string): { en: string; de: string } => ({ en, de: de || en });

/** The degree in progress: the first with an expected end, else the first without an end. */
const currentDegree = (p: Profile) => p.education.find((e) => filled(e.expectedEnd)) ?? p.education.find((e) => !filled(e.end));

/** The completed degree that ended last. */
function previousDegree(p: Profile) {
  const current = currentDegree(p);
  return p.education
    .filter((e) => e !== current && filled(e.end))
    .sort((a, b) => b.end.localeCompare(a.end))[0];
}

/** The start a form gets, as YYYY-MM-DD; empty when no letter gave one and the profile has no notice period. */
function startOn(p: Profile, today: Date, letterStart: string | null): string {
  const { noticeDays, monthEndCutoffDay } = p.availability;
  if (letterStart && letterStart >= startOfDay(today).toISOString().slice(0, 10)) return letterStart;
  if (noticeDays === null || monthEndCutoffDay === null) return "";
  return earliestStart({ noticeDays, monthEndCutoffDay }, today).toISOString().slice(0, 10);
}

/**
 * The details a form asks for, in the shape get_personal_field reads; a value the profile leaves empty stays empty.
 * `today` is the day the form is filled in, and `letterStart` the start its letter gave: the form says the same day
 * unless that has passed.
 */
export function applicationDetailsOf(p: Profile, today: Date, letterStart: string | null = null): Record<string, unknown> {
  const [first = "", ...rest] = p.about.name.trim().split(/\s+/);
  const now = currentDegree(p);
  const before = previousDegree(p);
  const job = p.experience[0];
  const a = p.availability;
  const f = p.forms;
  return {
    address: { street: f.street, postal_code: f.postalCode, city: f.city, country: f.country },
    nationality: f.nationality,
    salutation: both(f.salutation, f.salutationDe),
    salary_expectation: { werkstudent: f.salaryByRole["werkstudent"] ?? "", internship: f.salaryByRole["internship"] ?? "", full_time: f.salaryByRole["full_time"] ?? "" },
    date_of_birth: f.dateOfBirth,
    contact: { first_name: first, last_name: rest.join(" "), email: p.about.email, phone: p.about.phone },
    education: now
      ? {
          school: both(now.school, now.schoolDe),
          degree: both(now.degree, now.degreeDe),
          field_of_study: now.field,
          graduation_date: now.expectedEnd || now.end,
          study_start_date: now.start,
          current_grade: now.grade,
        }
      : {},
    previous: before
      ? { id: before.id || "previous", school: both(before.school, before.schoolDe), degree: both(before.degree, before.degreeDe), start_date: before.start, end_date: before.end, grade: before.grade, grade_de: before.gradeDe, gradeKey: "grade" }
      : {},
    job: job ? { id: job.id || "first", employer: job.company, job_title: job.title, start_date: job.start, end_date: job.end } : {},
    languages: Object.fromEntries(p.languages.filter((l) => filled(l.name)).map((l) => [l.name, l.level])),
    notice: { days: a.noticeDays },
    logistics: { weekly_hours_semester: a.hoursSemester, weekly_hours_breaks: a.hoursBreaks, available_until: a.studentUntil, earliest_start_date: startOn(p, today, letterStart), willing_to_relocate: a.willRelocate ? "yes" : "" },
  };
}

/** The profile with only the searches Autopilot may apply for. */
export const applyingFor = (p: Profile): Profile => ({ ...p, searches: p.searches.filter((s) => s.mode === "show-and-apply") });
