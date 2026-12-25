// What the Autopilot and Settings pages say: which way of working is chosen, what it does now, how
// many waiting jobs match well enough, and which limits each page has. Uses nothing of the browser,
// so that it can be tested.

/** Autopilot as the service tells it. */
export interface Autopilot {
  on: boolean
  practice: boolean
  answered: boolean
  now: boolean
  /** Which of the things Otium does are switched on. */
  parts: { search: boolean; tailor: boolean; apply: boolean }
  waits: string | null
  /** `used` counts what was sent and what is unfinished, which holds its place. */
  daily: { limit: number; used: number; sent: number }
  /** When each application of the last 24 hours was sent, those asked for by hand too. */
  sent: string[]
  shares: { search: string; name: string; share: number | null; used: number }[]
  /** The agents at work now; job is null for one reading a portal, which `about` then names. */
  agents: { agent: string; doing: string; job: string | null; about: string }[]
  lastAgentCall: string | null
  jobs: { id: string; company: string; title: string; search: string | null; state: string; score: number | null; takenAt: string; rehearsed: boolean }[]
}

export type Mode = "off" | "practise" | "send"
export type Parts = Autopilot["parts"]

export const MODES: { value: Mode; label: string; about: string }[] = [
  { value: "off", label: "Only when I ask", about: "You press Apply on a job. Otium does that one." },
  { value: "practise", label: "Practise first", about: "It fills in everything and stops before Send, so you can look." },
  { value: "send", label: "Send by itself", about: "Best matches first. It asks you only when it cannot go on." },
]

/** The way of working that is chosen; empty until the user has chosen one. */
export const modeOf = (a: Pick<Autopilot, "on" | "practice" | "answered">): Mode | "" => (!a.answered ? "" : !a.on ? "off" : a.practice ? "practise" : "send")

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label) => ({ value: label.toLowerCase(), label }))

/** The page's headline and the line under it. */
export function headlineOf(a: Autopilot): { title: string; text: string } {
  const { limit } = a.daily
  const mode = modeOf(a)
  if (mode === "") return { title: "Should Otium apply by itself?", text: "Choose how it works. You can change it here at any time." }
  if (mode === "off") return { title: "You decide, job by job", text: a.now ? "It is applying to the good jobs once, because you asked." : "Nothing goes out unless you ask for it." }
  if (mode === "practise") return { title: "Practising, nothing goes out", text: "Switch it to sending when you like what you see." }
  return { title: `Up to ${limit} a day, by itself`, text: `${dailyLine(a.daily)} You can stop it at any moment.` }
}

/** What the panel in the Mac's menu bar says first; `resting` when nothing goes out by itself. */
export function panelOf(a: Autopilot | null, waiting: number, unreachable: boolean): { title: string; text: string; resting: boolean } {
  if (unreachable) return { title: "Not answering", text: "Otium does not answer right now.", resting: true }
  if (a === null) return { title: "Otium", text: "One moment.", resting: true }
  const needs = waiting === 0 ? "" : waiting === 1 ? " One job needs you." : ` ${waiting} jobs need you.`
  const mode = modeOf(a)
  if (mode === "") return { title: "You decide, job by job", text: `Autopilot is not set up.${needs}`, resting: true }
  if (mode === "off") return { title: a.now ? "Applying once" : "Paused until you say so", text: `${a.now ? "It stops when the good jobs are done." : a.parts.search ? "It goes on finding jobs, but sends nothing." : "Nothing is sent."}${needs}`, resting: !a.now }
  if (a.waits) return { title: "Waiting", text: `${a.waits}${needs}`, resting: false }
  if (mode === "practise") return { title: "Practising", text: `Nothing is sent.${needs}`, resting: false }
  const { limit, sent, used } = a.daily
  const left = Math.max(0, limit - used)
  return { title: left === 0 ? `${sent} out, done for now` : `${sent} out, ${left} to go`, text: `Autopilot is on.${needs}`, resting: false }
}

/** How the daily number stands: what went out, and what holds a place without having gone out. */
export function dailyLine({ limit, used, sent }: Autopilot["daily"]): string {
  const held = used - sent
  return `${sent} of ${limit} sent in the last 24 hours.${held > 0 ? ` ${held} unfinished ${held === 1 ? "job holds a place" : "jobs hold places"} too.` : ""}`
}

/** What Autopilot does at this moment; why it waits is said as the service says it. */
export function nowLine(a: Autopilot): { words: string; tone: "working" | "waiting" | "quiet" } {
  if (!a.on && !a.now) return { words: a.parts.search ? "Resting. Otium goes on finding jobs for your list." : "Resting.", tone: "quiet" }
  if (a.waits) return { words: a.waits, tone: "waiting" }
  if (a.practice) return { words: "Practising on the best matches. Nothing is sent.", tone: "working" }
  return { words: a.on ? "Applying to good new jobs as they appear." : "Applying to the good jobs found so far, then it stops.", tone: "working" }
}

/** How many of the waiting jobs match at least this well, a share from 0 to 1. */
export function matchLine(scores: number[], least: number): string {
  if (scores.length === 0) return "No job is waiting right now."
  const n = scores.filter((s) => s >= least).length
  if (n === scores.length && n > 1) return `All ${n} waiting jobs match that well.`
  return `${n} of the ${scores.length} waiting ${scores.length === 1 ? "job matches" : "jobs match"} that well.`
}

export const percent = (share: number): string => `${Math.round(share * 100)}%`

export function partsLine(parts: Parts): string {
  const on = Object.values(parts).filter(Boolean).length
  if (on === 3) return "All three work together."
  return on === 0 ? "Otium is resting. Nothing is deleted." : "What is off disappears from the app. Nothing is deleted. Autopilot needs all three."
}

/** Whether switching this part on lets applications go out that wait for it now. */
export const letsOut = (part: keyof Parts, a: Pick<Autopilot, "on" | "now" | "practice" | "parts">): boolean =>
  part === "apply" || ((a.on || a.now) && !a.practice && Object.entries(a.parts).every(([p, on]) => on || p === part))

// The settings each page draws as a plain form; each has one home.
export const AUTOPILOT_LIMITS = [
  "pipeline.autopilot.at_a_time", "pipeline.autopilot.evening_hour",
  "pipeline.caps.linkedin.applications", "pipeline.caps.xing.applications", "pipeline.caps.stepstone.applications", "pipeline.caps.indeed.applications",
  "pipeline.pacing.min_gap_seconds", "pipeline.pacing.max_gap_seconds",
]
export const FOLLOWING_UP = ["pipeline.tracker.follow_up_days", "pipeline.unconfirmed.recheck_minutes", "pipeline.unconfirmed.window_hours"]
export const MAILBOX = ["models.mail", "models.mail_model", "health.mail_quiet_hours"]
export const KEPT_FOR_YOU = ["pipeline.personal.withheld"]
export const AGENT = ["agent.kind", "agent.model", "agent.effort", "agent.command", "agent.start", "agent.wake_minutes", "agent.cooldown_minutes"]
export const TIME_ZONE = ["pipeline.timezone"]
