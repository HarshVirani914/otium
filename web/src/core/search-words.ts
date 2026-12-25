// What the Saved searches page says: how many jobs a search fits and what leaves the others out, and
// how a source is read. Also names the settings that are that page's. Holds no state and needs no
// browser, so that the tests can run it.

export interface SourceState {
  key: string
  system: string
  board: string
  kind: "portal" | "company_board" | "agency_search"
  state: "on" | "off" | "paused"
  why: string | null
  lastReadAt: string | null
  postings: number | null
  nextReadAt: string | null
  failures: number
  error: string | null
  foundBy: string | null
  removable: boolean
}

export interface Counted {
  open: number
  fits: number
  leftOut: { why: string; jobs: number }[]
}

/** The topics of settings that judge what is found, and those that say where and how often to look. */
export const RULE_TOPICS = ["Places and language", "Dealbreakers and match", "Scoring and selection"]
export const SOURCE_TOPICS = ["Job boards", "Company boards", "Reading limits"]

/** How many pages of each portal are read a day; the portals' other limits are about applying. */
export const PORTAL_CAPS = ["linkedin", "xing", "stepstone", "indeed"].flatMap((site) => [`pipeline.caps.${site}.views`, `pipeline.caps.${site}.searches`])

const said = (n: number): string => n.toLocaleString("en")

/** `titled` is whether the search names a title word, without which nothing can fit. */
export function countLine({ open, fits }: Counted, titled: boolean): string {
  if (!titled) return "Nothing fits until you add at least one title word"
  if (open === 0) return "No jobs found yet to count"
  return `${fits === 0 ? "None" : said(fits)} of ${said(open)} open ${open === 1 ? "job" : "jobs"} ${fits <= 1 ? "fits" : "fit"}`
}

const LEFT_OUT: Record<string, string> = {
  exclusion: "with a word you leave out",
  "job type": "of another kind",
  "work mode": "with another way of working",
  freshness: "posted too long ago",
  "study end": "running past the end of your studies",
  location: "outside the country",
  "on-site": "in a place you do not work in",
  german: "asking for more German",
  hours: "asking for more hours",
}

export const leftOutLine = (leftOut: Counted["leftOut"]): string =>
  leftOut.length === 0 ? "" : `Left out with a fitting title: ${leftOut.map(({ why, jobs }) => `${said(jobs)} ${LEFT_OUT[why] ?? `for ${why}`}`).join(", ")}.`

export type Hours = Record<SourceState["kind"], number>

const UNITS: Partial<Record<SourceState["kind"], [string, string]>> = { company_board: ["company", "companies"], agency_search: ["search", "searches"] }

/** What a row of sources says: whether they are read, how often, and what went wrong. */
export function sourceLine(sources: SourceState[], hours: Hours, byItself: boolean): string {
  const [first] = sources
  if (!first) return "Off"
  const on = sources.filter((s) => s.state === "on")
  const often = byItself ? `read every ${hours[first.kind] === 1 ? "hour" : `${hours[first.kind]} hours`}` : "read when you press Search now"
  const unit = UNITS[first.kind]
  if (!unit) {
    if (first.state === "off") return "Off"
    if (first.state === "paused") return first.why ?? "Paused"
    if (first.error) return `Last read failed: ${first.error}`
    // An agent opens a job site by itself only for Autopilot; without it no next time is given.
    if (byItself && first.nextReadAt === null) return "Read while Autopilot is on, or when you press Search now"
    return often.charAt(0).toUpperCase() + often.slice(1)
  }
  const wrong = sources.filter((s) => s.state === "paused" || (s.state === "on" && s.error !== null)).length
  const all = `${said(sources.length)} ${sources.length === 1 ? unit[0] : unit[1]}`
  if (on.length === 0 && wrong === 0) return `${all}, all switched off`
  return `${on.length < sources.length ? `${said(on.length)} of ${all}` : all}, ${often}${wrong > 0 ? `. ${said(wrong)} could not be read` : ""}`
}

/** Why the searches cannot be saved as they stand; null when they can. */
export const whyNotSaved = (searches: { name: string }[]): string | null => (searches.some((s) => s.name.trim() === "") ? "Give the new search a name, then save." : null)
