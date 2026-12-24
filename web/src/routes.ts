// The dashboard's pages, and the views inside Profile and Settings. The address's hash names
// both, so a link or a reload keeps the place; earlier addresses still lead somewhere sensible.

export type Route = { id: string; view: "today" | "jobs" | "make-cv" | "needs-you" | "applications" | "profile" | "settings"; tab?: string; label: string }

export const ROUTES: Route[] = [
  { id: "today", view: "today", label: "Today" },
  { id: "jobs", view: "jobs", label: "Jobs" },
  { id: "make-cv", view: "make-cv", label: "Make a CV" },
  { id: "needs-you", view: "needs-you", label: "Needs you" },
  { id: "applications", view: "applications", label: "Applications" },
  { id: "profile", view: "profile", label: "Profile" },
  { id: "settings", view: "settings", label: "Settings" },
]

export const PROFILE_TABS = [
  { id: "about", label: "About you", href: "#profile" },
  { id: "base-cvs", label: "CVs", href: "#base-cvs" },
  { id: "answers", label: "Answers", href: "#answers" },
  { id: "documents", label: "Documents", href: "#documents" },
]

/** The settings views, in order; the hash is `settings/<id>`. */
export const SETTINGS_SECTIONS = [
  { id: "search", label: "Search", about: "Which jobs to look for, and what rules one out" },
  { id: "sources", label: "Job sources", about: "Where jobs are read from" },
  { id: "applying", label: "Applying", about: "How many, how CVs and letters are written, and who does the work" },
  { id: "accounts", label: "Accounts", about: "Your mailbox, portal logins and keys" },
  { id: "advanced", label: "Advanced", about: "Rarely needed: the model, scoring, limits and the change history" },
].map((s) => ({ ...s, href: `#settings/${s.id}` }))

// Addresses that were pages or sections of their own before.
const SETTINGS_ALIASES: Record<string, string> = {
  boards: "sources", limits: "advanced", scoring: "advanced", model: "advanced", changes: "advanced",
  gate: "applying", work: "applying", notifications: "applying", tailoring: "applying", agents: "applying",
  mailbox: "accounts", vault: "accounts", secrets: "accounts",
}
const PROFILE_ALIASES: Record<string, string> = { profile: "about", "base-cvs": "base-cvs", answers: "answers", documents: "documents", uploads: "documents" }

/** The route a hash names; an unknown or empty hash opens Today. */
export function routeFromHash(hash: string): Route {
  const id = hash.replace(/^#\/?/, "")
  // The Jobs page keeps its filters behind its name.
  if (id.startsWith("jobs?")) return ROUTES.find((r) => r.id === "jobs")!
  if (id.startsWith("job=")) return ROUTES.find((r) => r.id === "needs-you")!
  const profile = PROFILE_ALIASES[id]
  if (profile) return { ...ROUTES.find((r) => r.id === "profile")!, tab: profile }
  const name = id.startsWith("settings/") ? id.slice("settings/".length) : id
  const section = SETTINGS_ALIASES[name] ?? name
  const known = SETTINGS_SECTIONS.some((x) => x.id === section)
  if (known || id === "settings" || id.startsWith("settings/")) return { ...ROUTES.find((r) => r.id === "settings")!, tab: known ? section : "search" }
  return ROUTES.find((r) => r.id === id) ?? ROUTES[0]!
}
