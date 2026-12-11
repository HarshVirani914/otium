// The dashboard's pages as the sidebar shows them. The address's hash is a route id, so a
// link or a reload keeps the page. One route is one screen: no page splits itself into tabs.

export type Route = { id: string; view: "workflow" | "needs-you" | "sources" | "applications" | "profile" | "answers" | "uploads" | "agents" | "settings"; tab?: string; label: string; group: string }

export const ROUTES: Route[] = [
  { id: "workflow", view: "workflow", label: "Live run", group: "Work" },
  { id: "needs-you", view: "needs-you", label: "Needs you", group: "Work" },
  { id: "applications", view: "applications", label: "Applications", group: "Work" },
  { id: "profile", view: "profile", label: "Profile", group: "About you" },
  { id: "answers", view: "answers", label: "Answers", group: "About you" },
  { id: "uploads", view: "uploads", label: "Documents", group: "About you" },
  { id: "sources", view: "sources", label: "Sources", group: "Setup" },
  { id: "agents", view: "agents", label: "Agents", group: "Setup" },
  { id: "settings", view: "settings", label: "Settings", group: "Setup" },
]

/** The settings sections, in the order the settings page lists them; the hash is `settings/<id>`. */
export const SETTINGS_SECTIONS: { id: string; label: string; about: string; topics?: string[] }[] = [
  { id: "search", label: "What to look for", about: "Titles, places and the German level a posting may ask for", topics: ["What to look for", "Places and language"] },
  { id: "boards", label: "Job boards", about: "Which boards the browser reads, the searches on each, and the company boards", topics: ["Job boards", "Company boards"] },
  { id: "scoring", label: "Scoring", about: "What rejects a job, how jobs are scored and chosen, and how fast the boards are read", topics: ["Dealbreakers and match", "Scoring and selection", "Discovery limits"] },
  { id: "gate", label: "Gate", about: "What goes out without asking, what waits for your yes and what you keep for yourself", topics: ["Gate"] },
  { id: "work", label: "A run", about: "Search rounds, the time zone, daily caps and pacing", topics: ["A run", "Caps and pacing"] },
  { id: "notifications", label: "Notifications", about: "Silent mode and quiet hours", topics: ["Notifications"] },
  { id: "model", label: "Model", about: "The endpoint, the models and the key" },
  { id: "tailoring", label: "Tailoring", about: "The model that writes each CV and cover letter, and the one that checks it", topics: ["Tailoring"] },
  { id: "mailbox", label: "Mailbox", about: "The address portal accounts use" },
  { id: "vault", label: "Portal accounts", about: "The logins kept for job portals" },
  { id: "secrets", label: "Keys and passwords", about: "What is stored in your Keychain: shown only as stored or missing" },
  { id: "changes", label: "Changes", about: "Who changed which setting, and when" },
]

// The earlier page-per-topic hashes lead to their section of the one settings page.
const SECTION_ALIASES: Record<string, string> = { limits: "boards", settings: "search" }

/** The route a hash names; an unknown or empty hash opens the workflow, the home. */
export function routeFromHash(hash: string): Route {
  const id = hash.replace(/^#\/?/, "")
  if (id.startsWith("job=")) return ROUTES.find((r) => r.id === "needs-you")!
  const settings = ROUTES.find((r) => r.id === "settings")!
  const section = id.startsWith("settings/") ? id.slice("settings/".length) : (SECTION_ALIASES[id] ?? id)
  if (id === "settings" || id.startsWith("settings/") || SECTION_ALIASES[id] !== undefined || SETTINGS_SECTIONS.some((x) => x.id === id)) {
    return { ...settings, tab: SETTINGS_SECTIONS.some((x) => x.id === section) ? section : "search" }
  }
  return ROUTES.find((r) => r.id === id) ?? ROUTES[0]!
}
