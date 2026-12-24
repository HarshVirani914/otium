// The words a posting's facts are kept in, for every module that reads or writes them. Owns the
// lists; how each is read from a posting is its reader's.

export const JD_ENUMS = {
  workMode: ["on-site", "hybrid", "remote", "unknown"],
  roleType: ["werkstudent", "internship", "thesis", "full-time", "part-time", "freelance", "unknown"],
  german: ["none", "A2", "B1", "B2", "C1", "C2", "fluent", "native", "unknown"],
  english: ["none", "B1", "B2", "C1", "C2", "fluent", "native", "unknown"],
  language: ["en", "de"],
  internshipKind: ["mandatory", "voluntary", "either", "unknown"],
} as const;

/** The German a posting may ask for, lowest first. */
export const GERMAN_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2", "native"] as const;
export type GermanLevel = (typeof GERMAN_LEVELS)[number];

/** How a posting's work mode, language and pay are named in the job list. */
export const WORK_MODES = ["remote", "hybrid", "onsite"] as const;
export const LANGUAGES = ["de", "en"] as const;
export const PAY_PERIODS = ["year", "month", "hour"] as const;
export const CURRENCIES = ["EUR", "USD", "GBP", "CHF"] as const;

/** The kind of employment, as the saved searches name it. */
export type RoleType = "working-student" | "internship" | "part-time" | "full-time" | "contract";

/** The kind as an application's documents and form answers name it. */
export const ROLE_TYPE_OF: Record<RoleType, (typeof JD_ENUMS.roleType)[number]> = { "working-student": "werkstudent", internship: "internship", "part-time": "part-time", "full-time": "full-time", contract: "freelance" };

/** The kind a title names, full-time when it names none. Read from the title only: descriptions mention student programmes in boilerplate. */
export function roleType(p: { title: string }): RoleType {
  if (/\b(contract|contractor|freelance)\b/i.test(p.title)) return "contract";
  if (/werkstudent|working student|studentische|student assistant|student job/i.test(p.title)) return "working-student";
  if (/\bintern(ship)?\b|praktik/i.test(p.title)) return "internship";
  if (/part[- ]time|teilzeit/i.test(p.title)) return "part-time";
  return "full-time";
}
