// The core's commands as the dashboard gives them: the same names, inputs and refusals as
// the CLI's and the agents'. Only the fields the dashboard shows are typed.

import { post } from "@/api"
import type { JobFilters, OpenFact } from "@/core/job-filters"

export interface SourceState {
  key: string
  system: string
  board: string
  kind: "portal" | "company_board" | "agency_search"
  state: "on" | "off" | "paused"
  why: string | null
  lastReadAt: string | null
  postings: number | null
  failures: number
  error: string | null
  foundBy: string | null
  removable: boolean
}

export interface BoardPreview {
  source: string
  listed: boolean
  postings: number
  sample: { title: string; location: string; url: string }[]
}

export type ShareKind = "portals" | "agency" | "company_boards"

export interface Share {
  kind: ShareKind
  share: number
  budget: number | null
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

export interface Waiting {
  job: Application
  stoppedAt: string
  why: string
}

export interface BoardJob {
  id: string
  company: string
  role: string
  why: string | null
}

export interface Run {
  id: string
  status: "running" | "stopped" | "closed"
  dryRun: boolean
  paused: string | null
  leftOut: string[]
}

export interface Board {
  run: Run | null
  sourcing: string | null
  sources: { source: string; found: number; selected: number }[]
  stages: { stage: string; count: number; reached: number; jobs: BoardJob[] }[]
  /** jobId is null for an agent reading a portal, which `site` then names. */
  agents: { stage: string; agent: string; jobId: string | null; site?: string }[]
  lastAgentCall?: string | null
}

export interface Sourcing {
  state: string
  sources: number
  read: number
  errors: { system: string; board: string; error: string }[]
  found: number
  filtered: number
  known: number
  merged: number
  scored: number
  selected: number
  leftOut: number
  error: string | null
}

export interface Preflight {
  ok: boolean
  checks: { name: string; required: boolean; ok: boolean; detail: string | null; fix: string | null }[]
  leftOut: string[]
}

export interface Posting {
  id: string
  company: string
  title: string
  url: string
  outcome: string
  reason: string | null
  score: number | null
  jobId: string | null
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
  application: { leftTab: { url: string; title: string } | null } | null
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
export interface Autopilot {
  on: boolean
  practice: boolean
  answered: boolean
  now: boolean
  waits: string | null
  daily: { limit: number; used: number }
  shares: { search: string; name: string; share: number | null; used: number }[]
  jobs: { id: string; company: string; title: string; search: string; state: string; score: number; takenAt: string; rehearsed: boolean }[]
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

export type RunCommand = "stop_run" | "resume_run" | "close_run"
export type JobCommand = "skip_job" | "hand_back_job" | "retry_job"
export const DROP_CAUSES = ["other", "already_applied", "posting_closed", "no_way_to_apply", "duplicate"] as const

const give = <T>(command: string, input: object = {}) => post<T>(`/api/commands/${command}`, input)
const noted = (note: string) => (note.trim() ? { reason: note.trim() } : {})

export const core = {
  board: () => give<Board>("get_board"),
  status: () => give<{ run: Run | null; sourcing: Sourcing | null }>("get_status"),
  preflight: () => give<{ preflight: Preflight }>("preflight"),
  start: (dryRun: boolean) => give("start_run", { dry_run: dryRun }),
  run: (command: RunCommand) => give(command),
  startAgent: (harness: string, dryRun: boolean, force = false) => give<{ harness: string; log: string }>("start_agent", { harness, dry_run: dryRun, ...(force ? { force } : {}) }),
  job: (jobId: string) => give<JobRecord>("get_job", { job_id: jobId }),
  postings: () => give<{ postings: Posting[] }>("list_postings"),
  jobAccounts: (jobId?: string) => give<{ uses: AccountUse[] }>("list_job_accounts", jobId ? { job_id: jobId } : {}),
  needsYou: () => give<{ jobs: Waiting[] }>("list_needs_you"),
  showTab: (jobId: string) => give<{ job_id: string; shown: "tab" | "posting"; url: string }>("show_tab", { job_id: jobId }),
  decide: (command: JobCommand, jobId: string, note: string) => give(command, { job_id: jobId, ...noted(note) }),
  drop: (jobId: string, cause: string, note: string) => give("drop_job", { job_id: jobId, cause, ...noted(note) }),
  searchJobs: (filters: JobFilters, page: number) => give<FoundJobs>("search_jobs", { ...filters, page }),
  foundJob: (id: string) => give<{ job: FoundJob; text: string; open: boolean }>("get_found_job", { id }),
  hideJob: (id: string, hidden: boolean) => give("hide_found_job", { id, hidden }),
  savedSearches: () => give<{ profile: { searches: SavedSearch[] } }>("get_profile").then((p) => p.profile.searches),
  saveSearch: (name: string, filters: JobFilters) => give<{ id: string }>("save_search", { name, filters }),
  applyToJob: (input: ApplyInput) => give<{ id: string; already: boolean; warnings: string[] }>("apply_to_job", { ...input }),
  autopilot: () => give<Autopilot>("get_autopilot"),
  setAutopilot: (to: { on?: boolean; practice?: boolean }) => give("set_autopilot", to),
  searchAndApplyNow: () => give("search_and_apply_now"),
  askedApplications: () => give<{ applications: AskedApplication[] }>("list_asked_applications").then((a) => a.applications),
  makeDocuments: (from: { posting: PastedPosting } | { job: string }, letter: boolean) => give<{ id: string }>("make_documents", { ...from, letter }),
  madeDocuments: (job?: string) => give<{ made: MadeDocuments[] }>("list_made_documents", job ? { job } : {}).then((a) => a.made),
  madeDocument: (id: string, file: string) => give<{ content: string }>("get_made_document", { id, file }),
  makeAgain: (id: string) => give("make_documents_again", { id }),
  removeMade: (id: string) => give("remove_made_documents", { id }),
  sources: () => give<{ sources: SourceState[]; shares: Share[] }>("list_sources"),
  setShares: (input: { preset?: "germany"; shares?: Partial<Record<ShareKind, number>>; budgets?: Partial<Record<ShareKind, number | null>> }) => give("set_shares", input),
  setSource: (source: string, on: boolean) => give("set_source", { source, on }),
  previewBoard: (url: string) => give<BoardPreview>("preview_board", { url }),
  addBoard: (url: string, company: string) => give("add_board", { url, ...(company.trim() ? { company } : {}) }),
  removeBoard: (source: string) => give("remove_board", { source }),
  replies: () => give<{ replies: Reply[]; mail: { requestedAt: string | null; readAt: string | null; error: string | null } }>("list_replies"),
  readReplies: () => give("read_replies"),
  settleReply: (replyId: string, jobId?: string) => give("settle_reply", { reply_id: replyId, ...(jobId ? { job_id: jobId } : {}) }),
  applications: () => give<{ applications: Application[] }>("list_applications"),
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
  setSchedule: (s: { harness: string; days: string[]; time: string; dry_run: boolean }) => give<{ schedule: ScheduleRow }>("set_schedule", s),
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
  harness: string
  days: string[]
  time: string
  dryRun: boolean
  wrapper: string
  lastStart: { at: string; ok: boolean; exit: number; log: string } | null
}
