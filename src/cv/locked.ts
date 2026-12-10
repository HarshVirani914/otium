// The fields of a written CV that nobody may reword: job titles, employers, dates and degrees.
// Owns what the profile gives for each and how a CV that says otherwise is reported; putting
// them into a CV and rendering them are done elsewhere.

import type { Lang, Profile } from "./types.ts";
import { text } from "./yaml.ts";

type Job = NonNullable<Profile["experience"]>[number];
type Degree = NonNullable<Profile["education"]>[number];

export function lockedExperience(job: Job) {
  return { title: job.title, company: job.company, start_date: job.start_date, end_date: job.end_date ?? null };
}

export function lockedEducation(e: Degree, lang: Lang) {
  const de = lang === "de";
  return {
    degree: (de && e.degree_de) || e.degree,
    institution: (de && e.institution_de) || e.institution,
    start_date: e.start_date ?? null,
    end_date: e.end_date ?? null,
  };
}

const NAMES: Record<string, string> = { title: "title", company: "employer", start_date: "start date", end_date: "end date", degree: "degree", institution: "school" };

function differences(where: string, said: Record<string, unknown>, kept: Record<string, unknown>): string[] {
  return Object.entries(kept).flatMap(([key, value]) =>
    key in said && text(said[key]) !== text(value) ? [`${where}: the ${NAMES[key]} is "${text(said[key])}", but the profile gives "${text(value)}"`] : [],
  );
}

/** Every title, employer, date and degree of a written CV that differs from the profile. */
export function lockedChanges(
  cv: { experience?: ({ ref: string } & Record<string, unknown>)[]; education?: Record<string, unknown>[]; projects?: Record<string, unknown>[] },
  profile: Profile,
  lang: Lang,
): string[] {
  const experience = (cv.experience ?? []).flatMap((row) => {
    const job = profile.experience?.find((x) => x.id === row.ref);
    return job ? differences(`experience ${row.ref}`, row, lockedExperience(job)) : [`experience "${row.ref}" is not in profile.experience`];
  });
  const degrees = profile.education ?? [];
  const education = !cv.education
    ? []
    : cv.education.length !== degrees.length
      ? ["education: the degrees are not those of the profile"]
      : cv.education.flatMap((row, i) => differences(`education #${i + 1}`, row, lockedEducation(degrees[i]!, lang)));
  const periods = (cv.projects ?? []).flatMap((p) => (p["period"] ? [`project "${String(p["story"])}": dates come from the profile — remove the period "${text(p["period"])}"`] : []));
  return [...experience, ...education, ...periods];
}
