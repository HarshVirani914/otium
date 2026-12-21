// Personal form fields: address, contact, education, job, languages, salary expectation and
// date of birth, taken from the details the profile gives (profile/facts.ts).
// A field the profile leaves empty is unknown and stays for the user. It does not write the
// form; provenance.ts records what the agent wrote.

import { JD_ENUMS } from "../tailoring/application.ts";
import { AnswersError, CONFIDENCE } from "./bank.ts";

/** Every field get_personal_field can resolve. */
export const PERSONAL_FIELDS = [
  "street",
  "postal_code",
  "city",
  "country",
  "nationality",
  "salutation",
  "salary_expectation",
  "date_of_birth",
  // Contact details from `personal` (every form asks for them).
  "first_name",
  "last_name",
  "email",
  "phone",
  // The degree in progress, from `education`.
  "school",
  "degree",
  "field_of_study",
  "graduation_date",
  "study_start_date",
  "current_grade",
  // The completed degree that ended last, from `education`.
  "previous_school",
  "previous_degree",
  "previous_start_date",
  "previous_end_date",
  "previous_grade",
  "previous_grade_de",
  // The main job, the first entry of `experience`.
  "employer",
  "job_title",
  "job_start_date",
  "job_end_date",
  // CEFR levels from `languages` and the notice period from `logistics`.
  "german_level",
  "english_level",
  "notice_period_days",
  // Weekly hours and how long they can work as a student, from `logistics`.
  "weekly_hours_semester",
  "weekly_hours_breaks",
  "available_until",
] as const;
export type PersonalField = (typeof PERSONAL_FIELDS)[number];

/** The personal field a name stands for, ignoring case, spaces and hyphens ("Date of birth" is date_of_birth); null for a name that is none. */
export function fieldNamed(name: string): PersonalField | null {
  const key = name.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return (PERSONAL_FIELDS as readonly string[]).includes(key) ? (key as PersonalField) : null;
}

export const FORM_LANGS = ["en", "de"] as const;
export type FormLang = (typeof FORM_LANGS)[number];

export const ROLE_TYPES = JD_ENUMS.roleType;
export type RoleType = (typeof ROLE_TYPES)[number];

/** The salary_expectation key for each role type the profile has an expectation for. */
const SALARY_KEYS: Partial<Record<RoleType, string>> = {
  werkstudent: "werkstudent",
  internship: "internship",
  "full-time": "full_time",
};

export interface PersonalRequest {
  field: PersonalField;
  required: boolean;
  lang?: FormLang | undefined;
  roleType?: RoleType | undefined;
}

export interface PersonalValue {
  status: "answered" | "unknown" | "withheld";
  value: string | null;
  source: "profile";
  /** The profile path the value comes from, for example application_details.address.city. */
  ref: string;
  confidence: number | null;
  reason: string | null;
}

function objectOf(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

const LOGISTICS_KEYS: Record<string, string> = {
  weekly_hours_semester: "weekly_hours.semester",
  weekly_hours_breaks: "weekly_hours.breaks",
  available_until: "study_end.available_as_student_until",
};

/** The profile keys each education field comes from. */
const EDUCATION_KEYS: Record<string, string> = {
  school: "institution",
  degree: "degree",
  field_of_study: "field_of_study",
  graduation_date: "expected_graduation",
  study_start_date: "start_date",
  current_grade: "grading.current_gpa",
};

const PREVIOUS_KEYS: Record<string, string> = {
  school: "institution",
  degree: "degree",
  start_date: "start_date",
  end_date: "end_date",
  grade_de: "grading.german_equivalent",
};

const JOB_KEYS: Record<string, string> = { employer: "company", job_title: "title", start_date: "start_date", end_date: "end_date" };

/** Where a details path sits in the profile, for the value's ref. */
function refOf(path: string[], details: Record<string, unknown>): string {
  const de = path[2] === "de" ? "_de" : "";
  if (path[0] === "previous") {
    const prev = objectOf(details["previous"]);
    const key = path[1] === "grade" ? `grading.${String(prev["gradeKey"])}` : PREVIOUS_KEYS[path[1] ?? ""] ?? "";
    return `education.${String(prev["id"] ?? "previous")}.${key}${de}`;
  }
  if (path[0] === "job") return `experience.${String(objectOf(details["job"])["id"] ?? "first")}.${JOB_KEYS[path[1] ?? ""] ?? ""}`;
  if (path[0] === "languages") return `languages.${path[1] ?? ""}.cefr`;
  if (path[0] === "notice") return "logistics.earliest_start.notice_days";
  if (path[0] === "logistics") return `logistics.${LOGISTICS_KEYS[path[1] ?? ""] ?? ""}`;
  if (path[0] === "contact") return ["personal", ...path.slice(1)].join(".");
  if (path[0] === "education") return `education.${EDUCATION_KEYS[path[1] ?? ""] ?? ""}${path[2] === "de" ? "_de" : ""}`;
  return ["application_details", ...path].join(".");
}

/** Resolves one field. Unknown when empty; withheld for an optional date of birth; throws AnswersError on a missing lang or role type or a non-scalar value. */
export function personalField(details: Record<string, unknown>, req: PersonalRequest): PersonalValue {
  const path = pathOf(req);
  const ref = refOf(path, details);
  if (path.length === 0) {
    return unknown("application_details.salary_expectation",`The profile has no salary expectation for role type ${String(req.roleType)}; leave the field for the user.`);
  }
  if (req.field === "date_of_birth" && !req.required) {
    return {
      status: "withheld",
      value: null,
      source: "profile",
      ref,
      confidence: null,
      reason: "The date of birth is entered only when the form requires it; leave the field empty.",
    };
  }
  let value: unknown = details;
  for (const key of path) {
    value = typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
  }
  if (typeof value === "number" || (typeof value === "string" && value.trim() !== "")) {
    return { status: "answered", value: String(value).trim(), source: "profile", ref, confidence: CONFIDENCE.profile, reason: null };
  }
  if (value === undefined || value === null || value === "") {
    return unknown(ref, `${ref} is not filled in the profile; leave the field for the user.`);
  }
  throw new AnswersError(`${ref} in the profile must be text or a number.`);
}

/** The keys under application_details, or [] for a role type without a salary expectation. */
function pathOf(req: PersonalRequest): string[] {
  switch (req.field) {
    case "street":
    case "postal_code":
    case "city":
    case "country":
      return ["address", req.field];
    case "salutation":
      if (req.lang === undefined) throw new AnswersError("salutation needs lang (en or de), the language of the form.");
      return ["salutation", req.lang];
    case "salary_expectation": {
      if (req.roleType === undefined) {
        throw new AnswersError("salary_expectation needs role_type, the job's role type from its front matter.");
      }
      const key = SALARY_KEYS[req.roleType];
      return key === undefined ? [] : ["salary_expectation", key];
    }
    case "first_name":
    case "last_name":
    case "email":
    case "phone":
      return ["contact", req.field];
    case "school":
    case "degree":
      return ["education", req.field, req.lang ?? "en"];
    case "field_of_study":
    case "graduation_date":
    case "study_start_date":
    case "current_grade":
      return ["education", req.field];
    case "previous_school":
    case "previous_degree":
      return ["previous", req.field.slice("previous_".length), req.lang ?? "en"];
    case "previous_start_date":
    case "previous_end_date":
    case "previous_grade":
    case "previous_grade_de":
      return ["previous", req.field.slice("previous_".length)];
    case "employer":
    case "job_title":
      return ["job", req.field];
    case "job_start_date":
    case "job_end_date":
      return ["job", req.field.slice("job_".length)];
    case "german_level":
      return ["languages", "German"];
    case "english_level":
      return ["languages", "English"];
    case "notice_period_days":
      return ["notice", "days"];
    case "weekly_hours_semester":
    case "weekly_hours_breaks":
    case "available_until":
      return ["logistics", req.field];
    case "nationality":
    case "date_of_birth":
      return [req.field];
  }
}

function unknown(ref: string, reason: string): PersonalValue {
  return { status: "unknown", value: null, source: "profile", ref, confidence: null, reason };
}
