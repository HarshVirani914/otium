// The setup's step for finding jobs: the first saved search, in as few fields as it takes. The rest
// of a search, and where Otium looks, are on the Jobs page.

import { useEffect, useState } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { core } from "@/core/api"
import { changeProfile, readProfile, type Search } from "@/core/profile-state"
import { countLine } from "@/core/search-words"
import { TITLES, withTitles } from "@/core/setup-words"
import { blankSearch, KINDS, useCount } from "@/pages/searches"
import { Step } from "@/setup/step"
import type { StepProps } from "@/setup/setup"
import { Pills } from "@/ui/choices"
import { SwitchField, TagField, TextField } from "@/ui/field"

const MOST_TITLES = 5
/** The one country a clock's zone names for sure, among those Otium has sources for. */
const homeCountry = (): string => (Intl.DateTimeFormat().resolvedOptions().timeZone === "Europe/Berlin" ? "Germany" : "")

export function Look({ nav }: StepProps) {
  const [search, setSearch] = useState<Search | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    readProfile().then(({ profile }) => setSearch(profile.searches.find((s) => !s.filters) ?? blankSearch(profile.forms.country || homeCountry())), (e: Error) => setError(e.message))
  }, [])
  if (!search) return error ? <p role="alert" className="text-destructive">{error}</p> : <Skeleton className="h-96" />
  return <Fields search={search} nav={nav} set={(changes) => setSearch({ ...search, ...changes })} />
}

function Fields({ search: s, set, nav }: { search: Search; set: (changes: Partial<Search>) => void } & Pick<StepProps, "nav">) {
  const counted = useCount(s, 0)
  const none = s.queries.length === 0
  const save = async () => {
    const on = { ...s, enabled: true }
    const { profile } = await changeProfile((p) => {
      const i = p.searches.findIndex((x) => x.id === s.id)
      return { ...p, searches: s.id !== "" && i >= 0 ? p.searches.with(i, on) : [...p.searches, on] }
    })
    // The service gave a new one its id; going back must change that one and not add another.
    if (s.id === "") set({ id: profile.searches.at(-1)!.id })
    // The list fills while the user goes on; what cannot be read now is read when it is due.
    await core.searchNow().catch(() => undefined)
  }
  return (
    <Step nav={nav} title={TITLES.look} about="This becomes your first saved search. You can add more, and sharpen this one, on the Jobs page." stuck={none} onGo={save}>
      <div className="flex max-w-2xl flex-col gap-6">
        <TagField name="Job titles" values={s.queries} onChange={(titles) => set(withTitles(s, titles.slice(0, MOST_TITLES)))} placeholder="Type one and press Enter" hint={`Up to ${MOST_TITLES}, as you would type them on a job site. A job fits when its title has one of them`} />
        <TagField name="Places" values={s.places} onChange={(places) => set({ places })} placeholder="Type one and press Enter" hint="Leave it empty to look in the whole country" />
        <div className="grid items-end gap-x-5 gap-y-4 sm:grid-cols-2">
          <TextField name="Country" value={s.country} onChange={(country) => set({ country })} />
          <SwitchField name="Also remote jobs in that country" checked={s.remote} onChange={(remote) => set({ remote })} />
        </div>
        <Pills name="Kind of job" options={KINDS} chosen={s.jobTypes} onChange={(jobTypes) => set({ jobTypes })} hint="None chosen means any" />
        <p role="status" className="text-[1.375rem] leading-tight font-bold">
          {none ? "Add at least one job title." : counted && counted.open > 0 ? `${countLine(counted, true)} right now.` : "Otium starts looking as soon as you go on."}
        </p>
        {s.country.trim() !== "" && !/^(germany|deutschland)$/i.test(s.country.trim()) ? <p className="max-w-[62ch]">The one source that lists jobs of every company covers Germany only. For {s.country.trim()}, add companies or job sites after the setup, under Jobs, Edit searches.</p> : null}
      </div>
    </Step>
  )
}
