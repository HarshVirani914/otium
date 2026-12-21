// The example user's approved base, posting and a good writer answer, with stand-in writer and
// judge, for the tests that drive writeFromBase. Holds no test of its own.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";

import { contentShape } from "../src/basecv/shape.ts";
import type { Base } from "../src/basecv/store.ts";
import { profileShape, type Profile } from "../src/profile/profile.ts";
import { writeFromBase, type BaseGiven } from "../src/tailoring/from-base.ts";
import { tempDir } from "./temp.ts";

export const profile: Profile = profileShape.parse({
  about: { name: "Alex Muster", city: "Nuremberg" },
  experience: [
    { id: "dev", title: "Software Developer", company: "Northwind Logistics GmbH", start: "2024-01", end: "" },
    { id: "old", title: "Intern", company: "Globex Corp", start: "2022-01", end: "2022-06" },
  ],
  projects: [{ id: "tracker", title: "Bike price tracker" }],
  skills: ["Python", "FastAPI", "Docker", "Terraform"],
  availability: { hoursPerWeek: "20", enrolled: true, studentUntil: "2027-09", places: ["Nuremberg"], noticeDays: 30, monthEndCutoffDay: 20, workPermit: "EU citizen, no permit needed" },
});

export const BULLET = "Built a tool that reads delivery notes and fills the shipment form.";
export const base: Base = {
  id: "ai-engineer",
  version: 2,
  family: "AI engineer",
  titles: ["AI Engineer", "Software Developer"],
  status: "approved",
  approvedAt: "2026-12-01T00:00:00.000Z",
  at: "2026-12-01T00:00:00.000Z",
  content: contentShape.parse({
    headline: "AI engineer",
    summary: "Builds tools that dispatchers use.",
    experience: [
      {
        ref: "experience:dev",
        employer: "Northwind Logistics GmbH",
        title: "Software Developer",
        start: "2024-01",
        bullets: [
          { id: "b1", text: BULLET, from: "experience:dev" },
          { id: "b2", text: "Cut manual entry time by 40 percent.", from: "experience:dev" },
          { id: "b3", text: "Deployed the services with Docker.", from: "experience:dev" },
        ],
      },
    ],
    projects: [{ ref: "projects:tracker", title: "Bike price tracker", bullets: [{ id: "b4", text: "Built a bike price tracker in Python.", from: "projects:tracker" }] }],
    skills: ["Python", "FastAPI", "Docker"],
  }),
};

export const POSTING = "# Machine Learning Engineer (m/w/d)\nAcme GmbH, Nuremberg\n\nYou build ML systems. Requirements: Python, Docker, Kubernetes, PyTorch. About 20 hours per week.";

/** The writer's good answer; a test changes the part it is about. */
export const GOOD = {
  base: "ai-engineer",
  headline: "Machine Learning Engineer",
  summary: "Engineer who builds Python tools with Docker that dispatchers use.",
  sections: [
    { ref: "experience:dev", bullets: ["b3", "b1"] },
    { ref: "projects:tracker", bullets: ["b4"] },
  ],
  skills: ["Docker", "Python", "PyTorch"],
  letter: { salutation: "Dear Hiring Team,", paragraphs: ["I built a tool that reads delivery notes and fills the shipment form.", "I would like to learn Kubernetes."], closing: "Kind regards" },
};

export interface Calls { writer: string[]; judge: string[] }

export function setupFromBase(t: TestContext, writer: unknown[], judge: unknown[] = []) {
  const appDir = tempDir(t, "otium-from-base-");
  const calls: Calls = { writer: [], judge: [] };
  const answer = (list: unknown[], seen: string[], prompt: string): string => {
    seen.push(prompt);
    const next = list[Math.min(seen.length, list.length) - 1];
    return typeof next === "string" ? next : JSON.stringify(next);
  };
  const given: BaseGiven = { profile, bases: [base], posting: POSTING, postingTitle: "Machine Learning Engineer", company: "Acme GmbH", brief: [], cvLang: "en", letter: "en", dataDir: appDir, date: "2026-12-13" };
  const asks = {
    writer: async (p: string) => answer(writer, calls.writer, p),
    judge: async (p: string) => answer(judge.length ? judge : [{ problems: [] }], calls.judge, p),
  };
  const run = (over: Partial<BaseGiven> = {}) => writeFromBase(appDir, { ...given, ...over }, asks);
  return { appDir, calls, run, cv: () => JSON.parse(readFileSync(join(appDir, "cv.json"), "utf8")), letter: () => JSON.parse(readFileSync(join(appDir, "cover-letter.json"), "utf8")) };
}

export const withLetter = (paragraphs: string[]) => ({ ...GOOD, letter: { ...GOOD.letter, paragraphs } });

