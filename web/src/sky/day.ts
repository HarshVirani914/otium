// The sky header's reading of the day: which sky an hour has, where the sun stands, where each
// application of the day is marked and what the headline says. Owns those words and numbers;
// drawing them is the header's. Uses nothing of the browser, so that it can be tested.

export type Sky = "morning" | "afternoon" | "evening" | "night"

/** The sky at an hour of the day, which may be a fraction. */
export function skyOf(hour: number): Sky {
  if (hour < 5 || hour >= 21) return "night"
  if (hour < 11) return "morning"
  return hour < 17.5 ? "afternoon" : "evening"
}

export const isDark = (sky: Sky): boolean => sky === "evening" || sky === "night"

/** The hour of a date in local time, with its minutes as a fraction. */
export const hourOf = (at: Date): number => at.getHours() + at.getMinutes() / 60

// The header spans the hours from 6:00 to 20:00.
const [FIRST, SPAN] = [6, 14]
const between = (low: number, high: number, n: number): number => Math.min(high, Math.max(low, n))

/** How far along the header an hour stands, in percent. */
export const alongDay = (hour: number): number => between(0, 100, ((hour - FIRST) / SPAN) * 100)

export interface Sun {
  /** Of its middle, in percent of the header's width. */
  x: number
  /** Of its lower edge above the header's, in pixels. */
  y: number
  moon: boolean
}

/** Where the sun stands. It stays low on the left, where the headline is, and climbs once it is past it. */
export function sunOf(hour: number): Sun {
  const moon = skyOf(hour) === "night"
  const part = moon ? 0.74 : alongDay(hour) / 100
  const past = between(0, 1, (part - 0.4) / 0.3)
  return { x: part * 100, y: Math.round(-84 + Math.sin(part * Math.PI) * (47 + 91 * past)), moon }
}

/** Where to mark each of today's applications along the hours, in percent; earlier days' are left out. */
export function marksOf(sent: readonly string[], now: Date): number[] {
  return sent
    .map((at) => new Date(at))
    .filter((at) => at.toDateString() === now.toDateString())
    .map((at) => between(2, 98, alongDay(hourOf(at))))
    .sort((a, b) => a - b)
}

/** What the headline needs to know of Autopilot. */
export interface Standing {
  on: boolean
  practice: boolean
  now: boolean
  waits: string | null
  daily: { limit: number; used: number }
}

/** A reason from the core with its times as the user reads a clock. */
export const withClock = (reason: string): string =>
  reason.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, (at) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))

const applications = (n: number): string => `${n} ${n === 1 ? "application" : "applications"}`

function standingOf(a: Standing | null, sent: number, unreachable: boolean): { title: string; text: string } {
  if (unreachable) return { title: "Otium is not answering", text: "Start it again with otium start in a terminal." }
  if (a === null) return { title: "", text: "" }
  if (!a.on && !a.now) return { title: sent > 0 ? `${applications(sent)} out today` : "Nothing goes out by itself", text: "Autopilot is off. Apply to the jobs you like, one at a time." }
  const waits = a.waits === null ? null : withClock(a.waits)
  if (a.practice) return { title: "Practising, nothing is sent", text: waits ?? "Autopilot does everything except send, so that you can look first." }
  const { limit, used } = a.daily
  if (used >= limit) {
    const title = sent >= limit ? `All ${limit} are out` : sent > 0 ? `${applications(sent)} out, no more for now` : "No more for now"
    return { title, text: waits ?? "The last places are taken by applications under way." }
  }
  if (waits !== null) return { title: "Autopilot is waiting", text: waits }
  const left = limit - used
  return { title: sent > 0 ? `${applications(sent)} out, ${left} to go today` : `Up to ${applications(left)} today`, text: "The best new jobs go out as they appear." }
}

/** The headline, the line under it, and how many jobs need the user, in words; `needs` is null when none does. */
export function headlineOf({ autopilot, sentToday, waiting, unreachable }: { autopilot: Standing | null; sentToday: number; waiting: number; unreachable: boolean }): { title: string; text: string; needs: string | null } {
  const needs = unreachable || waiting === 0 ? null : waiting === 1 ? "One job needs you" : `${waiting} jobs need you`
  return { ...standingOf(autopilot, sentToday, unreachable), needs }
}
