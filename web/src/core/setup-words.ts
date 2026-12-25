// What the guided setup says and shows: each step's question, the way through them, how high the sun
// stands, and what a step's answers put into the profile. Holds no state and needs no browser, so
// that the tests can run it. Which steps there are and what they lack is the service's.

export type SetupStep = "look" | "writer" | "cv" | "base" | "answers" | "mail" | "browser"
export type Place = "choose" | SetupStep | "ready"

export interface Lack {
  what: string
  fix: string
  step: SetupStep | null
}

/** The setup as the service tells it. */
export interface Setup {
  needed: boolean
  at: Place
  later: SetupStep[]
  steps: { step: SetupStep; lacks: Lack[] }[]
  other: Lack[]
}

export const TITLES: Record<Exclude<Place, "ready">, string> = {
  choose: "How much should Otium do for you?",
  look: "What are you looking for?",
  writer: "Who writes, and who checks?",
  cv: "Bring the CV you have",
  base: "Read your first CV",
  answers: "What every form asks",
  mail: "Where should replies go?",
  browser: "Who fills in the forms?",
}

/** Each step in a few words, for a list of those left. */
export const SHORT: Record<SetupStep, string> = {
  look: "What you are looking for",
  writer: "Who writes and checks",
  cv: "Your CV",
  base: "Your first base CV",
  answers: "What forms ask",
  mail: "Your mailbox",
  browser: "Browser and agent",
}

const way = (steps: SetupStep[]): Place[] => ["choose", ...steps, "ready"]
export const after = (at: Place, steps: SetupStep[]): Place => way(steps)[way(steps).indexOf(at) + 1] ?? "ready"
export const before = (at: Place, steps: SetupStep[]): Place => way(steps)[way(steps).indexOf(at) - 1] ?? "choose"

export function whereLine(at: Place, steps: SetupStep[]): string {
  if (at === "choose") return ""
  return at === "ready" ? "Done" : `Step ${steps.indexOf(at) + 1} of ${steps.length}`
}

/** A dot for each step: done, the one that is open, or still open or left for later. */
export function dotsOf(at: Place, steps: SetupStep[], open: SetupStep[]): ("done" | "now" | "open")[] {
  const here = way(steps).indexOf(at) - 1
  return steps.map((step, i) => (i === here ? "now" : i < here && !open.includes(step) ? "done" : "open"))
}

/** How far the sun is up, from 0 to 1; before the first step it answers to how many parts are picked. */
export function sunAt(at: Place, steps: SetupStep[], picked: number): number {
  if (at === "choose") return picked * 0.05
  if (at === "ready") return 1
  return 0.2 + (0.8 * (steps.indexOf(at) + 1)) / (steps.length + 1)
}

/** The sky, its lowest band and the water, from night to day. */
const SKIES = [
  { sky: "#0b1230", low: "#142350", sea: "#060a1a" },
  { sky: "#33276f", low: "#7b3a8c", sea: "#1a1244" },
  { sky: "#7b3a8c", low: "#f0899a", sea: "#33276f" },
  { sky: "#ffc83d", low: "#ffe08a", sea: "#2563eb" },
  { sky: "#6fc3ff", low: "#c8e9ff", sea: "#0b3f9e" },
] as const
export const skyAt = (sun: number): (typeof SKIES)[number] => SKIES[Math.round(sun * (SKIES.length - 1))] ?? SKIES[0]

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()
const has = (list: string[], value: string): boolean => list.some((v) => same(v, value))

/** The search with these job titles: asked for on the job sites and matched on, beside any word the user added. */
export function withTitles<S extends { name: string; queries: string[]; keywords: string[] }>(search: S, titles: string[]): S {
  const kept = search.keywords.filter((k) => has(titles, k) || !has(search.queries, k))
  const named = search.name !== "" && !same(search.name, search.queries[0] ?? "")
  return { ...search, name: named ? search.name : (titles[0] ?? "").slice(0, 80), queries: titles, keywords: [...kept, ...titles.filter((t) => !has(kept, t))] }
}

type Entry = { title: string }
type Doubted<T> = { entry: T; doubts: string[] }
type Language = { name: string; level: string }
type Contact = { name: string; city: string; email: string; phone: string; linkedin: string; github: string }

/** What was read out of a CV; `doubts` say what of an entry does not stand in the file. */
export interface ReadCv<W = Entry, P = Entry, E = object, C = { name: string }> {
  about: Contact
  experience: Doubted<W>[]
  projects: Doubted<P>[]
  education: Doubted<E>[]
  skills: string[]
  languages: Language[]
  certifications: Doubted<C>[]
  left_out: string[]
}

const SECTIONS = ["experience", "projects", "education", "certifications"] as const

/** What is ticked when the CV has just been read: everything the file bears out. */
export function tickedAtFirst(read: ReadCv): Set<string> {
  return new Set([
    ...SECTIONS.flatMap((s) => read[s].flatMap(({ doubts }, i) => (doubts.length === 0 ? [`${s} ${i}`] : []))),
    ...read.skills.map((s) => `skill ${s}`),
    ...read.languages.map((_, i) => `language ${i}`),
  ])
}

type Filled<W, P, E, C> = { about: Contact; experience: W[]; projects: P[]; education: E[]; certifications: C[]; skills: string[]; languages: Language[] }

/** What makes two entries the same one. */
const keyOf = (entry: object): string => {
  const e = entry as Partial<Record<"title" | "company" | "degree" | "school" | "name", string>>
  return [e.title, e.company, e.degree, e.school, e.name].map((v) => (v ?? "").trim().toLowerCase()).join("|")
}

/** The profile with what is ticked added to it. What it already says is neither replaced nor doubled. */
export function withRead<W extends object, P extends object, E extends object, C extends object, T extends Filled<W, P, E, C>>(profile: T, read: ReadCv<W, P, E, C>, ticked: ReadonlySet<string>): T {
  const add = <X extends object>(kept: X[], section: (typeof SECTIONS)[number], found: Doubted<X>[]): X[] => [
    ...kept,
    ...found.filter(({ entry }, i) => ticked.has(`${section} ${i}`) && !kept.some((k) => keyOf(k) === keyOf(entry))).map(({ entry }) => entry),
  ]
  const about = { ...profile.about }
  for (const field of Object.keys(read.about) as (keyof Contact)[]) if (about[field].trim() === "") about[field] = read.about[field]
  return {
    ...profile,
    about,
    experience: add(profile.experience, "experience", read.experience),
    projects: add(profile.projects, "projects", read.projects),
    education: add(profile.education, "education", read.education),
    certifications: add(profile.certifications, "certifications", read.certifications),
    skills: [...profile.skills, ...read.skills.filter((s) => ticked.has(`skill ${s}`) && !has(profile.skills, s))],
    languages: [...profile.languages, ...read.languages.filter((l, i) => ticked.has(`language ${i}`) && !profile.languages.some((k) => same(k.name, l.name)))],
  }
}

const NEEDS_ONE_FOR_APPS = "It needs an app password, which you make in your account's security settings. Your usual password does not work here."
const SWITCH_ON = "Allow IMAP in your mail settings there first."
/** The servers of common mailboxes, and what each wants before it lets a program read. */
const MAIL: [domains: string[], server: string, hint: string][] = [
  [["gmail.com", "googlemail.com"], "imap.gmail.com", NEEDS_ONE_FOR_APPS],
  [["icloud.com", "me.com", "mac.com"], "imap.mail.me.com", NEEDS_ONE_FOR_APPS],
  [["yahoo.com", "yahoo.de"], "imap.mail.yahoo.com", NEEDS_ONE_FOR_APPS],
  [["gmx.de", "gmx.net", "gmx.at", "gmx.ch"], "imap.gmx.net", SWITCH_ON],
  [["web.de"], "imap.web.de", SWITCH_ON],
  [["outlook.com", "outlook.de", "hotmail.com", "hotmail.de", "live.com", "live.de"], "", "Microsoft does not let a program sign in to this mailbox with a password. Use another address for applications."],
]
const mailOf = (address: string) => MAIL.find(([domains]) => domains.includes(address.trim().toLowerCase().split("@")[1] ?? ""))

/** The mail server of an address; empty when it has to be asked for. */
export const mailServer = (address: string): string => mailOf(address)?.[1] ?? ""
export const mailHint = (address: string): string => mailOf(address)?.[2] ?? ""

/** The kinds of job a pay is kept for, by the kinds the searches ask for; full-time where they do not say. */
const PAY: Record<string, string> = { "full-time": "full_time", "working-student": "werkstudent", internship: "internship" }
export function payKinds(searches: { enabled: boolean; jobTypes: string[] }[]): string[] {
  const asked = new Set(searches.filter((s) => s.enabled).flatMap((s) => s.jobTypes.map((k) => PAY[k])))
  const kinds = Object.values(PAY).filter((k) => asked.has(k))
  return kinds.length > 0 ? kinds : ["full_time"]
}

/** The searches with one that applies: where all only show their jobs, the first plain one does both from now on. */
export function withApplying<S extends { enabled: boolean; mode: string; filters?: unknown }>(searches: S[]): S[] {
  if (searches.some((s) => s.enabled && s.mode === "show-and-apply")) return searches
  const first = searches.findIndex((s) => s.enabled && !s.filters)
  return searches.map((s, i) => (i === first ? { ...s, mode: "show-and-apply" } : s))
}

/** What Autopilot needs of the profile before it can compare jobs, in words for the user, and where to give it; null when it is all there. */
export function autopilotLacks(p: { skills: string[]; availability: { noticeDays: number | null }; searches: { enabled: boolean; filters?: unknown }[] }): { text: string; href: string } | null {
  if (!p.searches.some((s) => s.enabled && !s.filters)) return { text: "Autopilot needs a saved search.", href: "#setup/look" }
  if (p.skills.length === 0) return { text: "Autopilot compares each job with your skills, and your profile names none yet.", href: "#profile/skills" }
  return p.availability.noticeDays === null ? { text: "Autopilot needs to know how soon you can start.", href: "#setup/answers" } : null
}

const ROLES = ["models.writer", "models.writer_model", "models.judge", "models.judge_model", "models.mail", "models.mail_model"] as const
export type Models = Record<(typeof ROLES)[number], string>
/** Both parts on Claude Code. The checker is the stronger one: a claim it misses goes out in the user's name. */
const ON_CLAUDE: Models = { "models.writer": "claude", "models.writer_model": "sonnet", "models.judge": "claude", "models.judge_model": "opus", "models.mail": "claude", "models.mail_model": "" }
const ON_THIS_MAC: Models = { "models.writer": "local", "models.writer_model": "", "models.judge": "local", "models.judge_model": "", "models.mail": "local", "models.mail_model": "" }

/** Who writes, checks and reads mail after the user chose one program for all of it. */
export const modelsOf = (program: "claude" | "local"): Models => (program === "claude" ? ON_CLAUDE : ON_THIS_MAC)

/**
 * The models as saved, for the setup to show. A role on the model endpoint while no endpoint is set
 * was never chosen and can never answer, so all of them follow the writer's program instead.
 */
export function modelsAtFirst(values: ReadonlyMap<string, unknown>): Models {
  const saved = Object.fromEntries(ROLES.map((k) => [k, String(values.get(k) ?? "")])) as Models
  const nowhere = !values.get("model.api") && (saved["models.writer"] === "lisa" || saved["models.judge"] === "lisa")
  if (nowhere) return modelsOf(saved["models.writer"] === "local" ? "local" : "claude")
  // An empty name is the program's own default; it is shown by its name.
  const named = (role: "models.writer" | "models.judge", usual: string) => saved[`${role}_model`] || (saved[role] === "claude" ? usual : "")
  return { ...saved, "models.writer_model": named("models.writer", "sonnet"), "models.judge_model": named("models.judge", "opus") }
}

type Standing = Pick<Setup, "steps" | "later" | "other">

/** The steps with something still to do: what the service says is lacking, and mail, which it can do without, when it was left. */
export const openSteps = ({ steps, later }: Standing): SetupStep[] => steps.filter((s) => s.lacks.length > 0 || (s.step === "mail" && later.includes("mail"))).map((s) => s.step)

export function readyWords(s: Standing): { title: string; text: string } {
  const open = openSteps(s).length
  if (open > 0) return { title: "Almost there.", text: `${open} ${open === 1 ? "step is" : "steps are"} left. You can finish ${open === 1 ? "it" : "them"} now or later.` }
  if (s.other.length > 0) return { title: "Almost there.", text: "Your answers are in. One more thing is missing on this Mac." }
  return { title: "The sun is up.", text: "Everything is in place." }
}
