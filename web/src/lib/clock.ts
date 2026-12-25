// When something happened, as short as it can be without being mistaken. Needs no browser, so that
// the tests can run it.

const WEEKDAY_FOR_MS = 6 * 24 * 60 * 60_000

/** "23:04" today, "Mon 23:04" within six days, and the date before that, when a weekday would be read as the last one. */
export function clock(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return ""
  const d = new Date(iso)
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  if (d.toDateString() === now.toDateString()) return time
  const near = Math.abs(now.getTime() - d.getTime()) < WEEKDAY_FOR_MS
  return `${d.toLocaleDateString([], near ? { weekday: "short" } : { day: "numeric", month: "short" })} ${time}`
}
