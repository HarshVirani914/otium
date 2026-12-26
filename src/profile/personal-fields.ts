// The names of the personal details a form may ask for. Owns the list, which the settings, the
// answers and the applying tasks share; what each one holds is read by answers/personal.ts.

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
  // The day a letter gave as the earliest start, or the one the notice period gives, and whether they move for a job.
  "earliest_start_date",
  "willing_to_relocate",
] as const;
export type PersonalField = (typeof PERSONAL_FIELDS)[number];

/** The personal field a name stands for, ignoring case, spaces and hyphens ("Date of birth" is date_of_birth); null for a name that is none. */
export function fieldNamed(name: string): PersonalField | null {
  const key = name.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return (PERSONAL_FIELDS as readonly string[]).includes(key) ? (key as PersonalField) : null;
}
