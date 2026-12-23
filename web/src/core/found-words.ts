// The job list's facts as the Jobs page writes them. What a posting does not state is said so,
// never guessed and never left blank.

import type { FoundJob, JobFilter } from "@/core/api"

export const NOT_STATED = "Not stated"

const WORDS: Record<string, string> = {
  greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", smartrecruiters: "SmartRecruiters", workday: "Workday", personio: "Personio",
  recruitee: "Recruitee", join: "JOIN", workable: "Workable", softgarden: "softgarden", dvinci: "d.vinci", bundesagentur: "Bundesagentur",
  linkedin: "LinkedIn", xing: "XING", stepstone: "StepStone", indeed: "Indeed",
  "full-time": "Full-time", "part-time": "Part-time", "working-student": "Working student", internship: "Internship", contract: "Contract",
  entry: "Entry", junior: "Junior", mid: "Mid", senior: "Senior", lead: "Lead",
  remote: "Remote", hybrid: "Hybrid", onsite: "On site",
  de: "German", en: "English", native: "Native",
}
export const said = (value: string | null): string => (value === null || value === "" ? NOT_STATED : (WORDS[value] ?? value))

/** The filters as a sentence names them. */
export const FILTER_WORDS: Record<JobFilter, string> = {
  text: "what you typed", search: "the saved search", sources: "Found on", company: "Company", place: "Place", work_modes: "Work mode", kinds: "Kind of job",
  levels: "Level", posted_within_days: "Posted", languages: "Language", german_max: "German asked for", salary: "Salary", applied: "Applied",
}

const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" })
export const dayOf = (iso: string): string => date.format(new Date(iso))

/** When it was posted, or when Otium first found it if the posting does not say. */
export const datedAs = (job: FoundJob): string => (job.postedAt ? `Posted ${dayOf(job.postedAt)}` : `Found ${dayOf(job.firstSeen)}, posting date not stated`)

const money = (n: number, currency: string): string => new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n)
export const payOf = (s: FoundJob["salary"]): string => (s ? `${money(s.from, s.currency)}${s.to ? ` to ${money(s.to, s.currency)}` : ""} a ${s.period}` : NOT_STATED)
