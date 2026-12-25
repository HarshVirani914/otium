// The profile while it is edited: the version last saved and the draft on the page. Held by the app,
// so that unsaved changes survive a look at another page. What the fields may hold is checked by the
// service when it is saved.

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { post } from "@/api"
import type { JobFilters } from "@/core/job-filters"
import type { Asked } from "@/core/profile-words"
import { whyNotSaved } from "@/core/search-words"

export interface Work { title: string; company: string; location: string; start: string; end: string; what: string; skills: string[] }
export interface Project { title: string; link: string; start: string; end: string; what: string; skills: string[] }
export interface School { degree: string; school: string; location: string; start: string; end: string; grade: string; what: string; field: string; expectedEnd: string; degreeDe: string; schoolDe: string; gradeDe: string }
export interface Research { title: string; link: string; start: string; end: string; what: string }
export interface Credential { name: string; issuer: string; date: string; link: string }
export interface Language { name: string; level: string }
export interface Search { id: string; name: string; enabled: boolean; mode: "show" | "show-and-apply"; queries: string[]; keywords: string[]; excluded: string[]; places: string[]; country: string; remote: boolean; workplace: string[]; jobTypes: string[]; levels: string[]; postedWithinDays: number | null; dailyShare: number | null; filters?: JobFilters }
export interface Availability {
  startDate: string
  hoursPerWeek: string
  enrolled: boolean
  studentUntil: string
  fullTimeNow: boolean
  places: string[]
  occasionalPlaces: string[]
  willRelocate: boolean
  remote: "any" | "remote" | "hybrid" | "onsite"
  workPermit: string
  permitSummary: string
  permitFullDaysPerYear: number | null
  noticeDays: number | null
  monthEndCutoffDay: number | null
  hoursSemester: number | null
  hoursBreaks: number | null
  mandatoryInternship: boolean
}
export interface FormDetails { street: string; postalCode: string; city: string; country: string; nationality: string; salutation: string; salutationDe: string; dateOfBirth: string; salary: string; salaryByRole: Record<string, string> }
export interface Profile {
  about: { name: string; email: string; phone: string; city: string; headline: string; linkedin: string; github: string; website: string; photo: string }
  experience: Work[]
  projects: Project[]
  research: Research[]
  education: School[]
  skills: string[]
  searches: Search[]
  languages: Language[]
  certifications: Credential[]
  awards: Credential[]
  availability: Availability
  forms: FormDetails
}

interface Kept { version: number; profile: Profile }

const give = <T>(command: string, input: object = {}) => post<T>(`/api/commands/${command}`, input)

export const readProfile = () => give<Kept>("get_profile")
/** Changes the newest profile and saves it at once, for a page that is no editor of the whole. */
export async function changeProfile(change: (profile: Profile) => Profile): Promise<Kept> {
  const { version, profile } = await readProfile()
  return give<Kept>("save_profile", { profile: change(profile), based_on: version })
}

export const countSkillsAsked = () => give<Asked>("count_skills_asked")

export interface ProfileState {
  saved: Kept | null
  draft: Profile | null
  changed: boolean
  error: string | null
  set: <K extends keyof Profile>(part: K, value: Profile[K]) => void
  save: () => Promise<void>
  undo: () => Promise<void>
  importEarlier: () => Promise<void>
}

export function useProfile(open: boolean): ProfileState {
  const [saved, setSaved] = useState<Kept | null>(null)
  const [draft, setDraft] = useState<Profile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const changed = useMemo(() => saved !== null && draft !== null && JSON.stringify(draft) !== JSON.stringify(saved.profile), [saved, draft])
  const editing = useRef(changed)
  editing.current = changed

  /** Shows what a command answers; `keep` leaves changes made since it was asked. */
  const take = useCallback(async (answer: Promise<Kept>, keep = false) => {
    try {
      const kept = await answer
      if (keep && editing.current) return
      setSaved(kept)
      setDraft(kept.profile)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  // A search saved on the Jobs page is a new version, so the page reads it again each time.
  useEffect(() => {
    if (open) void take(give<Kept>("get_profile"), true)
  }, [open, take])

  useEffect(() => {
    if (!changed) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [changed])

  return {
    saved,
    draft,
    changed,
    error,
    set: (part, value) => setDraft((d) => d && { ...d, [part]: value }),
    save: async () => {
      const why = whyNotSaved(draft?.searches ?? [])
      if (why) setError(why)
      else await take(give<Kept>("save_profile", { profile: draft, based_on: saved?.version ?? 0 }))
    },
    undo: () => take(give<Kept>("get_profile")),
    importEarlier: () => take(give<Kept>("import_profile")),
  }
}
