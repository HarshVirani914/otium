// Going through the jobs of a search one at a time: which job is shown, what was done with each, what
// undo takes back, and which page of the list to ask for next while hidden jobs leave it. Holds no
// state and needs no browser, so that the tests can run it. Doing the things is the page's.

const SIZE = 50

/** What was done with a job; `made` names the documents asked for, so that they can be taken back. */
export type Act<J> = { did: "hid" | "applied"; job: J } | { did: "made"; job: J; made: string }

export interface Trip<J> {
  jobs: J[]
  /** The place of the job shown among them; past the last one, the trip is over. */
  at: number
  /** How many jobs the list has before the first of them. */
  before: number
  /** How many there were when the trip began. */
  total: number
  /** Whether the list had more after the page read last. */
  more: boolean
  /** The page to ask for at least: those before it brought nothing new. */
  from: number
  acts: Act<J>[]
}

type Page<J> = { total: number; jobs: J[] }

/** A trip from a page of the list on, at the job named or else at the page's first. */
export function start<J extends { id: string }>(found: Page<J>, page: number, id: string | null): Trip<J> {
  return {
    jobs: found.jobs,
    at: Math.max(0, found.jobs.findIndex((j) => j.id === id)),
    before: (page - 1) * SIZE,
    total: found.total,
    more: page * SIZE < found.total,
    from: 1,
    acts: [],
  }
}

export const current = <J>(trip: Trip<J>): J | null => trip.jobs[trip.at] ?? null

/**
 * The page to read next, null while enough jobs are at hand. A hidden job leaves the list, and one
 * applied to may, so the jobs not seen yet move up: the page is counted without them.
 */
export function nextPage<J>(trip: Trip<J>): number | null {
  if (!trip.more || trip.jobs.length - trip.at > 5) return null
  const left = trip.acts.filter((a) => a.did !== "made").length
  return Math.max(trip.from, Math.floor(Math.max(0, trip.before + trip.jobs.length - left) / SIZE) + 1)
}

/** The trip with a page's new jobs added. */
export function take<J extends { id: string }>(trip: Trip<J>, page: number, found: Page<J>): Trip<J> {
  const known = new Set(trip.jobs.map((j) => j.id))
  const fresh = found.jobs.filter((j) => !known.has(j.id))
  return { ...trip, jobs: [...trip.jobs, ...fresh], more: page * SIZE < found.total, from: fresh.length > 0 ? 1 : page + 1 }
}

const moved = <J>(trip: Trip<J>, at: number): Trip<J> => ({ ...trip, at: Math.min(Math.max(0, at), trip.jobs.length) })

/** The next job, with this one left as it is. */
export const on = <J>(trip: Trip<J>): Trip<J> => moved(trip, trip.at + 1)
export const back = <J>(trip: Trip<J>): Trip<J> => moved(trip, trip.at - 1)

/** The next job, after something was done with this one. */
export const act = <J>(trip: Trip<J>, done: Act<J>): Trip<J> => on({ ...trip, from: 1, acts: [...trip.acts, done] })

/** What undo takes back and the trip at that job again; null when nothing was done, or the last was an application, which is out. */
export function undo<J extends { id: string }>(trip: Trip<J>): { act: Act<J>; trip: Trip<J> } | null {
  const last = trip.acts.at(-1)
  if (!last || last.did === "applied") return null
  const at = trip.jobs.findIndex((j) => j.id === last.job.id)
  return { act: last, trip: moved({ ...trip, acts: trip.acts.slice(0, -1) }, at) }
}

/** The shown job's place among all of the search, and the page of the list it is on. */
export function placeOf<J>(trip: Trip<J>): { at: number; of: number; page: number } {
  const at = trip.before + Math.min(trip.at + 1, Math.max(1, trip.jobs.length))
  return { at, of: Math.max(trip.total, at), page: Math.ceil(at / SIZE) }
}

/** What was done on the way, in a line. */
export function summaryOf<J>(trip: Trip<J>): string {
  const n = (did: Act<J>["did"]) => trip.acts.filter((a) => a.did === did).length
  const [applied, made, hid] = [n("applied"), n("made"), n("hid")]
  const parts = [applied > 0 ? `${applied} to apply to` : "", made > 0 ? `${made} ${made === 1 ? "CV" : "CVs"} to write` : "", hid > 0 ? `${hid} hidden` : ""].filter(Boolean)
  return parts.length > 0 ? `${parts.join(", ")}.` : "You left everything as it was."
}

export type Move = "hide" | "make" | "apply" | "read" | "undo" | "next" | "back"
const KEYS: Record<string, Move> = { h: "hide", c: "make", a: "apply", r: "read", z: "undo", arrowright: "next", arrowleft: "back" }

/** What a key press asks for; nothing while typing, with a key held for something else, or with the keys switched off. */
export function keyOf(press: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; repeat: boolean; typing: boolean }, on: boolean): Move | null {
  if (!on || press.typing || press.repeat || press.ctrlKey || press.metaKey || press.altKey) return null
  const key = press.key.toLowerCase()
  return Object.hasOwn(KEYS, key) ? (KEYS[key] as Move) : null
}
