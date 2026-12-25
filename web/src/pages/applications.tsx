// Applications: every application and every job taken up for one, how far each got, and the open one
// beside the list where there is room. Also where the user applies to one job by hand, notes one
// they made themself, places employers' mails and exports everything. How far each got is the
// service's; the words for it are track-words.ts's.

import { SearchIcon, SlidersHorizontalIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { core, type Track } from "@/core/api"
import { ApplicationDetail, STATUSES, statusWord } from "@/core/application-detail"
import { ApplyByAddress } from "@/core/asked-applications"
import { FOLLOWING_UP } from "@/core/autopilot-words"
import { Replies } from "@/core/replies"
import { inOrder, inView, isDue, matching, whenOf, wordOf, type ApplicationsView, type Standing, type Wanted } from "@/core/track-words"
import { useWide } from "@/lib/use-wide"
import { cn } from "@/lib/utils"
import { Button } from "@/ui/button"
import { PickField } from "@/ui/choices"
import { TextField } from "@/ui/field"
import { TopicsForm } from "@/pages/settings-topics"
import { Fold } from "@/ui/fold"
import { Panel } from "@/ui/panel"
import { moveRows, Nothing } from "@/ui/rows"

const PAGE = 50
const ALL: Wanted = { text: "", by: "all", status: "all" }
const BY: { value: Wanted["by"]; label: string }[] = [
  { value: "all", label: "Anyone" },
  { value: "otium", label: "Otium" },
  { value: "asked", label: "Otium, because I asked" },
  { value: "you", label: "Me" },
]
const EMPTY: Record<ApplicationsView, [title: string, text: string]> = {
  all: ["No application yet", "Autopilot's appear here once it takes a job. You can also apply to one job now, or add one you made yourself."],
  "needs-you": ["Nothing needs you", "An application comes here when it cannot be finished without you, such as a CAPTCHA, a login or a question your answers do not cover. Your Mac shows a notification."],
  sent: ["Nothing is waiting for an answer", "Applications that are out stay here until the company writes back."],
  answered: ["No answer yet", "Otium reads your mailbox and moves an application here when the company writes back."],
}

interface Props {
  view: ApplicationsView
  /** The job a notification's address names. */
  focus: string | null
  tracks: { data: Track[] | null; error: string | null }
  onChanged: () => Promise<void>
}

export function ApplicationsPage({ view, focus, tracks, onChanged }: Props) {
  const [openId, setOpenId] = useState(focus)
  const [wanted, setWanted] = useState(ALL)
  const [filtering, setFiltering] = useState(false)
  const [doing, setDoing] = useState<"apply" | "add" | "export" | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [room, setRoom] = useState(PAGE)
  const wide = useWide()
  useEffect(() => {
    if (focus) setOpenId(focus)
  }, [focus])

  const all = inOrder(tracks.data ?? [])
  const here = all.filter((a) => inView(a, view))
  const shown = here.filter((a) => matching(a, wanted))
  // The one that was chosen stays open when it leaves the list, so that what came of a decision is seen.
  const open = all.find((a) => a.id === openId) ?? (wide ? shown[0] : undefined)
  const filters = (wanted.by === "all" ? 0 : 1) + (wanted.status === "all" ? 0 : 1)
  const want = (changes: Partial<Wanted>) => {
    setWanted({ ...wanted, ...changes })
    setOpenId(null)
    setRoom(PAGE)
  }
  const done = async (said: string, open?: string) => {
    setNotice({ tone: "info", title: said, text: "" })
    setDoing(null)
    if (open) setOpenId(open)
    await onChanged()
  }

  return (
    <div className="grid min-w-0 items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex min-w-0 flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex min-h-12 min-w-0 flex-[1_1_11rem] items-center gap-3 rounded-full bg-card px-4 focus-within:ring-3 focus-within:ring-ring">
            <SearchIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            <input type="search" aria-label="Search companies, roles, notes and contacts" placeholder="Company, role or note" value={wanted.text} onChange={(e) => want({ text: e.target.value })} className="min-w-0 flex-1 bg-transparent text-base font-medium outline-none placeholder:text-muted-foreground" />
          </div>
          <Button className="min-h-12 px-5" aria-expanded={filtering} aria-controls="filters" onClick={() => setFiltering(!filtering)}>
            <SlidersHorizontalIcon aria-hidden />
            Filters{filters > 0 ? ` (${filters})` : ""}
          </Button>
        </div>
        <div id="filters" hidden={!filtering} className="rounded-3xl bg-card p-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <PickField name="Status" value={wanted.status} options={statuses(here, wanted.status)} onChange={(status) => want({ status })} />
            <PickField name="Applied by" value={wanted.by} options={BY} onChange={(by) => want({ by: by as Wanted["by"] })} />
          </div>
        </div>
        <div className="-ml-3 flex flex-wrap">
          <Button look="quiet" aria-expanded={doing === "apply"} onClick={() => setDoing(doing === "apply" ? null : "apply")}>Apply to one job now</Button>
          <Button look="quiet" aria-expanded={doing === "add"} onClick={() => setDoing(doing === "add" ? null : "add")}>Add one I made</Button>
          <Button look="quiet" aria-expanded={doing === "export"} onClick={() => setDoing(doing === "export" ? null : "export")}>Export</Button>
        </div>
        {doing ? (
          <div className="rounded-3xl bg-card p-5">
            {doing === "apply" ? <ApplyByAddress onAsked={() => done("Otium will apply to it")} /> : null}
            {doing === "add" ? <AddForm onAdded={(id) => done("Added", id)} /> : null}
            {doing === "export" ? <ExportForm onExported={(folder) => done(`Exported to ${folder}`)} /> : null}
          </div>
        ) : null}
        <NoticeAlert notice={tracks.error ? { tone: "error", title: "Could not load the applications", text: tracks.error } : notice} />
        <Replies onChanged={onChanged} />
        {!tracks.data && !tracks.error ? <Skeleton className="h-64" /> : null}
        {tracks.data && here.length === 0 ? <Nothing title={EMPTY[view][0]}>{EMPTY[view][1]}</Nothing> : null}
        {here.length > 0 ? (
          <section aria-label="Results" className="flex flex-col gap-2">
            <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 text-[0.875rem] text-muted-foreground">
              <p role="status">{shown.length === here.length ? `${here.length} ${here.length === 1 ? "application" : "applications"}` : `${shown.length} of ${here.length} applications`}</p>
              {filters > 0 || wanted.text !== "" ? <Button look="quiet" className="underline" onClick={() => want(ALL)}>Clear search and filters</Button> : null}
            </div>
            {shown.length === 0 ? <Nothing title="No application fits all of this">Take a filter away, or search for something else.</Nothing> : null}
            <ul aria-label="Applications" onKeyDown={moveRows} className="flex flex-col gap-0.5">
              {shown.slice(0, room).map((a) => <TrackRow key={a.id} track={a} shown={a.id === open?.id} onOpen={() => setOpenId(a.id)} />)}
            </ul>
            {shown.length > room ? <Button className="self-center" onClick={() => setRoom(room + PAGE)}>Show {Math.min(PAGE, shown.length - room)} more</Button> : null}
          </section>
        ) : null}
        <div className="border-b">
          <Fold title="When Otium follows up"><TopicsForm only={FOLLOWING_UP} /></Fold>
        </div>
      </div>
      <Detail key={open?.id} track={open} wide={wide} onClose={() => setOpenId(null)} onChanged={async () => {
        if (open) setOpenId(open.id)
        await onChanged()
      }} />
    </div>
  )
}

/** The statuses to filter by, with how many of the view's applications have each. */
function statuses(here: Track[], chosen: string): { value: string; label: string }[] {
  const n = (status: string) => here.filter((a) => a.status === status).length
  const known = [...new Set(["Submitted", ...STATUSES, ...here.map((a) => a.status)])].filter((s) => n(s) > 0 || s === chosen).filter((s) => s !== "all" && s !== "due")
  return [
    { value: "all", label: "Every status" },
    { value: "due", label: `Due now (${here.filter(isDue).length})` },
    ...known.map((s) => ({ value: s, label: `${{ NeedsYou: "Needs you", Drafting: "In progress", Evaluated: "Chosen" }[s] ?? statusWord(s)} (${n(s)})` })),
  ]
}

const MARKS: Record<Standing, string> = {
  needs_you: "border-sun bg-sun",
  in_progress: "border-foreground border-dashed",
  no_proof: "border-foreground",
  arrived: "border-foreground bg-foreground",
  answered: "border-foreground bg-foreground",
  over: "border-input",
  skipped: "border-input",
}

function TrackRow({ track, shown, onOpen }: { track: Track; shown: boolean; onOpen: () => void }) {
  return (
    <li>
      <button type="button" data-row aria-current={shown ? "true" : undefined} onClick={onOpen} className={cn("flex min-h-19 w-full cursor-pointer items-center gap-4 rounded-[1.125rem] px-3 py-2.5 text-left text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring sm:px-4", shown ? "bg-accent" : "hover:bg-card")}>
        <span aria-hidden className={cn("h-4.25 w-8.5 shrink-0 rounded-t-full border-2", MARKS[track.standing])} />
        <span className="min-w-0 flex-1 break-words">
          <span className="block font-heading text-lg leading-tight font-semibold">{track.role}</span>
          <span className="block text-muted-foreground">{track.company}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-bold">{wordOf(track)}</span>
          <span className="block text-muted-foreground tabular-nums">{isDue(track) ? "Due now" : whenOf(track.since, new Date())}</span>
        </span>
      </button>
    </li>
  )
}

function Detail({ track, wide, onClose, onChanged }: { track: Track | undefined; wide: boolean; onClose: () => void; onChanged: () => Promise<void> }) {
  const article = useRef<HTMLElement>(null)
  const standing = track?.standing
  const before = useRef(standing)
  useEffect(() => {
    // The box with the button that was pressed is gone once the application moved on.
    if (before.current === "needs_you" && standing !== "needs_you" && !document.activeElement?.closest("article, [role=dialog]")) article.current?.focus()
    before.current = standing
  }, [standing])
  const body = track ? <ApplicationDetail track={track} onChanged={onChanged} /> : null
  if (!wide) return <Panel open={track !== undefined} onClose={onClose} title={track?.role ?? ""} about={track?.company ?? ""}>{body}</Panel>
  if (!track) return null
  return (
    <article ref={article} aria-label="Open application" tabIndex={0} className="sticky top-4 flex max-h-[calc(100svh-2rem)] min-w-0 flex-col gap-5 overflow-y-auto rounded-3xl bg-card p-7 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring">
      <header>
        <h2 className="text-[2rem] leading-[1.1] font-bold tracking-[-0.01em] text-balance break-words">{track.role}</h2>
        <p className="mt-1.5 text-[1.0625rem]">{track.company}</p>
      </header>
      {body}
    </article>
  )
}

function ExportForm({ onExported }: { onExported: (folder: string) => Promise<void> }) {
  const [folder, setFolder] = useState("")
  const [error, setError] = useState<string | null>(null)
  const write = async () => {
    try {
      await core.exportData(folder.trim())
      await onExported(folder.trim())
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (folder.trim()) void write() }}>
      <TextField name="Folder to export into" hint="A new or empty one, given from the root." placeholder="/Users/you/otium-export" value={folder} onChange={setFolder} />
      <Button look="primary" className="self-start" type="submit" disabled={folder.trim() === ""}>Write the files</Button>
      {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
    </form>
  )
}

function AddForm({ onAdded }: { onAdded: (id: string) => Promise<void> }) {
  const [company, setCompany] = useState("")
  const [role, setRole] = useState("")
  const [url, setUrl] = useState("")
  const [error, setError] = useState<string | null>(null)
  const add = async () => {
    try {
      const { job } = await core.add({ company, role, url })
      await onAdded(job.id)
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (company.trim() && role.trim()) void add() }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="Company" value={company} onChange={setCompany} />
        <TextField name="Job title" value={role} onChange={setRole} />
      </div>
      <TextField name="Link to the posting, if you have it" type="url" value={url} onChange={setUrl} />
      <Button look="primary" className="self-start" type="submit" disabled={!company.trim() || !role.trim()}>Add</Button>
      {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
    </form>
  )
}
