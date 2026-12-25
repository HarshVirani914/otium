// What the Applications page says of an application: its word in the list, its five steps, the
// sentence under them, the page's views and filters, and its headline. Holds no state and imports
// nothing, so that the tests can run it without a browser. Whether something arrived is the
// service's to decide; without proof this never says it did.

export type Standing = "needs_you" | "in_progress" | "no_proof" | "arrived" | "answered" | "over" | "skipped"
export type StepName = "found" | "written" | "sent" | "arrived" | "answered"
export interface Reached {
  done: boolean
  at: string | null
}

/** What the page's words need to know of an application; track_applications gives more. */
export interface Tracked {
  id: string
  company: string
  role: string
  status: string
  channel: "manual" | "autopilot"
  contacts: string
  notes: string
  standing: Standing
  since: string
  asked: boolean
  why: string | null
  watchedUntil: string | null
  proofLevel?: "strong" | "medium" | null
  proofBy: string | null
  reply: { class: string; from: string; receivedAt: string } | null
  due?: ("follow_up" | "deadline" | "no_reply")[]
  steps: Record<StepName, Reached>
}

const WORDS: Record<Exclude<Standing, "over">, string> = {
  needs_you: "Needs you",
  in_progress: "In progress",
  no_proof: "No proof yet",
  arrived: "Arrived",
  answered: "Answered",
  skipped: "Skipped",
}
export const wordOf = (a: Tracked): string => (a.standing === "over" ? (a.status === "Ghosted" ? "No answer" : a.status) : WORDS[a.standing])

const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" })
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" })
const dayAndYear = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" })

/** "Today 14:36", "Yesterday", "19 Dec", or with the year when it is another one. */
export function whenOf(iso: string, now: Date): string {
  const at = new Date(iso)
  const midnight = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000)
  if (days === 0) return `Today ${clock.format(at)}`
  if (days === 1) return "Yesterday"
  return (at.getFullYear() === now.getFullYear() ? day : dayAndYear).format(at)
}

/** The same inside a sentence. */
export const whenSaid = (iso: string, now: Date): string => whenOf(iso, now).replace(/^(Today|Yesterday)/, (day) => day.toLowerCase())

const STEPS: [StepName, string][] = [["found", "Found"], ["written", "Written"], ["sent", "Sent"], ["arrived", "Arrived"], ["answered", "Answered"]]

export interface ShownStep {
  name: string
  done: boolean
  /** The step the user is waited for at. */
  waits: boolean
  /** Empty for a step not reached, and for one whose time nobody recorded. */
  when: string
}

export function stepsOf(a: Tracked, now: Date): ShownStep[] {
  const waitsAt = a.standing === "needs_you" ? STEPS.findIndex(([key]) => !a.steps[key].done) : -1
  return STEPS.map(([key, name], i) => {
    const { done, at } = a.steps[key]
    return { name, done, waits: i === waitsAt, when: i === waitsAt ? "Waits for you" : done && at ? whenOf(at, now) : "" }
  })
}

const ANSWERS: Record<string, string> = { Rejected: "They said no", Interviewing: "They want to talk to you", Offer: "They made you an offer", Replied: "They wrote back" }

/** How the application stands, as a title and a sentence; null for one that waits for the user, whose box says it. */
export function noteOf(a: Tracked, now: Date): { title: string; text: string } | null {
  switch (a.standing) {
    case "needs_you":
      return null
    case "in_progress":
      return { title: "In progress", text: a.steps.sent.done ? "Otium clicked Send and has not finished with this application yet." : a.why ? `Nothing has been sent. Otium will try again: ${a.why}` : "Nothing has been sent yet." }
    case "no_proof":
      if (a.watchedUntil) return { title: "No proof yet", text: `Otium clicked Send, but the site did not confirm it. It watches your mailbox until ${whenSaid(a.watchedUntil, now)}, then asks you. It never sends the same application twice.` }
      if (a.channel === "manual") return { title: "No proof yet", text: "You applied yourself, and no confirmation mail has been seen." }
      return { title: "No proof yet", text: "This one is recorded as sent, but Otium has neither a confirmation page nor a mail for it." }
    case "arrived":
      if (a.proofBy === null || a.proofBy === "mail") return { title: "It arrived", text: "The company confirmed it by mail." }
      return { title: "It arrived", text: `The site showed its confirmation page after Send.${a.proofLevel === "medium" ? " Its wording left a little doubt, so look out for a mail too." : ""}` }
    case "answered":
      return { title: ANSWERS[a.status] ?? "They wrote back", text: a.reply ? `The mail is from ${a.reply.from}, ${whenSaid(a.reply.receivedAt, now)}. It is in your mailbox.` : "No mail is linked to this answer." }
    case "over":
      return a.status === "Ghosted" ? { title: "No answer", text: "You marked this one as never answered." } : { title: a.status, text: "You withdrew this application." }
    case "skipped":
      return { title: "Skipped", text: `${a.steps.sent.done ? "Otium had clicked Send before, so the application may have reached the company." : "Nothing was sent to this company."}${a.why ? ` The reason: ${a.why}` : ""}` }
  }
}

export const VIEWS = ["all", "needs-you", "sent", "answered"] as const
export type ApplicationsView = (typeof VIEWS)[number]

export function inView(a: Tracked, view: ApplicationsView): boolean {
  if (view === "needs-you") return a.standing === "needs_you"
  if (view === "sent") return a.standing === "arrived" || a.standing === "no_proof"
  if (view === "answered") return a.standing === "answered"
  return true
}

export const isDue = (a: Tracked): boolean => (a.due?.length ?? 0) > 0

export interface Wanted {
  text: string
  /** `asked` is one the user asked for by hand; Otium sent it all the same. */
  by: "all" | "otium" | "you" | "asked"
  /** A status, `due`, or `all`. */
  status: string
}

export function matching(a: Tracked, { text, by, status }: Wanted): boolean {
  const words = text.trim().toLowerCase()
  if (words !== "" && !`${a.company} ${a.role} ${a.notes} ${a.contacts}`.toLowerCase().includes(words)) return false
  if (by === "asked" ? !a.asked : by !== "all" && a.channel !== (by === "you" ? "manual" : "autopilot")) return false
  return status === "all" || (status === "due" ? isDue(a) : a.status === status)
}

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"]
const said = (n: number): string => NUMBERS[n] ?? n.toLocaleString("en")

/** What waits for the user first; else as the service orders them, the newest change first. */
export const inOrder = <T extends Tracked>(all: T[]): T[] => [...all.filter((a) => a.standing === "needs_you"), ...all.filter((a) => a.standing !== "needs_you")]

/** The page's title and the sentence under it. */
export function headlineOf(all: Tracked[]): { title: string; text: string } {
  const waiting = all.filter((a) => a.standing === "needs_you").length
  // One company may have answered two applications; it wrote back all the same.
  const answered = new Set(all.filter((a) => a.standing === "answered").map((a) => a.company)).size
  const out = all.filter((a) => ["arrived", "no_proof", "answered", "over"].includes(a.standing)).length
  return {
    title: waiting === 0 ? "Nothing needs you" : waiting === 1 ? "One application needs you" : `${said(waiting)} applications need you`,
    text: out === 0 ? "Nothing is out yet." : `${said(out)} ${out === 1 ? "is" : "are"} out so far.${answered > 0 ? ` ${said(answered)} ${answered === 1 ? "company has" : "companies have"} written back.` : ""}`,
  }
}

/** Whether every question has an answer; an empty one is never sent. */
export const answersReady = (questions: { question: string }[], given: Record<string, string>): boolean => questions.every((q) => (given[q.question] ?? "").trim() !== "")
