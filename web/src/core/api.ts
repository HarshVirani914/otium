// The core's commands as the dashboard gives them: the same names, inputs and refusals as
// the CLI's and the agents'. Only the fields the dashboard shows are typed.

import { post } from "@/api"
import type { Autopilot } from "@/core/autopilot-words"
import type { Listed, Matched } from "@/core/cv-words"
import type { Tracked } from "@/core/track-words"
import type { JobFilters, OpenFact } from "@/core/job-filters"
import type { Credential, Project, School, Search, Work } from "@/core/profile-state"
import type { Counted, SourceState } from "@/core/search-words"
import type { Place, ReadCv, Setup, SetupStep } from "@/core/setup-words"

export type { SourceState }

export interface BoardPreview {
  source: string
  listed: boolean
  postings: number
  sample: { title: string; location: string; url: string }[]
}

export const PORTALS = ["linkedin", "xing", "stepstone", "indeed"] as const
export type Portal = (typeof PORTALS)[number]

export interface Reply {
  id: string
  receivedAt: string
  from: string
  class: "confirmation" | "rejection" | "interview-invite" | "other"
  job: string | null
  candidates: { id: string; company: string; role: string }[]
  outcome: "applied" | "noted" | "to_confirm" | "confirmed" | "dismissed"
}

export interface Application {
  id: string
  company: string
  role: string
  url: string
  status: string
  channel: "manual" | "autopilot"
  contacts: string
  notes: string
  followUp: string | null
  deadline: string | null
  /** Why it asks for attention now; only the list of applications says. */
  due?: ("follow_up" | "deadline" | "no_reply")[]
  /** How sure the proof of an application Otium sent is; only the list of applications says. */
  proofLevel?: "strong" | "medium" | null
  addedAt: string
  updatedAt: string
}

/** An application with how far it got; `state` is the pipeline's own word for where its job is. */
export interface Track extends Tracked, Omit<Application, "due" | "proofLevel"> {
  state: string | null
  stoppedAt: string | null
  questions: OpenQuestion[]
  keywords: { covered: number; asked: number } | null
}

/** What a form asks that only the user can answer, with what it offers when that is a list. */
export interface OpenQuestion {
  question: string
  options: string[]
}

export interface Waiting {
  job: Application
  stoppedAt: string
  why: string
}

export interface Event {
  kind: string
  who: string
  reason: string
  change: { from: string | null; to: string }
  at: string
}

export interface Match {
  percent: number
  band: "apply" | "ask" | "skip"
  mustHaves: { percent: number; weight: number; have: string[]; partially: string[]; missing: string[] }
  roleType: { percent: number; weight: number; type: string }
  angle: { percent: number; weight: number; angle: string | null }
  tolerance: number
  withinTolerance: boolean
}

export interface JobRecord {
  job: Application
  progress: { state: string; stoppedAt: string | null; why: string | null } | null
  stages: { stage: string; tookIn: Record<string, unknown>; produced: Record<string, unknown>; at: string }[]
  /** What applying recorded; its `leftTab` is the page left open for the user, when there is one. */
  application: { leftTab: { url: string; title: string } | null; answers: { field: string; value: string }[] } | null
  events: Event[]
}

/** A step an agent took on a portal's account for a job; never carries a password. */
export interface AccountUse {
  site: string
  email: string
  job: { id: string; company: string; role: string }
  kind: "account_made" | "account_signed_in" | "account_rejected"
  confirmed: boolean
  at: string
  /** When the first job made the account on this site. */
  made: string | null
}

export type PerLanguage = string | { en?: string; de?: string }

interface DocumentVersion {
  version: number
  at: string
  who: string
  bytes: number
  pages: number
}

/** One of the user's PDFs: what the employer sees it as, and who gets it. */
export interface DocumentFile extends DocumentVersion {
  file: string
  name: string
  language: "en" | "de" | null
  roleTypes: string[] | null
  versions: DocumentVersion[]
}

export interface DocumentList {
  cv: { name: PerLanguage }
  letter: { name: PerLanguage }
  merged: { name: PerLanguage }
  files: DocumentFile[]
  /** "cv", "letter" and the file names, in the order the merged PDF holds them. */
  order: string[]
}

export interface Answers {
  answers: { id: string; questions: string[]; answer: string }[]
  pending: { question: string; jobs: string[] }[]
}

/** A job of the job list; null is what its posting does not state. */
export interface FoundJob {
  id: string
  company: string
  title: string
  place: string
  kind: string
  level: string | null
  workMode: string | null
  language: string | null
  german: string | null
  salary: { from: number; to: number | null; period: string; currency: string } | null
  postedAt: string | null
  firstSeen: string
  lastSeen: string
  links: { source: string; url: string; companyPage: boolean }[]
  application: { id: string; status: string } | null
  hidden: boolean
}

export type JobFilter = Exclude<keyof JobFilters, "hidden" | "include_unknown">

export interface FoundJobs {
  total: number
  jobs: FoundJob[]
  unknown: Record<OpenFact, number>
  removed: Record<JobFilter, number>
  options: Record<"sources" | "work_modes" | "kinds" | "levels" | "languages", { value: string; n: number }[]>
}

/** What the Jobs page needs of a saved search: to name it and to open it. */
export interface SavedSearch {
  id: string
  name: string
  enabled: boolean
  filters?: JobFilters
}

/** A CV and letter made on request, apart from any application. */
export interface MadeDocuments {
  id: string
  job: string | null
  company: string
  title: string
  url: string
  letter: boolean
  state: "waiting" | "writing" | "ready" | "failed"
  failure: string | null
  asked_at: string
  made_at: string | null
  folder: string | null
  files: { file: string; bytes: number }[]
  base: { id: string; version: number } | null
  keywords: { asked: string[]; found: string[] } | null
  problems: string[]
  read: { place: string | null; work_mode: string | null; kind: string; language: string | null; hours_per_week: number | null; must_haves: number }
}

/** One application asked for by hand: a job of the job list or an address, and a made set of documents or the user's own PDFs. */
export interface ApplyInput {
  job?: string
  posting?: { company: string; title: string; url: string }
  documents: { made: string } | { cv: { content: string }; letter?: { content: string } }
}

export interface AskedApplication {
  id: string
  company: string
  title: string
  url: string
  state: string
  why: string | null
  warnings: string[]
}

/** Whether Otium applies by itself, and how its day stands. */
export type { Autopilot } from "@/core/autopilot-words"

/** The jobs Autopilot takes next, and the scores, from 0 to 1, of all that wait. */
export interface NextInLine {
  jobs: { id: string; company: string; title: string; place: string; score: number; search: string }[]
  scores: number[]
}

/** A posting the user pastes; what is left out is read from its text. */
export interface PastedPosting {
  company: string
  title: string
  text: string
  url?: string
  place?: string
  kind?: string
  language?: string
}

interface Line { id: string; text: string; from: string }
/** One version of a base CV, with the lines a CV for a job is chosen from. */
export interface SkillGroup { name: string; skills: string[] }
export interface BaseCv {
  id: string
  version: number
  family: string
  titles: string[]
  status: Listed["latest_status"]
  /** When this version was last written. */
  at: string
  content: {
    headline: string
    summary: string
    experience: { ref: string; employer: string; title: string; start: string; end: string; bullets: Line[] }[]
    projects: { ref: string; title: string; start: string; end: string; bullets: Line[] }[]
    education: { ref: string; degree: string; school: string; start: string; end: string; grade: string }[]
    skills: string[]
    skill_groups: SkillGroup[]
    languages: { name: string; level: string }[]
    certificates: { name: string; issuer: string; date: string }[]
    /** The German of its lines, each by its English text. */
    german: { text: string; german: string }[]
  }
  /** The texts that have no German yet. */
  german_missing: string[]
}
export interface BaseCvEdit {
  headline?: string
  summary?: string
  titles?: string[]
  skill_groups?: SkillGroup[]
  set_bullets?: { id: string; text: string }[]
  remove_bullets?: string[]
  add_bullets?: { entry: string; text: string }[]
  set_german?: { text: string; german: string }[]
}
export interface ProfileAbout { name: string; email: string; city: string }

export type JobCommand = "skip_job" | "hand_back_job" | "retry_job"
export const DROP_CAUSES = ["other", "already_applied", "posting_closed", "no_way_to_apply", "duplicate"] as const

const give = <T>(command: string, input: object = {}) => post<T>(`/api/commands/${command}`, input)
const noted = (note: string) => (note.trim() ? { reason: note.trim() } : {})

export const core = {
  startAgent: (harness: string, force = false) => give<{ harness: string; log: string }>("start_agent", { harness, ...(force ? { force } : {}) }),
  job: (jobId: string) => give<JobRecord>("get_job", { job_id: jobId }),
  jobAccounts: (jobId?: string) => give<{ uses: AccountUse[] }>("list_job_accounts", jobId ? { job_id: jobId } : {}),
  needsYou: () => give<{ jobs: Waiting[] }>("list_needs_you"),
  showTab: (jobId: string) => give<{ job_id: string; shown: "tab" | "posting"; url: string }>("show_tab", { job_id: jobId }),
  decide: (command: JobCommand, jobId: string, note: string) => give(command, { job_id: jobId, ...noted(note) }),
  drop: (jobId: string, cause: string, note: string) => give("drop_job", { job_id: jobId, cause, ...noted(note) }),
  searchJobs: (filters: JobFilters, page: number) => give<FoundJobs>("search_jobs", { ...filters, page }),
  foundJob: (id: string) => give<{ job: FoundJob; text: string; open: boolean }>("get_found_job", { id }),
  hideJob: (id: string, hidden: boolean) => give("hide_found_job", { id, hidden }),
  savedSearches: () => give<{ profile: { searches: SavedSearch[] } }>("get_profile").then((p) => p.profile.searches),
  countSearch: (search: Search) => give<Counted>("count_search", { search }),
  searchNow: () => give<{ reading: string[]; leftOut: { source: string; why: string; from: string | null }[] }>("search_now"),
  saveSearch: (name: string, filters: JobFilters) => give<{ id: string }>("save_search", { name, filters }),
  applyToJob: (input: ApplyInput) => give<{ id: string; already: boolean; warnings: string[] }>("apply_to_job", { ...input }),
  setup: () => give<Setup>("get_setup"),
  setSetup: (to: { at?: Place; later?: SetupStep[]; finished?: boolean }) => give("set_setup", to),
  readCv: (file: string, content: string) => give<ReadCv<Work, Project, School, Credential>>("read_cv", { file, content }),
  checkHealth: () => give("check_health"),
  autopilot: () => give<Autopilot>("get_autopilot"),
  setAutopilot: (to: { on?: boolean; practice?: boolean }) => give("set_autopilot", to),
  nextInLine: () => give<NextInLine>("next_in_line"),
  backUp: () => give<{ file: string; bytes: number }>("back_up"),
  searchAndApplyNow: () => give("search_and_apply_now"),
  askedApplications: () => give<{ applications: AskedApplication[] }>("list_asked_applications").then((a) => a.applications),
  baseCvs: () => give<{ bases: Listed[] }>("list_base_cvs").then((a) => a.bases),
  baseCv: (id: string) => give<{ base: BaseCv }>("get_base_cv", { id }).then((a) => a.base),
  draftBase: (family: string, titles: string[]) => give<{ drafts: { id: string; dropped: number }[] }>("draft_base_cvs", { families: [{ name: family, titles }] }).then(({ drafts: [d] }) => ({ id: d!.id, dropped: d!.dropped })),
  editBase: (id: string, basedOn: number, edit: BaseCvEdit) => give<{ base: BaseCv }>("edit_base_cv", { id, based_on: basedOn, ...edit }).then((a) => a.base),
  translateBase: (id: string, basedOn: number) => give<{ base: BaseCv }>("translate_base_cv", { id, based_on: basedOn }).then((a) => a.base),
  approveBase: (read: BaseCv) => give("approve_base_cv", { id: read.id, version: read.version, read_at: read.at }),
  retireBase: (id: string) => give("retire_base_cv", { id }),
  profileAbout: () => give<{ profile: { about: ProfileAbout } }>("get_profile").then((p) => p.profile.about),
  matchKeywords: (job: string) => give<Matched>("match_keywords", { job }),
  makeDocuments: (from: { posting: PastedPosting } | { job: string }, letter: boolean) => give<{ id: string }>("make_documents", { ...from, letter }),
  madeDocuments: (job?: string) => give<{ made: MadeDocuments[] }>("list_made_documents", job ? { job } : {}).then((a) => a.made),
  madeDocument: (id: string, file: string) => give<{ content: string }>("get_made_document", { id, file }),
  makeAgain: (id: string) => give("make_documents_again", { id }),
  removeMade: (id: string) => give("remove_made_documents", { id }),
  sources: () => give<{ sources: SourceState[] }>("list_sources"),
  setSource: (source: string, on: boolean) => give("set_source", { source, on }),
  previewBoard: (url: string) => give<BoardPreview>("preview_board", { url }),
  addBoard: (url: string, company: string) => give("add_board", { url, ...(company.trim() ? { company } : {}) }),
  removeBoard: (source: string) => give("remove_board", { source }),
  replies: () => give<{ replies: Reply[]; mail: { requestedAt: string | null; readAt: string | null; error: string | null } }>("list_replies"),
  readReplies: () => give("read_replies"),
  settleReply: (replyId: string, jobId?: string) => give("settle_reply", { reply_id: replyId, ...(jobId ? { job_id: jobId } : {}) }),
  tracks: () => give<{ applications: Track[] }>("track_applications").then((a) => a.applications),
  answerAndHandBack: (jobId: string, answers: { question: string; answer: string; keep: boolean }[]) => give("answer_and_hand_back", { job_id: jobId, answers }),
  update: (jobId: string, changes: { status?: string; contacts?: string; notes?: string; follow_up?: string; deadline?: string }) => give<{ job: Application }>("update_application", { job_id: jobId, ...changes }),
  add: (application: { company: string; role: string; url: string }) => give<{ job: Application }>("add_application", application),
  exportData: (folder: string) => give("export_data", { folder }),
  documents: () => give<DocumentList>("list_documents"),
  importDocuments: (folder: string) => give<{ added: string[]; skipped: { file: string; why: string }[] }>("import_documents", { folder }),
  uploadDocument: (file: string, content: string) => give<{ file: string; version: number }>("upload_document", { file, content }),
  document: (file: string, version: number) => give<{ content: string }>("get_document", { file, version }),
  restoreDocument: (file: string, version: number) => give("restore_document", { file, version }),
  setDocument: (input: { file: string; name?: string; language?: "en" | "de" | "any"; role_types?: string[] }) => give<DocumentList>("set_document", input),
  setBuiltNames: (input: { cv?: PerLanguage; letter?: PerLanguage; merged?: PerLanguage }) => give<DocumentList>("set_built_names", input),
  setDocumentOrder: (order: string[]) => give<DocumentList>("set_document_order", { order }),
  removeDocument: (file: string) => give<DocumentList>("remove_document", { file }),
  harnesses: () => give<{ harnesses: HarnessRow[] }>("list_harnesses"),
  installPlugin: (harness: string) => give<{ folder: string; steps: string[]; notes: string[] }>("install_plugin", { harness }),
  removePlugin: (harness: string) => give<{ folder: string; steps: string[]; notes: string[] }>("remove_plugin", { harness }),
  checkHarness: (harness: string) => give<{ connects: boolean | null; said: string }>("check_harness", { harness }),
  schedule: () => give<{ schedule: ScheduleRow | null }>("get_schedule"),
  setSchedule: (s: { days: string[]; time: string }) => give<{ schedule: ScheduleRow }>("set_schedule", s),
  removeSchedule: () => give("remove_schedule"),
  answers: () => give<Answers>("list_answers"),
  editAnswer: (id: string, changes: { answer?: string; questions?: string[] }) => give<{ answers: Answers["answers"] }>("edit_answer", { id, ...changes }),
  removeAnswer: (id: string) => give<{ answers: Answers["answers"] }>("remove_answer", { id }),
  importAnswers: (path: string) => give<{ added: number }>("import_answers", { path }),
  exportAnswers: () => give<{ file: string; entries: number; backup: string | null }>("export_answers"),
  saveAnswer: (question: string, answer: string, id: string) => give<{ id: string; created: boolean }>("save_answer", { question, answer, ...(id ? { id } : {}) }),
  jobDocuments: (jobId: string) => give<{ files: { file: string; bytes: number }[] }>("list_job_documents", { job_id: jobId }),
  jobDocument: (jobId: string, file: string) => give<{ content: string }>("get_job_document", { job_id: jobId, file }),
  exportDocuments: () => give<{ folder: string; written: string[]; backups: string[] }>("export_documents"),
}

export type HarnessRow = {
  harness: string
  label: string
  /** What Otium can do with it: prompt, plugin, run */
  capabilities: string[]
  found: boolean
  command: string | null
  installable: boolean
  installed: boolean
  lastRun: { at: string; kind: string; who: string } | null
  ownBrowsers: string[]
  note: string
}

export type ScheduleRow = {
  days: string[]
  time: string
  /** Set by an earlier version, so it has to be set again. */
  outdated: boolean
  wrapper: string
  lastStart: { at: string; ok: boolean; exit: number; log: string } | null
}
