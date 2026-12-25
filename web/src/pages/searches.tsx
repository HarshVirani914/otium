// Saved searches: what the user is looking for, what happens with a match, and where Otium looks.
// Owns the fields of a search and the count of the jobs it would fit; the draft is the profile's
// (profile-state.ts), saved with the bar the Profile page has. Rules and sources save by themselves.

import { useEffect, useRef, useState } from "react"
import { PlusIcon } from "lucide-react"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"

import { Skeleton } from "@/components/ui/skeleton"
import { core } from "@/core/api"
import { addressOf } from "@/core/job-filters"
import type { ProfileState, Search } from "@/core/profile-state"
import { Rules } from "@/core/search-rules"
import { countLine, leftOutLine, type Counted } from "@/core/search-words"
import { Sources } from "@/core/sources"
import { SaveBar } from "@/pages/profile"
import { Button } from "@/ui/button"
import { OneOf, Pills } from "@/ui/choices"
import { Removed, useEntryList } from "@/ui/entry-list"
import { NumberField, SwitchField, TagField, TextField } from "@/ui/field"
import { Part } from "@/ui/page"
import { SliderField } from "@/ui/slider"

export const KINDS = [
  { value: "full-time", label: "Full-time" },
  { value: "part-time", label: "Part-time" },
  { value: "working-student", label: "Working student" },
  { value: "internship", label: "Internship" },
  { value: "contract", label: "Contract" },
]
const LEVELS = [
  { value: "entry", label: "Entry" },
  { value: "junior", label: "Junior" },
  { value: "mid", label: "Mid" },
  { value: "senior", label: "Senior" },
  { value: "lead", label: "Lead" },
]
const WORKPLACES = [
  { value: "onsite", label: "On site" },
  { value: "hybrid", label: "Hybrid" },
  { value: "remote", label: "Remote" },
]
/** What Autopilot sends a day unless the settings say otherwise, until they are read. */
const DAILY = 15
const COUNT_AFTER_MS = 400

export function SearchesPage({ state, daily }: { state: ProfileState; /** Autopilot's daily number, once known. */ daily: number | null }) {
  const [rules, setRules] = useState(0)
  const { draft, error } = state
  if (!draft) return error ? <p role="alert" className="text-destructive">{error}</p> : <Skeleton className="h-96" />
  return (
    <div className="flex min-w-0 flex-col gap-10">
      <div className="grid min-w-0 items-start gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-12">
          <Searches state={state} searches={draft.searches} country={draft.forms.country} daily={daily ?? DAILY} rules={rules} />
          <Part title="In every search, leave out a job that" about="These save by themselves.">
            <Rules onChanged={() => setRules((n) => n + 1)} />
          </Part>
        </div>
        <Part title="Where Otium looks">
          <Sources />
        </Part>
      </div>
      <SaveBar state={state} />
    </div>
  )
}

export const blankSearch = (country: string): Search => ({ id: "", name: "", enabled: true, mode: "show", queries: [], keywords: [], excluded: [], places: [], country, remote: false, workplace: [], jobTypes: [], levels: [], postedWithinDays: null, dailyShare: null })

function Searches({ state, searches, country, daily, rules }: { state: ProfileState; searches: Search[]; country: string; daily: number; rules: number }) {
  const list = useEntryList(searches, (v) => state.set("searches", v), () => blankSearch(country))
  const [chosen, setChosen] = useState<string | null>(null)
  const open = list.keys.includes(chosen ?? "") ? chosen : (list.keys[0] ?? null)
  const saved = new Map((state.saved?.profile.searches ?? []).map((s) => [s.id, JSON.stringify(s)]))
  return (
    <section ref={list.box} aria-label="Your searches" className="flex min-w-0 flex-col gap-5">
      <Tabs value={open} onValueChange={(v) => setChosen(String(v))} className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          {searches.length > 0 ? (
            <TabsList aria-label="Your searches" className="flex min-w-0 flex-wrap gap-x-6">
              {searches.map((s, i) => (
                <TabsTab key={list.keys[i]} value={list.keys[i] as string} className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 border-b-3 border-transparent font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground aria-selected:border-sun aria-selected:text-foreground">
                  <span className="min-w-0 truncate">{s.name || "New search"}</span>
                  {s.enabled ? null : <span className="text-[0.875rem] font-normal">(off)</span>}
                </TabsTab>
              ))}
            </TabsList>
          ) : null}
          <Button look="quiet" className="-ml-3" onClick={() => setChosen(list.add())}>
            <PlusIcon aria-hidden /> New search
          </Button>
        </div>
        {searches.length === 0 ? <p>You have no search yet, so Otium finds nothing. Add one to say which jobs you want.</p> : null}
        {searches.map((s, i) => {
          const key = list.keys[i] as string
          return key === open ? (
            <TabsPanel key={key} value={key} data-entry={key} className="outline-none focus-visible:ring-3 focus-visible:ring-ring">
              <Editor search={s} daily={daily} rules={rules} kept={s.id !== "" && saved.get(s.id) === JSON.stringify(s)} onChange={(changes) => list.change(i, changes)} onRemove={() => list.remove(i)} />
            </TabsPanel>
          ) : null
        })}
      </Tabs>
      <Removed list={list} title={(s) => s.name} />
    </section>
  )
}

/** How many jobs of the list the search fits as it stands, a moment after the last change; null until known. */
export function useCount(search: Search, rules: number): Counted | null {
  const [counted, setCounted] = useState<Counted | null>(null)
  const newest = useRef(0)
  // The name and what happens with a match do not change what fits.
  const asked = JSON.stringify({ ...search, name: "", mode: "show", dailyShare: null })
  useEffect(() => {
    const mine = ++newest.current
    const timer = window.setTimeout(() => {
      core.countSearch(JSON.parse(asked) as Search).then(
        (c) => mine === newest.current && setCounted(c),
        // A search that cannot be saved cannot be counted; saving it says why.
        () => mine === newest.current && setCounted(null),
      )
    }, COUNT_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [asked, rules])
  return counted
}

type EditorProps = { search: Search; daily: number; rules: number; /** Whether it is saved as it stands. */ kept: boolean; onChange: (changes: Partial<Search>) => void; onRemove: () => void }

function Editor({ search: s, daily, rules, kept, onChange, onRemove }: EditorProps) {
  const counted = useCount(s, rules)
  const jobs = s.filters ? addressOf({ filters: s.filters, page: 1, job: null }) : addressOf({ filters: { search: s.id }, page: 1, job: null })
  return (
    <div className="flex min-w-0 flex-col gap-7">
      <div data-fields className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <TextField name="Name of the search" value={s.name} onChange={(name) => onChange({ name })} className="flex-[1_1_14rem]" />
        <SwitchField name="Switched on" checked={s.enabled} onChange={(enabled) => onChange({ enabled })} />
      </div>
      <div className="min-h-12">
        <p role="status" className="text-[1.375rem] leading-tight font-bold">{counted ? countLine(counted, s.filters !== undefined || s.keywords.length > 0) : "Counting the jobs that fit"}</p>
        <p className="mt-1 text-muted-foreground">
          {counted ? leftOutLine(counted.leftOut) : ""} {kept && s.enabled && counted && counted.fits > 0 ? <a className="font-semibold text-foreground underline" href={jobs}>{counted.fits === 1 ? "See it" : "See them"}</a> : null}
        </p>
      </div>
      {s.filters ? (
        <p>
          You saved this search from the job list, so it only shows jobs. <a className="font-semibold underline" href={jobs}>Open it under Jobs</a> to see its filters.
        </p>
      ) : (
        <>
          <Fields search={s} onChange={onChange} />
          <Match search={s} daily={daily} onChange={onChange} />
        </>
      )}
      <Button look="quiet" className="-ml-3 self-start underline" onClick={onRemove}>Remove {s.name || "this search"}</Button>
    </div>
  )
}

function Fields({ search: s, onChange }: { search: Search; onChange: (changes: Partial<Search>) => void }) {
  return (
    <div className="grid gap-x-5 gap-y-6 sm:grid-cols-2">
      <TagField name="Job titles to search for" values={s.queries} onChange={(queries) => onChange({ queries })} className="sm:col-span-2" hint="Up to 5, as you would type them on a job site. Each one uses some of the pages Otium may open there a day" />
      <TagField name="Title words" values={s.keywords} onChange={(keywords) => onChange({ keywords })} className="sm:col-span-2" hint="A job fits when a word of its title starts with one of these" />
      <TagField name="Leave out titles with" values={s.excluded} onChange={(excluded) => onChange({ excluded })} className="sm:col-span-2" hint="Whole words only" />
      <TagField name="Places" values={s.places} onChange={(places) => onChange({ places })} className="sm:col-span-2" />
      <TextField name="Country" value={s.country} onChange={(country) => onChange({ country })} />
      <NumberField name="Posted in the last (days)" value={s.postedWithinDays} onChange={(postedWithinDays) => onChange({ postedWithinDays })} placeholder="30" />
      <Pills name="Kind of job" options={KINDS} chosen={s.jobTypes} onChange={(jobTypes) => onChange({ jobTypes })} className="sm:col-span-2" hint="None chosen means any" />
      <Pills name="Where you work" options={WORKPLACES} chosen={s.workplace} onChange={(workplace) => onChange({ workplace })} className="sm:col-span-2" hint="None chosen means any. A job that does not say is kept" />
      <Pills name="Level" options={LEVELS} chosen={s.levels} onChange={(levels) => onChange({ levels })} className="sm:col-span-2" hint="Jobs of another level stay in the list; Autopilot ranks them lower" />
      <div className="sm:col-span-2">
        <SwitchField name="Also remote jobs open to the whole country" checked={s.remote} onChange={(remote) => onChange({ remote })} />
      </div>
    </div>
  )
}

function Match({ search: s, daily, onChange }: { search: Search; daily: number; onChange: (changes: Partial<Search>) => void }) {
  const most = Math.max(daily, s.dailyShare ?? 0)
  return (
    <div className="flex flex-col gap-4 rounded-3xl bg-card px-6 py-5">
      <h2 className="text-[1.375rem] leading-tight font-bold">What happens with a match?</h2>
      <OneOf
        name="What happens with a match"
        value={s.mode}
        onChange={(mode) => onChange({ mode: mode as Search["mode"] })}
        options={[
          { value: "show", label: "Only show it to me", about: "You decide job by job." },
          { value: "show-and-apply", label: "Show it, and apply to the good ones", about: "Autopilot takes the best matches first, while it is on." },
        ]}
      />
      {s.mode === "show-and-apply" ? (
        <div className="flex flex-col gap-3 border-t pt-4">
          <SwitchField name="Keep part of the day's applications for this search" checked={s.dailyShare !== null} onChange={(on) => onChange({ dailyShare: on ? Math.ceil(daily / 2) : null })} />
          {s.dailyShare === null ? (
            <p className="text-[0.875rem] text-muted-foreground">It takes what your other searches leave of the {daily} a day.</p>
          ) : (
            <SliderField name="Kept for this search" value={s.dailyShare} min={0} max={most} says={(n) => `${n} of ${daily} a day`} onChange={(dailyShare) => onChange({ dailyShare })} />
          )}
        </div>
      ) : null}
    </div>
  )
}
