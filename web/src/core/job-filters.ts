// The Jobs page's address: the filters, the page and the open job, written after `#jobs?`. Owns how
// they are written and read back, so that a search can be reopened and Back undoes a filter. Imports
// nothing, so that the tests can run it without a browser.

export type OpenFact = "levels" | "work_modes" | "languages" | "german_max" | "salary"

/** The filters of `search_jobs`, named as the command names them. */
export type JobFilters = {
  text?: string
  search?: string
  sources?: string[]
  company?: string
  place?: string
  work_modes?: string[]
  kinds?: string[]
  levels?: string[]
  posted_within_days?: number
  languages?: string[]
  german_max?: string
  salary?: { from: number; period: string; currency?: string }
  applied?: boolean
  hidden?: boolean
  include_unknown?: string[]
}

export type JobView = { filters: JobFilters; page: number; job: string | null }

const WORDS = ["text", "search", "company", "place", "german_max"] as const
const LISTS = ["sources", "work_modes", "kinds", "levels", "languages", "include_unknown"] as const

const whole = (value: string | null): number | null => (value !== null && /^[1-9]\d*$/.test(value) ? Number(value) : null)

/** What an address asks for; a part that says nothing usable is left out. */
export function viewOf(hash: string): JobView {
  const q = new URLSearchParams(hash.split("?").slice(1).join("?"))
  const filters: JobFilters = {}
  for (const key of WORDS) {
    const value = q.get(key)?.trim()
    if (value) filters[key] = value
  }
  for (const key of LISTS) {
    const values = (q.get(key) ?? "").split(",").filter(Boolean)
    if (values.length > 0) filters[key] = values
  }
  const days = whole(q.get("posted_within_days"))
  if (days) filters.posted_within_days = days
  const [, from, period, currency] = /^([1-9]\d*)-([a-z]+)(?:-([A-Z]{3}))?$/.exec(q.get("salary") ?? "") ?? []
  if (from && period) filters.salary = { from: Number(from), period, ...(currency ? { currency } : {}) }
  const applied = q.get("applied")
  if (applied === "yes" || applied === "no") filters.applied = applied === "yes"
  if (q.get("hidden") === "yes") filters.hidden = true
  return { filters, page: whole(q.get("page")) ?? 1, job: q.get("job") || null }
}

export function addressOf({ filters: f, page, job }: JobView): string {
  const q = new URLSearchParams()
  for (const key of WORDS) if (f[key]) q.set(key, f[key])
  for (const key of LISTS) if (f[key]?.length) q.set(key, f[key].join(","))
  if (f.posted_within_days) q.set("posted_within_days", String(f.posted_within_days))
  if (f.salary) q.set("salary", [f.salary.from, f.salary.period, ...(f.salary.currency ? [f.salary.currency] : [])].join("-"))
  if (f.applied !== undefined) q.set("applied", f.applied ? "yes" : "no")
  if (f.hidden) q.set("hidden", "yes")
  if (page > 1) q.set("page", String(page))
  if (job) q.set("job", job)
  // A comma is legal in an address and reads better than %2C.
  const query = q.toString().replaceAll("%2C", ",")
  return query ? `#jobs?${query}` : "#jobs"
}

/** The same view with its jobs one at a time. */
export const travelOf = (view: JobView): string => addressOf(view).replace("#jobs", "#jobs/travel")

const isSet = (value: unknown): boolean => value !== undefined && value !== "" && value !== false && !(Array.isArray(value) && value.length === 0)

/** The view after a change of its filters: on the first page, with no job open. `false` counts as a choice only for `applied`. */
export function changed(view: JobView, changes: { [K in keyof JobFilters]?: JobFilters[K] | undefined }): JobView {
  const next = Object.fromEntries(Object.entries({ ...view.filters, ...changes }).filter(([key, value]) => isSet(value) || (key === "applied" && value === false))) as JobFilters
  const unstated = next.include_unknown?.filter((fact) => fact in next)
  delete next.include_unknown
  return { filters: { ...next, ...(unstated?.length ? { include_unknown: unstated } : {}) }, page: 1, job: null }
}

/** How many filters are on, not counting what is said of unstated facts. */
export const filterCount = (filters: JobFilters): number => Object.keys(filters).filter((key) => key !== "include_unknown").length
