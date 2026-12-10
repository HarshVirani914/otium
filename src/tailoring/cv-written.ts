// The written parts of an application's cv.content.yml: which sections of the selected CV the
// writer can write, and putting its summary and bullets in their place, with every title,
// employer, date and degree copied from the profile. Whether they still match it is the truth
// check's; whether the text is backed by the facts is checks.ts's.

import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { CvData } from "../cv/data.ts";
import { lockedEducation, lockedExperience } from "../cv/locked.ts";
import type { Lang } from "../cv/types.ts";
import { dumpYaml, loadYaml } from "../cv/yaml.ts";
import type { Line, Section, WrittenCv } from "./cv-writer.ts";

type Bullets = { bullets?: unknown[] };
type Content = {
  meta: { lang: Lang; angle?: string; written?: boolean };
  summary: unknown;
  experience?: ({ ref: string } & Bullets)[];
  projects?: ({ story: string } & Bullets)[];
  thesis?: Bullets;
  education?: unknown[];
};

const fileOf = (dataDir: string, folder: string): string => join(dataDir, "applications", folder, "cv.content.yml");

/** The CV's parts that take bullets, each with its story and heading. */
function partsOf(data: CvData, content: Content): { story: string; heading: string; part: Bullets }[] {
  const configured = content.meta.angle ? data.config("selection").angles[content.meta.angle]?.experience : undefined;
  const experience = (content.experience ?? []).map((e) => {
    const job = data.profile().experience?.find((x) => x.id === e.ref);
    return { story: data.experienceStory(e.ref, configured?.find((x) => x.ref === e.ref)?.story), heading: job ? `${job.title} at ${job.company}` : e.ref, part: e };
  });
  const projects = (content.projects ?? []).map((p) => ({ story: p.story, heading: `project ${p.story}`, part: p }));
  return [...experience, ...projects, ...(content.thesis ? [{ story: "thesis", heading: "thesis", part: content.thesis }] : [])];
}

/** The language of the selected CV and the sections whose story is among `stories`; throws without a selected CV. */
export function cvBrief(dataDir: string, folder: string, stories: string[]): { lang: Lang; sections: Section[] } {
  const content = loadYaml(fileOf(dataDir, folder)) as Content;
  const sections = partsOf(new CvData(dataDir), content)
    .filter((p) => stories.includes(p.story) && p.part.bullets?.length)
    .map((p) => ({ story: p.story, heading: p.heading, bullets: p.part.bullets!.length }));
  return { lang: content.meta.lang, sections };
}

/** Puts the written summary and bullets into the selected CV; a section nothing was written for keeps its library bullets. */
export function putWrittenCv(dataDir: string, folder: string, written: WrittenCv): void {
  const data = new CvData(dataDir);
  const content = loadYaml(fileOf(dataDir, folder)) as Content;
  const profile = data.profile();
  const copy = ({ text, facts }: Line): Line => ({ text, facts });
  // The truth check reads this: written text is not made of library items.
  content.meta.written = true;
  content.summary = copy(written.summary);
  for (const { story, part } of partsOf(data, content)) {
    const own = written.sections.find((s) => s.story === story);
    if (own) part.bullets = own.bullets.map(copy);
  }
  content.experience = content.experience?.map((e) => {
    const job = profile.experience?.find((x) => x.id === e.ref);
    return job ? { ...e, ...lockedExperience(job) } : e;
  });
  content.education = (profile.education ?? []).map((e) => lockedEducation(e, content.meta.lang));
  writeFileSync(fileOf(dataDir, folder), dumpYaml(content));
}
