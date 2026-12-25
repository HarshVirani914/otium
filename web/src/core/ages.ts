// When a job was posted or found, as the Jobs page writes it. Imports nothing, so that the tests can
// run it without a browser.

const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" })
export const dayOf = (iso: string): string => date.format(new Date(iso))

/** How long ago it was posted, or when Otium first found it if the posting does not say. */
export function agoOf(job: { postedAt: string | null; firstSeen: string }, now: Date): string {
  const at = new Date(job.postedAt ?? job.firstSeen)
  const midnight = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.max(0, Math.round((midnight(now) - midnight(at)) / 86_400_000))
  return `${job.postedAt ? "posted" : "found"} ${days === 0 ? "today" : days === 1 ? "yesterday" : days < 14 ? `${days} days ago` : dayOf(at.toISOString())}`
}
