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
    { id: "about", label: "About you", href: "#profile", about: "Every CV and cover letter is written from this" },
    { id: "answers", label: "Answers", href: "#answers", about: "What Otium answers when a form asks" },
    { id: "documents", label: "Documents", href: "#documents", about: "Files Otium may attach when a form asks for them" },
  ],
  settings: [
    { id: "search", label: "Search", href: "#settings/search", about: "Which jobs to look for, and what rules one out" },
    { id: "sources", label: "Job sources", href: "#settings/sources", about: "Where jobs are read from" },
    { id: "applying", label: "Applying", href: "#settings/applying", about: "How many, when you hear of it, and who does the work" },
    { id: "accounts", label: "Accounts", href: "#settings/accounts", about: "Your mailbox, portal logins and keys" },
    { id: "advanced", label: "Advanced", href: "#settings/advanced", about: "Rarely needed: the model, scoring, limits and the change history" },
  ],
}

/** A page's views, in order; none for a page without any. */
export const viewsOf = (view: View): Tab[] => TABS[view] ?? []

/** Where each address leads that is not a page or a settings view by that name, as page/view. */
const MOVED: Record<string, string> = {
  today: "autopilot",
  "needs-you": "applications/needs-you",
  "applications/sent": "applications/sent",
  "applications/answered": "applications/answered",
  "base-cvs": "cvs/base",
  "make-cv": "cvs/make",
  "cvs/models": "cvs/models",
  "settings/tailoring": "cvs/models",
  tailoring: "cvs/models",
  answers: "profile/answers",
  documents: "profile/documents",
  uploads: "profile/documents",
}

/** Settings views by the names they had before. */
const SETTINGS: Record<string, string> = {
  boards: "sources", limits: "advanced", scoring: "advanced", model: "advanced", changes: "advanced",
  gate: "applying", work: "applying", notifications: "applying", agents: "applying",
  mailbox: "accounts", vault: "accounts", secrets: "accounts",
}

const at = (view: View, tab?: string): Route => {
  const tabs = viewsOf(view)
  if (tabs.length === 0) return { view }
  return { view, tab: (tabs.find((t) => t.id === tab) ?? (tabs[0] as Tab)).id }
}

/** The route a hash names; an unknown or empty hash opens Jobs. */
export function routeFromHash(hash: string): Route {
  const id = hash.replace(/^#\/?/, "")
  // The Jobs page keeps its filters behind its name.
  if (id.startsWith("jobs?")) return at("jobs")
  // A notification's address names its job, which may be dealt with by the time it is opened.
  if (id.startsWith("job=")) return at("applications", "all")
  const moved = Object.hasOwn(MOVED, id) ? (MOVED[id] as string).split("/") : null
  if (moved) return at(moved[0] as View, moved[1])
  const page = NAV.find((n) => n.view === id)
  if (page) return at(page.view)
  const name = id.replace(/^settings\//, "")
  const section = Object.hasOwn(SETTINGS, name) ? SETTINGS[name] : name
  if (id.startsWith("settings/") || viewsOf("settings").some((t) => t.id === section)) return at("settings", section)
  return at("jobs")
}
