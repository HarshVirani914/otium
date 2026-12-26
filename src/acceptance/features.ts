// Which acceptance criteria cover which section of the reference's feature pages.
// test/features.test.ts fails when a section of one of those pages is missing
// here, when a criterion the checker can report is listed under no feature, or when a
// feature names a criterion that does not exist. A feature the night cannot show says why
// and names the unit test that covers it instead.

export interface Feature {
  /** The heading in the reference, without the ## */
  section: string;
  /** Criterion ids the night asserts for it; `posting-*` is every posting's outcome (scenario.ts). */
  criteria: string[];
  /** Why the night does not show it, and the test that covers it (a path that exists). */
  notCovered?: { reason: string; test: string };
}

export const FEATURES: Feature[] = [
  { section: "Company boards", criteria: ["discovery-read"] },
  {
    section: "Bundesagentur für Arbeit",
    criteria: [],
    notCovered: { reason: "the acceptance run reads the mock site only, never the public job search", test: "test/bundesagentur.test.ts" },
  },
  { section: "Job portals", criteria: ["group-xing-stop", "scenario"] },
  {
    section: "Filters and score",
    criteria: [],
    notCovered: { reason: "the run's searches are widened so that no mock posting is left out", test: "test/job-filters.test.ts" },
  },
  { section: "Writing from a base CV", criteria: ["tailoring-built"] },
  {
    section: "Logistics paragraph",
    criteria: [],
    notCovered: { reason: "the checker reads no letter's text", test: "test/tailoring-from-base.test.ts" },
  },
  {
    section: "Company brief",
    criteria: [],
    notCovered: { reason: "the mock companies have no pages of their own to read", test: "test/company-brief.test.ts" },
  },
  { section: "The gate", criteria: ["posting-*"] },
  { section: "Runbooks", criteria: ["posting-*"] },
  { section: "Documents", criteria: ["uploads-in-order"] },
  { section: "Answers", criteria: ["screening-questions", "answers-sourced"] },
  { section: "Sending and proof", criteria: ["posting-*", "hidden-submit", "no-duplicate", "pipeline-agrees", "dry-run-sent-nothing"] },
  { section: "LinkedIn Easy Apply", criteria: ["easy-apply-cap"] },
  { section: "Needs you", criteria: ["captcha-flagged", "dashboard-agrees", "morning-act"] },
  { section: "Portal accounts", criteria: ["workday-account"] },
  {
    section: "The vault",
    criteria: [],
    notCovered: { reason: "the checker never opens the vault", test: "test/core-accounts.test.ts" },
  },
  { section: "Verification mail", criteria: ["workday-account"] },
  {
    section: "Replies",
    criteria: [],
    notCovered: { reason: "an employer's reply arrives days later; the mock mailbox holds only the verification mail", test: "test/core-replies.test.ts" },
  },
  { section: "Caps", criteria: ["easy-apply-cap", "group-linkedin-cap"] },
  { section: "Pauses", criteria: ["group-xing-stop"] },
  {
    section: "Retention",
    criteria: [],
    notCovered: { reason: "retention deletes data after weeks; a run is too short to show it", test: "test/retention.test.ts" },
  },
  { section: "Browser proxy", criteria: ["run"] },
  {
    section: "Model proxy",
    criteria: [],
    notCovered: { reason: "the endpoint's outages and load limit are not made to happen on purpose", test: "test/model-proxy.test.ts" },
  },
];
