// When things happened to an application: the sort orders of the list, the week headings a
// date order is grouped under, and the timeline of one application. Owns how that is worded;
// the dates themselves come from the service.

import type { Application } from "@/core/api"

export const label = (status: string) => (status === "Interviewing" ? "Interview" : status)

export const SORTS = {
  added: "Date added",
  changed: "Last status change",
  company: "Company",
  status: "Status",
} as const
export type Sort = keyof typeof SORTS

// The order an application moves through, so that sorting by status reads as progress.
const PROGRESS = ["Offer", "Interviewing", "Replied", "Submitted", "Applied", "Ghosted", "Rejected", "Withdrawn"]

const dateOf = (a: Application, sort: Sort): string | null => (sort === "added" ? a.addedAt : sort === "changed" ? (a.statusAt ?? a.addedAt) : null)

/** Newest first for the dates, A to Z for company, furthest along first for status; `reversed` turns it round. */
export function sortApplications(rows: Application[], sort: Sort, reversed: boolean): Application[] {
  const newest = (a: Application, b: Application) => b.addedAt.localeCompare(a.addedAt)
  const sorted = [...rows].sort((a, b) => {
    if (sort === "company") return a.company.localeCompare(b.company) || newest(a, b)
    if (sort === "status") return PROGRESS.indexOf(a.status) - PROGRESS.indexOf(b.status) || newest(a, b)
    return (dateOf(b, sort) as string).localeCompare(dateOf(a, sort) as string) || newest(a, b)
  })
  return reversed ? sorted.reverse() : sorted
}

const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" })
const long = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" })

/** A day as "2 Dec", with the year when it is not this one. */
export function day(at: string): string {
  const date = new Date(at)
  return (date.getFullYear() === new Date().getFullYear() ? short : long).format(date)
}

const monday = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7))

/** The week a row falls in under a date order, or null under an order that has no weeks. */
export function weekOf(a: Application, sort: Sort): string | null {
  const at = dateOf(a, sort)
  if (at === null) return null
  const start = monday(new Date(at))
  const weeks = Math.round((monday(new Date()).getTime() - start.getTime()) / (7 * 86_400_000))
  return weeks === 0 ? "This week" : weeks === 1 ? "Last week" : `Week of ${day(start.toISOString())}`
}

/** Sent, answered and last changed, one line each, leaving out what says nothing new. */
export function Milestones({ application: a }: { application: Application }) {
  const lines = [`Sent ${day(a.appliedAt ?? a.addedAt)}`]
  if (a.repliedAt) lines.push(`Replied ${day(a.repliedAt)}`)
  if (a.statusAt && a.statusAt !== a.appliedAt && a.statusAt !== a.repliedAt) lines.push(`${label(a.status)} ${day(a.statusAt)}`)
  return <span className="whitespace-pre-line font-mono text-xs text-muted-foreground">{lines.join("\n")}</span>
}

export function Timeline({ application }: { application: Application }) {
  return (
    <section aria-label="Timeline" className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Timeline</h3>
      <ol className="flex flex-col gap-2 border-l pl-4">
        {(application.history ?? []).map((h, i) => (
          <li key={`${h.at} ${i}`} className="flex items-baseline justify-between gap-3 text-sm">
            <span>{label(h.status)}</span>
            <time dateTime={h.at} className="font-mono text-xs text-muted-foreground">{long.format(new Date(h.at))}</time>
          </li>
        ))}
      </ol>
    </section>
  )
}
