// What the Profile page says of the profile: when an entry ran, the skills by how often jobs ask
// for them, and what a typed number means. Holds no state and needs no browser, so that the tests
// can run it. How often a skill is asked for is counted by the service.

import { periodOf } from "./cv-words.ts"

export interface Asked {
  /** How many jobs were looked at. */
  jobs: number
  skills: { skill: string; jobs: number }[]
}

export const datesOf = (e: { start: string; end: string }): string => periodOf(e.start, e.end) || "No dates yet"

export const askedFor = (skill: string, asked: Asked | null): number | null => asked?.skills.find((s) => s.skill === skill)?.jobs ?? null

/** The most asked for first; the rest keep the user's order. */
export const byDemand = (skills: string[], asked: Asked | null): string[] => [...skills].sort((a, b) => (askedFor(b, asked) ?? 0) - (askedFor(a, asked) ?? 0))

/** What the numbers beside the skills mean; empty while they are not known. */
export function askedLine(asked: Asked | null): string {
  if (!asked) return ""
  if (asked.jobs === 0) return "No job found this week fits your searches, so there is nothing to count yet."
  if (asked.jobs === 1) return "The number says whether the one job found this week that fits your searches names it."
  return `The number says how many of the ${asked.jobs} jobs found this week that fit your searches name it.`
}

/** The whole number typed, null for an empty field, undefined for anything else. */
export function numberTyped(text: string): number | null | undefined {
  const t = text.trim()
  if (t === "") return null
  return /^\d+$/.test(t) ? Number(t) : undefined
}
