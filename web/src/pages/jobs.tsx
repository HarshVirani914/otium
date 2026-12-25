// Jobs: the job list searched by hand, like any job portal, with the open job beside it where there
// is room. Every filter is in the address, so a search can be reopened and Back undoes one. The
// filtering, the counts and the saved searches are the commands'; only making a CV for a job
// needs a model and a base CV.

import { EyeIcon, EyeOffIcon, SearchIcon, SlidersHorizontalIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { core, type FoundJob, type FoundJobs, type JobFilter, type SavedSearch } from "@/core/api"
import { agoOf, dayOf } from "@/core/ages"
import { FILTER_WORDS, payOf, said } from "@/core/found-words"
import { addressOf, changed, filterCount, viewOf, type JobFilters, type JobView, type OpenFact } from "@/core/job-filters"
import { DocumentsOfJob } from "@/core/made-documents"
import { usePoll } from "@/lib/use-poll"
import { useWide } from "@/lib/use-wide"
import { cn } from "@/lib/utils"
import { Scene } from "@/sky/scene"
import { Button } from "@/ui/button"
import { Check, Checks, PickField } from "@/ui/choices"
import { TextField } from "@/ui/field"
import { Panel } from "@/ui/panel"
import { Nothing } from "@/ui/rows"

const PAGE = 50
const RELOAD_MS = 30_000
const ANY = "any"
const KINDS = ["full-time", "part-time", "working-student", "internship", "contract"]
const LEVELS = ["entry", "junior", "mid", "senior", "lead"]
const GERMAN = ["A1", "A2", "B1", "B2", "C1", "C2", "native"]
const DAYS = [1, 3, 7, 14, 30]

const count = (n: number, one = "job", many = "jobs"): string => `${n.toLocaleString("en")} ${n === 1 ? one : many}`

// The address is read when a change is made, not when the page was drawn: leaving a text field and
// ticking a box happen in one click, and the second must not undo the first.
const now = (): JobView => viewOf(window.location.hash)
const go = (view: JobView): void => {
  window.location.hash = addressOf(view)
}
const change = (changes: Parameters<typeof changed>[1]): void => go(changed(now(), changes))
/** Opens a job over the list, where Back closes it. */
const openJob = (job: string): void => go({ ...now(), job })
/** Shows another job, or none, in place of the one shown, so that Back leads to the search before and not through every job. */
const swapJob = (job: string | null): void => window.location.replace(addressOf({ ...now(), job }))

/** The jobs an address asks for. The last answer stays until the next one is there, and an answer that was overtaken is dropped. */
function useJobs(filters: JobFilters, page: number) {
  const asked = JSON.stringify([filters, page])
  const newest = useRef(0)
  const [state, setState] = useState<{ asked: string; found: FoundJobs | null; error: string | null }>({ asked: "", found: null, error: null })
  const load = useCallback(async () => {
    const mine = ++newest.current
    const [f, p] = JSON.parse(asked) as [JobFilters, number]
    const answer = await core.searchJobs(f, p).then((found) => ({ found, error: null }), (error: unknown) => ({ found: null, error: errorText(error) }))
    if (mine === newest.current) setState({ asked, ...answer })
  }, [asked])
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => document.visibilityState === "visible" && void load(), RELOAD_MS)
    return () => window.clearInterval(timer)
  }, [load])
  return { ...state, current: state.asked === asked, reload: load }
}

export function JobsPage({ hash }: { hash: string }) {
  const view = viewOf(hash)
  const { filters, page, job: openId } = view
  const list = useJobs(filters, page)
  const searches = usePoll(core.savedSearches, 0)
  const [notice, setNotice] = useState<Notice>(null)
  const [hid, setHid] = useState<FoundJob | null>(null)
  const [filtering, setFiltering] = useState(false)
  const wide = useWide()
  const undo = useRef<HTMLButtonElement>(null)
  const results = useRef<HTMLElement>(null)
  const { found } = list
  const on = filterCount(filters)

  useEffect(() => {
    if (hid) undo.current?.focus()
  }, [hid])

  const hide = async (job: FoundJob, hidden: boolean) => {
    try {
      await core.hideJob(job.id, hidden)
      setNotice(null)
      if (openId === job.id) swapJob(null)
      setHid(hidden ? job : null)
      await list.reload()
      // The button that was pressed is gone with its row or its line.
      if (!hidden) results.current?.focus()
    } catch (error) {
      setNotice({ tone: "error", title: "That did not work", text: errorText(error) })
    }
  }

  const pages = found ? Math.ceil(found.total / PAGE) : 0
  const to = (p: number) => addressOf({ ...view, page: p, job: null })

  // Beside the list there is always a job, the first unless another was chosen.
  const shownId = openId ?? (wide ? (found?.jobs[0]?.id ?? null) : null)

  return (
    <div className="grid min-w-0 items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex min-w-0 flex-col gap-3.5">
        <form
          role="search"
          className="flex flex-wrap items-center gap-2.5"
          onSubmit={(e) => {
            e.preventDefault()
            change({ text: String(new FormData(e.currentTarget).get("text") ?? "").trim() })
          }}
        >
          <SearchField value={filters.text ?? ""} onCommit={(text) => change({ text })} />
          <Button className="min-h-12 px-5" aria-expanded={filtering} aria-controls="filters" onClick={() => setFiltering((f) => !f)}>
            <SlidersHorizontalIcon aria-hidden />
            Filters{on > 0 ? ` (${on})` : ""}
          </Button>
        </form>
        <div id="filters" hidden={!filtering}>
          {filtering ? <Filters filters={filters} found={found} /> : null}
        </div>
        <Saved searches={searches.data ?? []} filters={filters} onSaved={searches.refresh} />
        <NoticeAlert notice={notice ?? (list.error ? { tone: "error", title: "Could not search", text: list.error } : null)} />
        <section ref={results} tabIndex={-1} aria-label="Results" aria-busy={!list.current} className="flex min-w-0 flex-col gap-3 outline-none">
          <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 text-[0.875rem] text-muted-foreground">
            <p role="status">{found ? `${count(found.total, filters.hidden ? "hidden job" : "job", filters.hidden ? "hidden jobs" : "jobs")}${found.total > 0 ? ", newest first" : ""}` : list.error ? "" : "Searching"}</p>
            {on > 0 ? <Button look="quiet" onClick={() => go({ filters: {}, page: 1, job: null })}>Clear all filters</Button> : null}
          </div>
          {hid ? (
            <div role="status" className="flex items-center justify-between gap-3 rounded-xl bg-card py-1 pr-1 pl-4 text-sm">
              <span className="min-w-0 truncate">Hidden: {hid.title}, {hid.company}</span>
              <Button ref={undo} look="quiet" className="underline" onClick={() => hide(hid, false)}>Undo</Button>
            </div>
          ) : null}
          {!found && !list.error ? <Skeleton className="h-64" /> : null}
          {found && found.total === 0 ? <NoJobs filters={filters} found={found} /> : null}
          {found && found.total > 0 && found.jobs.length === 0 ? (
            <Nothing title="This page is empty">
              <a className="underline" href={to(1)}>Go to the first page</a>
            </Nothing>
          ) : null}
          {found && found.jobs.length > 0 ? (
            <ul aria-label="Jobs" className="flex flex-col gap-1">
              {found.jobs.map((job) => (
                <JobRow key={job.id} job={job} shown={job.id === shownId} onOpen={() => (wide ? swapJob(job.id) : openJob(job.id))} onHide={() => hide(job, !job.hidden)} />
              ))}
            </ul>
          ) : null}
          {pages > 1 && page <= pages ? (
            <nav aria-label="Pages of results" className="flex min-h-11 items-center justify-between gap-3 text-sm">
              {page > 1 ? <a className="font-semibold underline" href={to(page - 1)}>Newer jobs</a> : <span />}
              <span className="text-muted-foreground tabular-nums">Page {page.toLocaleString("en")} of {pages.toLocaleString("en")}</span>
              {page < pages ? <a className="font-semibold underline" href={to(page + 1)}>Older jobs</a> : <span />}
            </nav>
          ) : null}
        </section>
      </div>
      <Detail id={shownId} listed={found?.jobs.find((j) => j.id === shownId)} wide={wide} onHide={hide} />
    </div>
  )
}

/** The one search field of the page: it searches with Enter, or once it is left. */
function SearchField({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [typed, setTyped] = useState(value)
  useEffect(() => setTyped(value), [value])
  return (
    <div className="flex min-h-12 min-w-0 flex-[1_1_11rem] items-center rounded-full bg-card pl-4 focus-within:ring-3 focus-within:ring-ring">
      <input
        type="search"
        name="text"
        aria-label="Search titles, companies, places and texts"
        placeholder="Title, company or place"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => typed.trim() !== value && onCommit(typed.trim())}
        className="min-w-0 flex-1 bg-transparent text-base font-medium outline-none placeholder:text-muted-foreground"
      />
      <button type="submit" aria-label="Search" className="grid size-12 shrink-0 cursor-pointer place-items-center rounded-full outline-none hover:bg-accent focus-visible:bg-accent">
        <SearchIcon aria-hidden className="size-5" />
      </button>
    </div>
  )
}

/** A line of text that filters once it is finished: with Enter, or by leaving it. */
function Typed({ name, field, value, onCommit, type, placeholder, className }: { name: string; field?: string; value: string; onCommit: (value: string) => void; type?: string; placeholder?: string; className?: string }) {
  const [typed, setTyped] = useState(value)
  useEffect(() => setTyped(value), [value])
  const commit = () => typed.trim() !== value && onCommit(typed.trim())
  return (
    <div className={className} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()}>
      <TextField name={name} value={typed} onChange={setTyped} {...(field ? { field } : {})} {...(type ? { type } : {})} {...(placeholder ? { placeholder } : {})} />
    </div>
  )
}

function Filters({ filters, found }: { filters: JobFilters; found: FoundJobs | null }) {
  /** The choices of a filter: those that would leave a job, and those that are on. */
  const options = (key: keyof FoundJobs["options"], order?: string[]) => {
    if (!found) return null
    const left = new Map(found.options[key].map((o) => [o.value, o.n]))
    const values = [...new Set([...(order ?? left.keys()), ...left.keys(), ...(filters[key] ?? [])])]
    return values.filter((v) => left.has(v) || filters[key]?.includes(v)).map((value) => ({ value, label: said(value), n: left.get(value) ?? 0 }))
  }
  const salary = filters.salary
  const pay = (changes: { from?: string; period?: string }) => {
    const from = Math.round(Number((changes.from ?? String(now().filters.salary?.from ?? "")).replace(/[.,\s](?=\d{3}\b)/g, "")))
    change({ salary: from > 0 ? { from, period: changes.period ?? now().filters.salary?.period ?? "year" } : undefined })
  }
  return (
    <div className="grid gap-x-8 gap-y-5 rounded-3xl bg-card p-5 sm:grid-cols-2">
      <Typed name="Place" value={filters.place ?? ""} onCommit={(place) => change({ place })} />
      <Typed name="Company" value={filters.company ?? ""} onCommit={(company) => change({ company })} />
      <PickField
        name="Posted"
        value={String(filters.posted_within_days ?? ANY)}
        options={[{ value: ANY, label: "Any time" }, ...[...new Set([...DAYS, ...(filters.posted_within_days ? [filters.posted_within_days] : [])])].sort((a, b) => a - b).map((d) => ({ value: String(d), label: d === 1 ? "Last 24 hours" : `Last ${d} days` }))]}
        onChange={(v) => change({ posted_within_days: v === ANY ? undefined : Number(v) })}
      />
      <Checks name="Kind of job" options={options("kinds", KINDS)} chosen={filters.kinds ?? []} onChange={(kinds) => change({ kinds })} />
      <Checks name="Level" options={options("levels", LEVELS)} chosen={filters.levels ?? []} onChange={(levels) => change({ levels })}>
        <Unstated fact="levels" filters={filters} found={found} />
      </Checks>
      <Checks name="Work mode" options={options("work_modes", ["remote", "hybrid", "onsite"])} chosen={filters.work_modes ?? []} onChange={(work_modes) => change({ work_modes })}>
        <Unstated fact="work_modes" filters={filters} found={found} />
      </Checks>
      <Checks name="Language of the posting" options={options("languages")} chosen={filters.languages ?? []} onChange={(languages) => change({ languages })}>
        <Unstated fact="languages" filters={filters} found={found} />
      </Checks>
      <div className="flex flex-col gap-1">
        <PickField name="German asked for" value={filters.german_max ?? ANY} options={[{ value: ANY, label: "Any level" }, ...GERMAN.map((g) => ({ value: g, label: g === "native" ? "Up to native" : `${g} at most` }))]} onChange={(v) => change({ german_max: v === ANY ? undefined : v })} />
        <Unstated fact="german_max" filters={filters} found={found} />
      </div>
      <div className="flex flex-col gap-1">
        <div className="grid grid-cols-2 items-end gap-2">
          <Typed name="Pays at least (€)" value={salary ? String(salary.from) : ""} placeholder="60000" onCommit={(from) => pay({ from })} />
          <PickField name="Every" value={salary?.period ?? "year"} options={[{ value: "year", label: "Year" }, { value: "month", label: "Month" }, { value: "hour", label: "Hour" }]} onChange={(period) => pay({ period })} />
        </div>
        <Unstated fact="salary" filters={filters} found={found} />
      </div>
      <Checks name="Found on" options={options("sources")} chosen={filters.sources ?? []} onChange={(sources) => change({ sources })} />
      <PickField name="Applied" value={filters.applied === undefined ? ANY : filters.applied ? "yes" : "no"} options={[{ value: ANY, label: "Applied or not" }, { value: "no", label: "Not applied" }, { value: "yes", label: "Applied" }]} onChange={(v) => change({ applied: v === ANY ? undefined : v === "yes" })} />
      <Check checked={filters.hidden ?? false} onChange={(hidden) => change({ hidden })}>Show the jobs I hid</Check>
    </div>
  )
}

/** With a filter on a fact, the offer to keep the jobs that do not state it. */
function Unstated({ fact, filters, found }: { fact: OpenFact; filters: JobFilters; found: FoundJobs | null }) {
  if (filters[fact] === undefined) return null
  const kept = filters.include_unknown ?? []
  return (
    <Check checked={kept.includes(fact)} aside={found?.unknown[fact].toLocaleString("en")} onChange={(on) => change({ include_unknown: on ? [...kept, fact] : kept.filter((f) => f !== fact) })}>
      Also not stated
    </Check>
  )
}

/** The saved searches to open, and saving the one on the page. */
function Saved({ searches, filters, onSaved }: { searches: SavedSearch[]; filters: JobFilters; onSaved: () => Promise<void> }) {
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const saved = useRef(false)
  const list = useRef<HTMLElement>(null)
  // A hidden job is no part of a search, and a saved search is changed on the Profile page.
  const { hidden, search, ...own } = filters
  const here = addressOf({ filters, page: 1, job: null })
  const hrefOf = (s: SavedSearch) => addressOf({ filters: s.filters ?? { search: s.id }, page: 1, job: null })
  const shown = searches.filter((s) => s.enabled && s.id !== "")
  const canSave = !hidden && !search && filterCount(own) > 0 && !shown.some((s) => hrefOf(s) === here)
  useEffect(() => {
    // The form is gone once its search is saved; the search it became is the place to go on from.
    const link = saved.current ? list.current?.querySelector<HTMLAnchorElement>("[aria-current=page]") : null
    if (!link) return
    saved.current = false
    link.focus()
  }, [searches])
  const save = async () => {
    try {
      await core.saveSearch(name.trim(), own)
      saved.current = true
      await onSaved()
      setNaming(false)
      setName("")
      setError(null)
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <nav ref={list} aria-label="Saved searches" className="flex min-w-0 flex-1 flex-wrap gap-x-5.5 text-sm font-semibold">
          {[{ id: "", name: "Everything", href: "#jobs" }, ...shown.map((s) => ({ id: s.id, name: s.name, href: hrefOf(s) }))].map((s) => (
            <a key={s.id} href={s.href} aria-current={s.href === here ? "page" : undefined} className="inline-flex min-h-11 items-center border-b-3 border-transparent text-muted-foreground outline-none hover:text-foreground focus-visible:bg-accent aria-[current=page]:border-sun aria-[current=page]:text-foreground">
              {s.name}
            </a>
          ))}
          <a href="#profile/searches" className="inline-flex min-h-11 items-center border-b-3 border-transparent underline outline-none focus-visible:bg-accent">Edit searches</a>
        </nav>
        {canSave ? <Button aria-expanded={naming} onClick={() => setNaming((n) => !n)}>Save this search</Button> : null}
      </div>
      {naming && canSave ? (
        <form
          className="flex max-w-md flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <div className="flex items-end gap-2">
            <TextField name="Name of the search" value={name} onChange={setName} className="flex-1" />
            <Button type="submit" look="primary" disabled={name.trim() === ""}>Save</Button>
          </div>
          {error ? <p role="alert" className="text-[0.875rem] text-destructive">{error}</p> : null}
          <p className="text-[0.875rem] text-muted-foreground">It only shows jobs and never applies.{own.text ? ` Otium also asks your sources for "${own.text}".` : ""}</p>
        </form>
      ) : null}
    </div>
  )
}

function JobRow({ job, shown, onOpen, onHide }: { job: FoundJob; shown: boolean; onOpen: () => void; onHide: () => void }) {
  const sources = [...new Set(job.links.map((l) => said(l.source)))].join(", ")
  return (
    <li className={cn("flex items-center rounded-[1.125rem] transition-colors", shown ? "bg-accent" : "hover:bg-card")}>
      <button type="button" aria-current={shown ? "true" : undefined} onClick={onOpen} className="flex min-w-0 flex-1 cursor-pointer items-center gap-4 rounded-[1.125rem] p-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring">
        <Scene job={job} className="h-18 w-20 shrink-0 rounded-xl sm:w-27" />
        <span className="min-w-0 flex-1 text-sm break-words">
          <span className="block font-heading text-lg leading-tight font-semibold">{job.title}</span>
          <span className="block">{job.company}, {job.place || "place not stated"}</span>
          <span className="block text-[0.875rem] text-muted-foreground">
            {[said(job.kind), ...(job.workMode ? [said(job.workMode).toLowerCase()] : []), agoOf(job, new Date()), `on ${sources}`].join(", ")}
          </span>
          {job.application ? <span className="block text-[0.875rem] font-semibold">Your application: {job.application.status}</span> : null}
        </span>
      </button>
      <Button look="quiet" className="mr-1 size-11 px-0" aria-label={`${job.hidden ? "Show again" : "Hide"}: ${job.title}, ${job.company}`} title={job.hidden ? "Show again" : "Hide"} onClick={onHide}>
        {job.hidden ? <EyeIcon aria-hidden /> : <EyeOffIcon aria-hidden />}
      </Button>
    </li>
  )
}

/** Why the list is empty: nothing was read yet, or which filter took the most away. */
function NoJobs({ filters, found }: { filters: JobFilters; found: FoundJobs }) {
  if (filters.hidden && filterCount(filters) === 1) return <Nothing title="No hidden job">Jobs you hide are kept here.</Nothing>
  if (filterCount(filters) === 0) {
    return (
      <Nothing title="No job found yet">
        Otium reads your sources while it runs, and lists the jobs here. Say what to look for under <a className="underline" href="#profile/searches">Searches in your profile</a>.
      </Nothing>
    )
  }
  const most = <K extends string>(counts: Record<K, number>) => (Object.entries(counts) as [K, number][]).sort((a, b) => b[1] - a[1])[0]
  const [filter, n] = most<JobFilter>(found.removed) ?? ["text", 0]
  const [fact, unstated] = most<OpenFact>(found.unknown) ?? ["levels", 0]
  return (
    <Nothing title="No job fits all of this">
      {n > 0 ? `Without the filter "${FILTER_WORDS[filter]}", ${count(n)} would be left. ` : unstated === 0 ? "No single filter is the reason: take away two or more. " : ""}
      {unstated > 0 ? `${count(unstated)} would fit but ${unstated === 1 ? "does" : "do"} not state "${FILTER_WORDS[fact]}".` : ""}
      <span className="mt-3 flex flex-wrap justify-center gap-2">
        {n > 0 ? <Button onClick={() => change({ [filter]: undefined })}>Take that filter away</Button> : null}
        {unstated > 0 ? <Button onClick={() => change({ include_unknown: [...(filters.include_unknown ?? []), fact] })}>Include jobs that do not state it</Button> : null}
      </span>
    </Nothing>
  )
}

const web = (url: string): boolean => /^https?:\/\//i.test(url)

/** The open job, beside the list or over it. What the list knows of it is there at once, its text a moment later. */
function Detail({ id, listed, wide, onHide }: { id: string | null; listed: FoundJob | undefined; wide: boolean; onHide: (job: FoundJob, hidden: boolean) => Promise<void> }) {
  const [state, setState] = useState<{ id: string; job?: FoundJob; text?: string; open?: boolean; error?: string } | null>(null)
  useEffect(() => {
    if (!id) return
    let wanted = true
    core.foundJob(id).then(
      (found) => wanted && setState({ id, ...found }),
      (error: unknown) => wanted && setState({ id, error: errorText(error) }),
    )
    return () => {
      wanted = false
    }
  }, [id])
  const loaded = state?.id === id ? state : null
  const job = loaded?.job ?? listed
  const about = job ? `${job.company}, ${job.place || "place not stated"}` : ""
  const body = (
    <>
      {loaded?.error ? <p role="alert" className="text-destructive">{loaded.error}</p> : null}
      {!job && !loaded ? <Skeleton className="h-64" /> : null}
      {job ? <Facts key={job.id} job={job} loaded={loaded} onHide={onHide} /> : null}
    </>
  )
  if (!wide) {
    return (
      <Panel open={id !== null} onClose={() => swapJob(null)} title={job?.title ?? "Job"} about={about}>
        {body}
      </Panel>
    )
  }
  if (!id) return null
  return (
    <article aria-label="Open job" tabIndex={0} className="sticky top-4 max-h-[calc(100svh-2rem)] min-w-0 overflow-y-auto rounded-3xl bg-card outline-none focus-visible:ring-3 focus-visible:ring-ring">
      {job ? <Scene job={job} wide className="h-59 w-full" /> : null}
      <div className="flex flex-col gap-4.5 px-7 pt-6 pb-7 text-sm">
        {job ? (
          <header>
            <h2 className="text-[2rem] leading-[1.1] font-bold tracking-[-0.01em] text-balance break-words">{job.title}</h2>
            <p className="mt-1.5 text-[1.0625rem]">{about}</p>
          </header>
        ) : null}
        {body}
      </div>
    </article>
  )
}

function Facts({ job, loaded, onHide }: { job: FoundJob; loaded: { text?: string; open?: boolean } | null; onHide: (job: FoundJob, hidden: boolean) => Promise<void> }) {
  const facts: [string, ReactNode][] = [
    ["Kind of job", said(job.kind)],
    ["Level", said(job.level)],
    ["Work mode", said(job.workMode)],
    ["Pay", payOf(job.salary)],
    ["German asked for", said(job.german)],
    ["Language", said(job.language)],
    ["Posted", job.postedAt ? dayOf(job.postedAt) : said(null)],
    ["First found", dayOf(job.firstSeen)],
    ["Last seen", dayOf(job.lastSeen)],
  ]
  return (
    <>
      {loaded?.open === false ? <p role="status">No source has this job any more.</p> : null}
      {job.application ? <p>You have an application here: {job.application.status}. <a className="underline" href="#applications">Applications</a></p> : null}
      <DocumentsOfJob job={job.id} company={job.company} urls={job.links.map((l) => l.url)} applied={job.application !== null} />
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-x-6 gap-y-3.5">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-[0.875rem] text-muted-foreground">{name}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <ul aria-label="Links" className="flex flex-wrap gap-x-5 gap-y-1.5 font-semibold">
        {job.links.filter((l) => web(l.url)).map((l) => (
          <li key={l.url}>
            <a className="underline" href={l.url} target="_blank" rel="noopener noreferrer">{l.companyPage ? `The company's own page (${said(l.source)})` : `Open on ${said(l.source)}`}</a>
          </li>
        ))}
      </ul>
      {loaded ? <p className="max-w-[68ch] text-base leading-7 break-words whitespace-pre-line">{loaded.text || "This source gave no text. Open the job to read it."}</p> : <Skeleton className="h-40" />}
      <Button className="self-start" onClick={() => onHide(job, !job.hidden)}>{job.hidden ? "Show this job again" : "Hide this job"}</Button>
    </>
  )
}
