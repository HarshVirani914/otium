// The dashboard's pages and the views inside them. The address's hash names both, so a link or a
// reload keeps the place; addresses of earlier versions open the page their content moved to.

export type View = "jobs" | "applications" | "cvs" | "profile" | "autopilot" | "settings"
export type Route = { view: View; tab?: string }
export type Tab = { id: string; label: string; href: string; about: string }

/** The pages the header links to. Autopilot has its own button there. */
export const NAV: { view: View; label: string; href: string }[] = [
  { view: "jobs", label: "Jobs", href: "#jobs" },
  { view: "applications", label: "Applications", href: "#applications" },
  { view: "cvs", label: "CVs", href: "#cvs" },
  { view: "profile", label: "Profile", href: "#profile" },
  { view: "settings", label: "Settings", href: "#settings" },
  { view: "autopilot", label: "Autopilot", href: "#autopilot" },
]

const TABS: Partial<Record<View, Tab[]>> = {
  jobs: [
    { id: "list", label: "Jobs", href: "#jobs", about: "Every job found" },
    { id: "searches", label: "What you are looking for", href: "#jobs/searches", about: "Each search finds jobs on every site Otium reads, and says what happens with a match." },
    { id: "travel", label: "One at a time", href: "#jobs/travel", about: "The jobs of a search one after the other, full size" },
  ],
  applications: [
    { id: "all", label: "Everything", href: "#applications", about: "Every application, and how far it got" },
    { id: "needs-you", label: "Needs you", href: "#needs-you", about: "Applications that wait for something only you can do" },
    { id: "sent", label: "Sent", href: "#applications/sent", about: "Applications that are out and not answered yet" },
    { id: "answered", label: "Answered", href: "#applications/answered", about: "Applications the company has answered" },
  ],
  cvs: [
    { id: "base", label: "Base CVs", href: "#cvs", about: "Every CV Otium writes starts from one you have approved" },
    { id: "make", label: "Make one for a job", href: "#make-cv", about: "A CV and letter for any posting; nothing is sent" },
    { id: "models", label: "Who writes and checks", href: "#cvs/models", about: "The models that write each CV and letter, and check every claim in them" },
  ],
  profile: [
    { id: "work", label: "Work and projects", href: "#profile", about: "What you did, in your own words" },
    { id: "studies", label: "Studies and languages", href: "#profile/studies", about: "Degrees, languages, certificates and awards" },
    { id: "skills", label: "Skills", href: "#profile/skills", about: "What jobs are matched on" },
    { id: "about", label: "About you", href: "#profile/about", about: "Your name and how to reach you" },
    { id: "forms", label: "What forms ask", href: "#profile/forms", about: "What Otium answers when a form asks" },
    { id: "documents", label: "Documents", href: "#documents", about: "Files Otium may attach when a form asks for them" },
    { id: "accounts", label: "Accounts and mail", href: "#profile/accounts", about: "Your logins on company portals, and the mailbox Otium reads" },
  ],
}

/** A page's views, in order; none for a page without any. */
export const viewsOf = (view: View): Tab[] => TABS[view] ?? []

/** Where each address leads that is not a page or a settings view by that name, as page/view. */
const MOVED: Record<string, string> = {
  today: "autopilot",
  "settings/applying": "autopilot",
  "settings/limits": "autopilot",
  "settings/gate": "autopilot",
  limits: "autopilot",
  gate: "autopilot",
  "profile/searches": "jobs/searches",
  "settings/search": "jobs/searches",
  "settings/sources": "jobs/searches",
  "settings/boards": "jobs/searches",
  "settings/scoring": "jobs/searches",
  search: "jobs/searches",
  sources: "jobs/searches",
  boards: "jobs/searches",
  scoring: "jobs/searches",
  "needs-you": "applications/needs-you",
  "base-cvs": "cvs/base",
  "make-cv": "cvs/make",
  "settings/tailoring": "cvs/models",
  tailoring: "cvs/models",
  answers: "profile/forms",
  documents: "profile/documents",
  uploads: "profile/documents",
  accounts: "profile/accounts",
  mailbox: "profile/accounts",
  vault: "profile/accounts",
  "settings/accounts": "profile/accounts",
  "settings/mailbox": "profile/accounts",
  "settings/vault": "profile/accounts",
}

/** What Settings holds, by the names its views had before. */
const IN_SETTINGS = ["model", "changes", "secrets", "work", "notifications", "agents"]

const at = (view: View, tab?: string): Route => {
  const tabs = viewsOf(view)
  if (tabs.length === 0) return { view }
  return { view, tab: (tabs.find((t) => t.id === tab) ?? (tabs[0] as Tab)).id }
}

/** The route a hash names; an unknown or empty hash opens Jobs. */
export function routeFromHash(hash: string): Route {
  const id = hash.replace(/^#\/?/, "")
  // The Jobs page keeps its filters behind its name, one at a time as well.
  if (id.startsWith("jobs?")) return at("jobs")
  if (id.startsWith("jobs/travel?")) return at("jobs", "travel")
  // A notification's address names its job, which may be dealt with by the time it is opened.
  if (id.startsWith("job=")) return at("applications", "all")
  const moved = Object.hasOwn(MOVED, id) ? (MOVED[id] as string).split("/") : null
  if (moved) return at(moved[0] as View, moved[1])
  const page = NAV.find((n) => n.view === id)
  if (page) return at(page.view)
  const [view, tab] = id.split("/") as [View, string?]
  if (Object.hasOwn(TABS, view) && viewsOf(view).some((t) => t.id === tab)) return at(view, tab)
  if (id.startsWith("settings/") || IN_SETTINGS.includes(id)) return at("settings")
  return at("jobs")
}

/** The step of the guided setup a hash names, empty for the one the user stopped at; null when it names no setup. */
export const setupFromHash = (hash: string): string | null => /^#\/?setup(?:\/(.*))?$/.exec(hash)?.slice(1).map((step) => step ?? "")[0] ?? null

export type Part = "search" | "tailor" | "apply"
const PARTS: Partial<Record<View, Part>> = { jobs: "search", cvs: "tailor", applications: "apply", autopilot: "apply" }

/** The part of Otium a page belongs to and goes away with when it is switched off; null for one that always stays. */
export const partOf = (view: View): Part | null => PARTS[view] ?? null

/** The first page of the navigation that is not switched off. */
export const homeOf = (parts: Record<Part, boolean>): string =>
  (NAV.find(({ view }) => {
    const part = partOf(view)
    return part === null || parts[part]
  }) as (typeof NAV)[number]).href
