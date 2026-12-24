// Jobs: the job list searched by hand, like any job portal. Every filter is in the address, so a
// search can be reopened and Back undoes one. The filtering, the counts and the saved searches
// are the commands'; only making a CV for a job needs a model and a base CV.

import { EyeIcon, EyeOffIcon, SearchIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { core, type FoundJob, type FoundJobs, type JobFilter, type SavedSearch } from "@/core/api"
import { datedAs, dayOf, FILTER_WORDS, payOf, said } from "@/core/found-words"
import { addressOf, changed, filterCount, viewOf, type JobFilters, type JobView, type OpenFact } from "@/core/job-filters"
import { DocumentsOfJob } from "@/core/made-documents"
import { usePoll } from "@/lib/use-poll"
import { Button } from "@/ui/button"
import { Check, Checks, PickField } from "@/ui/choices"
import { TextField } from "@/ui/field"
import { Fold } from "@/ui/fold"
import { Page } from "@/ui/page"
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
/** Opens or closes a job; closing replaces the entry, so that Back leaves the search and does not open it again. */
const openJob = (job: string | null): void => (job ? go({ ...now(), job }) : window.location.replace(addressOf({ ...now(), job })))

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
      if (openId === job.id) openJob(null)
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

  return (
    <Page wide title="Jobs" about="Every job Otium has found, from all your sources in one list">
      <form
        role="search"
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          change({ text: String(new FormData(e.currentTarget).get("text") ?? "").trim() })
        }}
      >
        <Typed name="Search titles, companies, places and texts" field="text" type="search" value={filters.text ?? ""} onCommit={(text) => change({ text })} className="flex-1" />
        <Button type="submit" look="primary">
          <SearchIcon aria-hidden />
          Search
        </Button>
      </form>
      <Saved searches={searches.data ?? []} filters={filters} onSaved={searches.refresh} />
      <NoticeAlert notice={notice ?? (list.error ? { tone: "error", title: "Could not search", text: list.error } : null)} />

      <div className="grid min-w-0 gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-8">
        <Fold title="Filters" aside={on > 0 ? `${on} on` : undefined} open={window.matchMedia("(min-width: 64rem)").matches}>
          <Filters filters={filters} found={found} />
        </Fold>
        <section ref={results} tabIndex={-1} aria-label="Results" aria-busy={!list.current} className="flex outline-none min-w-0 flex-col gap-3">
          <div className="flex min-h-8 flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
            <p role="status">{found ? `${count(found.total, filters.hidden ? "hidden job" : "job", filters.hidden ? "hidden jobs" : "jobs")}${found.total > 0 ? ", newest first" : ""}` : list.error ? "" : "Searching"}</p>
            {on > 0 ? <Button look="quiet" onClick={() => go({ filters: {}, page: 1, job: null })}>Clear all filters</Button> : null}
          </div>
          {hid ? (
            <div role="status" className="flex items-center justify-between gap-3 rounded-[6px] bg-accent px-3 py-1.5 text-[13px]">
              <span className="min-w-0 truncate">Hidden: {hid.title}, {hid.company}</span>
              <Button ref={undo} look="quiet" onClick={() => hide(hid, false)}>Undo</Button>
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
            <ul aria-label="Jobs" className="divide-y border-y">
              {found.jobs.map((job) => (
                <JobRow key={job.id} job={job} onHide={() => hide(job, !job.hidden)} />
              ))}
            </ul>
          ) : null}
          {pages > 1 && page <= pages ? (
            <nav aria-label="Pages of results" className="flex items-center justify-between gap-3 text-[13px]">
              {page > 1 ? <a className="underline" href={to(page - 1)}>Newer jobs</a> : <span />}
              <span className="text-muted-foreground tabular-nums">Page {page.toLocaleString("en")} of {pages.toLocaleString("en")}</span>
              {page < pages ? <a className="underline" href={to(page + 1)}>Older jobs</a> : <span />}
            </nav>
          ) : null}
        </section>
      </div>
      <Detail id={openId} onHide={hide} />
    </Page>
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
    <div className="flex flex-col gap-5">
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
  if (shown.length === 0 && !canSave) return null
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {shown.length > 0 ? (
          <nav ref={list} aria-label="Saved searches" className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-2 text-[13px]">
            <span aria-hidden className="text-muted-foreground">Saved searches</span>
            {shown.map((s) => (
              <a key={s.id} href={hrefOf(s)} aria-current={hrefOf(s) === here ? "page" : undefined} className="rounded-[4px] underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:font-medium aria-[current=page]:underline">
                {s.name}
              </a>
            ))}
          </nav>
        ) : null}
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
          {error ? <p role="alert" className="text-[13px] text-destructive">{error}</p> : null}
          <p className="text-[13px] text-muted-foreground">It only shows jobs and never applies.{own.text ? ` Otium also asks your sources for "${own.text}".` : ""}</p>
        </form>
      ) : null}
    </div>
  )
}

function JobRow({ job, onHide }: { job: FoundJob; onHide: () => void }) {
  const sources = [...new Set(job.links.map((l) => said(l.source)))].join(", ")
  return (
    <li className="flex items-start gap-2 transition-colors hover:bg-accent/60">
      <button type="button" onClick={() => openJob(job.id)} className="flex min-w-0 flex-1 flex-col gap-0.5 px-2 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <span className="text-sm font-medium">{job.title}</span>
        <span className="text-sm text-muted-foreground">{job.company}, {job.place || "place not stated"}</span>
        <span className="text-[13px] text-muted-foreground">
          {[said(job.kind), datedAs(job), `on ${sources}`, ...(job.application ? [`your application: ${job.application.status}`] : [])].join(" · ")}
        </span>
      </button>
      <Button look="quiet" className="mt-2 mr-1 px-2" aria-label={`${job.hidden ? "Show again" : "Hide"}: ${job.title}, ${job.company}`} title={job.hidden ? "Show again" : "Hide"} onClick={onHide}>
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
        Otium reads your sources while it runs, and lists the jobs here. Say what to look for under <a className="underline" href="#profile">Searches in your profile</a>.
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

/** One job beside the list: its facts, every link and its text. */
function Detail({ id, onHide }: { id: string | null; onHide: (job: FoundJob, hidden: boolean) => Promise<void> }) {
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
  const shown = state?.id === id ? state : null
  const job = shown?.job
  const facts: [string, ReactNode][] = job
    ? [
        ["Kind of job", said(job.kind)],
        ["Level", said(job.level)],
        ["Work mode", said(job.workMode)],
        ["Language", said(job.language)],
        ["German asked for", said(job.german)],
        ["Salary", payOf(job.salary)],
        ["Posted", job.postedAt ? dayOf(job.postedAt) : said(null)],
        ["First found", dayOf(job.firstSeen)],
        ["Last seen", dayOf(job.lastSeen)],
      ]
    : []
  return (
    <Panel open={id !== null} onClose={() => openJob(null)} title={job?.title ?? "Job"} about={job ? `${job.company}, ${job.place || "place not stated"}` : ""}>
      {shown?.error ? <p role="alert" className="text-destructive">{shown.error}</p> : null}
      {!shown ? <Skeleton className="h-64" /> : null}
      {job && shown ? (
        <>
          {!shown.open ? <p role="status">No source has this job any more.</p> : null}
          {job.application ? <p>You have an application here: {job.application.status}. <a className="underline" href="#applications">Applications</a></p> : null}
          <ul aria-label="Links" className="flex flex-col gap-1.5">
            {job.links.filter((l) => web(l.url)).map((l) => (
              <li key={l.url}>
                <a className="underline" href={l.url} target="_blank" rel="noopener noreferrer">{l.companyPage ? `The company's own page (${said(l.source)})` : `Open on ${said(l.source)}`}</a>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1">
            {facts.map(([name, value]) => (
              <div key={name} className="contents">
                <dt className="text-muted-foreground">{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <DocumentsOfJob key={job.id} job={job.id} company={job.company} urls={job.links.map((l) => l.url)} applied={job.application !== null} />
          <Button className="self-start" onClick={() => onHide(job, !job.hidden)}>{job.hidden ? "Show this job again" : "Hide this job"}</Button>
          <p className="border-t pt-4 leading-6 break-words whitespace-pre-line">{shown.text || "This source gave no text. Open the job to read it."}</p>
        </>
      ) : null}
    </Panel>
  )
}
