// What the CVs page says of the base CVs: its headline, each one's word and line, which opens
// first, when a job ran, and how much of a posting one covers. Holds no state and needs no
// browser, so that the tests can run it. Which base CV a posting is matched with is the service's.

import { whenSaid } from "./track-words.ts"

export interface Listed {
  id: string
  family: string
  latest_version: number
  latest_status: "draft" | "approved" | "retired"
  approved_version: number | null
  /** When the newest version was last written. */
  at: string
  approved_at: string | null
}

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]
const said = (n: number): string => NUMBERS[n] ?? String(n)

export function headlineOf(bases: Listed[]): { title: string; text: string } {
  const used = bases.filter((b) => b.approved_version !== null).length
  const drafts = bases.filter((b) => b.latest_status === "draft").length
  if (bases.length === 0) return { title: "No base CV yet", text: "Otium writes every CV from one you have approved, so it cannot write any yet." }
  const text = used === 0 ? "Otium cannot write a CV until you approve one." : "For each job Otium picks one, then only reorders and shortens it."
  if (drafts > 0) return { title: drafts === 1 ? "One base CV waits for your yes" : `${said(drafts)} base CVs wait for your yes`, text }
  if (used === 0) return { title: "No base CV is in use", text }
  return { title: used === 1 ? "Your base CV is ready" : `Your ${said(used).toLowerCase()} base CVs are ready`, text }
}

export function wordOf(b: Listed): string {
  if (b.latest_status === "draft") return b.approved_version === null ? "Read it first" : "New draft"
  return b.approved_version === null ? "Not in use" : "Approved"
}

export function detailOf(b: Listed, now: Date): string {
  if (b.latest_status === "draft") return `Drafted ${whenSaid(b.at, now)}${b.approved_version === null ? "" : ", the approved one stays in use"}`
  if (b.approved_version === null) return "Otium writes nothing from it"
  return b.approved_at ? `Approved ${whenSaid(b.approved_at, now)}` : "Approved"
}

/** What waits for the user opens first, else one in use. */
export const firstOpen = (bases: Listed[]): Listed | undefined => bases.find((b) => b.latest_status === "draft") ?? bases.find((b) => b.approved_version !== null) ?? bases[0]

interface Worded { content: { german: { text: string; german: string }[] }; german_missing: string[] }

/** Where the German version stands, and what the button that writes the rest is called; no button when it is whole. */
export function germanSaid({ content, german_missing }: Worded): { said: string; action: string | null } {
  const lacking = german_missing.length
  if (lacking === 0) return { said: "Jobs posted in German get this CV in German.", action: null }
  if (content.german.length === 0) return { said: "There is no German version yet, so jobs posted in German get this CV in English.", action: "Write it in German too" }
  return { said: `${lacking === 1 ? "One line has" : `${lacking} lines have`} no German yet, so jobs posted in German get this CV in English.`, action: lacking === 1 ? "Write that line in German" : "Write those lines in German" }
}

/** Every line that is or should be in German, the ones still missing first. */
export const germanLines = ({ content, german_missing }: Worded): { text: string; german: string }[] => [...german_missing.map((text) => ({ text, german: "" })), ...content.german]

interface SkillGroup { name: string; skills: string[] }

/** A base CV's skills under its headings; those in no group come last. */
export function skillGroupsOf({ skills, skill_groups }: { skills: string[]; skill_groups: SkillGroup[] }): SkillGroup[] {
  const grouped = new Set(skill_groups.flatMap((g) => g.skills.map((s) => s.toLowerCase())))
  const rest = skills.filter((s) => !grouped.has(s.toLowerCase()))
  return rest.length === 0 ? skill_groups : [...skill_groups, { name: skill_groups.length ? "Other" : "Skills", skills: rest }]
}

/** The groups as they can be saved: a group without a skill is left out, one with skills needs a name. */
export function groupsToSave(groups: SkillGroup[]): { groups: SkillGroup[]; problem: string | null } {
  const kept = groups.map((g) => ({ name: g.name.trim(), skills: g.skills })).filter((g) => g.skills.length > 0)
  return { groups: kept, problem: kept.some((g) => g.name === "") ? "Give every group of skills a name." : null }
}

const MONTH = { month: "long", year: "numeric" } as const
const PERIOD = {
  en: { month: new Intl.DateTimeFormat("en-GB", MONTH), to: "to", since: "Since", until: "Until" },
  de: { month: new Intl.DateTimeFormat("de-DE", MONTH), to: "bis", since: "Seit", until: "Bis" },
}

/** "2025-10" as October 2025; anything else as the user wrote it. */
function monthOf(written: string, lang: "en" | "de"): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(written.trim())
  return m ? PERIOD[lang].month.format(new Date(Number(m[1]), Number(m[2]) - 1, 1)) : written.trim()
}

export function periodOf(start: string, end: string, lang: "en" | "de" = "en"): string {
  const says = PERIOD[lang]
  const [from, to] = [monthOf(start, lang), monthOf(end, lang)]
  if (from && to) return from === to ? from : `${from} ${says.to} ${to}`
  return from ? `${says.since} ${from}` : to ? `${says.until} ${to}` : ""
}

export interface Matched {
  base: { id: string; family: string; version: number } | null
  asked: string[]
  found: string[]
}

/** How much of a posting's keywords the closest base CV has; null while none is approved. */
export function coverageOf({ base, asked, found }: Matched): { said: string; lacking: string[] } | null {
  if (!base) return null
  if (asked.length === 0) return { said: "Otium found no skill or tool named in this posting.", lacking: [] }
  const share = asked.length === 1 ? (found.length === 1 ? "the one keyword" : "not the one keyword") : found.length === asked.length ? `all ${asked.length} keywords` : `${found.length} of the ${asked.length} keywords`
  return { said: `Your base CV ${base.family} has ${share} of this posting.`, lacking: asked.filter((k) => !found.includes(k)) }
}
