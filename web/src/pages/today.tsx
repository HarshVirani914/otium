// Today, the dashboard's home: where the newest run's postings went, its jobs with how far each
// got, and those it skipped, by reason. A job's history and decisions are in its panel.

import { useState } from "react"
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress"

import { core, type Board } from "@/core/api"
import { JobDetail } from "@/core/job-sheet"
import { PostingLink } from "@/core/posting-link"
import { RunControls } from "@/core/run-controls"
import { stageWords } from "@/core/words"
import { NoticeAlert } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { Fold } from "@/ui/fold"
import { usePoll } from "@/lib/use-poll"
import { Page } from "@/ui/page"
import { Panel } from "@/ui/panel"
import { Nothing, Row, Rows, Status, type Tone } from "@/ui/rows"

/** Where a job stands, in the user's words, in the order the list shows them. */
const STANDS: [stage: string, words: string, tone: Tone][] = [
  ["needs_you", "Needs you", "waiting"],
  ["unconfirmed", "Sent, waiting for confirmation", "quiet"],
  ["applying", "Applying", "quiet"],
  ["staged", "Ready to send", "quiet"],
  ["gated", "Ready to apply", "quiet"],
  ["tailored", "Checking the documents", "quiet"],
  ["checked_open", "Writing the documents", "quiet"],
  ["selected", "Up next", "quiet"],
  ["retrying", "Will try again", "quiet"],
  ["applied", "Applied", "sent"],
  ["skipped", "Skipped", "quiet"],
  ["closed", "Posting closed", "quiet"],
]
const SETTLED = new Set(["needs_you", "unconfirmed", "applied", "skipped", "closed"])
const DROPPED = new Set(["skipped", "closed"])
/** The steps a job goes through, for the dots in its row. */
const STEPS = ["selected", "checked_open", "tailored", "gated", "staged", "applying"]

/** An agent's reason is free text; these are the ones that recur. */
function reason(why: string | null): string {
  const text = (why ?? "").toLowerCase()
  if (text.startsWith("no way to apply")) return "No way to apply"
  if (text.includes("one application per posting") || text.includes("already applied")) return "Already applied"
  if (text.includes("closed") || text.includes("no longer")) return "Posting closed"
  return !text || text === "no reason given" ? "No reason recorded" : "Another reason"
}

function jobsOf(board: Board) {
  return STANDS.flatMap(([stage, words, tone]) =>
    (board.stages.find((s) => s.stage === stage)?.jobs ?? []).map((job) => {
      const working = board.run?.status === "running" && board.agents.some((a) => a.jobId === job.id)
      // An agent's reason often opens with a long address, which would crowd out the reason itself.
      const why = job.why && job.why !== "no reason given" ? `: ${job.why.replace(/https?:\/\/\S+/g, "a link")}` : ""
      return { ...job, stage, status: `${words}${why}`, tone: working ? ("working" as const) : tone }
    }),
  )
}

function runLine(board: Board): string {
  const run = board.run
  if (!run) return "No run yet"
  const state = run.paused ? `Paused: ${run.paused}` : run.status === "running" ? (board.sourcing === "sourcing" ? "Reading the job sources" : "Running") : run.status === "stopped" ? "Stopped" : "Finished"
  return `${state}${run.dryRun ? " · dry run, nothing is sent" : ""}`
}

export function TodayPage() {
  const board = usePoll(core.board, 2000)
  const [open, setOpen] = useState<string | null>(null)
  const data = board.data
  const jobs = data ? jobsOf(data) : []
  const done = jobs.filter((j) => SETTLED.has(j.stage)).length
  const job = jobs.find((j) => j.id === open)
  const moving = jobs.filter((j) => !DROPPED.has(j.stage))
  const dropped = jobs.filter((j) => DROPPED.has(j.stage))
  const reasons = [...new Set(dropped.map((j) => reason(j.why)))]
  const count = (stage: string) => data?.stages.find((s) => s.stage === stage)?.count ?? 0
  const row = (j: (typeof jobs)[number]) => (
    <Row
      key={j.id}
      title={j.company}
      detail={j.role}
      status={
        <span className="flex min-w-0 items-center gap-3">
          {STEPS.includes(j.stage) ? (
            <span aria-hidden className="flex shrink-0 gap-1">
              {STEPS.map((s, i) => (
                <span key={s} className={`size-1 rounded-full ${i <= STEPS.indexOf(j.stage) ? "bg-[#ff4d1f]" : "bg-border"}`} />
              ))}
            </span>
          ) : null}
          <Status tone={j.tone}>{DROPPED.has(j.stage) ? j.status.replace(/^[^:]+:?\s*/, "") || reason(j.why) : j.status}</Status>
        </span>
      }
      onOpen={() => setOpen(j.id)}
    />
  )

  return (
    <Page wide title="Today" about={data ? runLine(data) : "Loading"}>
      {board.error ? <NoticeAlert notice={{ tone: "error", title: "Could not load the run", text: board.error }} /> : null}
      {!data && !board.error ? <Skeleton className="h-64" /> : null}
      {data ? <RunControls run={data.run} onChanged={board.refresh} /> : null}
      {data?.run ? (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            [
              ["Read", count("sourced")],
              ["Matched", count("scored")],
              ["Picked", jobs.length],
              ["Applied", count("applied")],
            ] as const
          ).map(([name, value]) => (
            <div key={name} className="rounded-[10px] bg-card px-3 py-2">
              <dt className="text-[13px] text-muted-foreground">{name}</dt>
              <dd className="text-xl font-medium tabular-nums">{value.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {jobs.length > 0 ? (
        <Progress value={done} max={jobs.length} aria-label={`${done} of ${jobs.length} jobs finished`}>
          <ProgressTrack className="h-0.5 overflow-hidden rounded-full bg-border">
            <ProgressIndicator className="h-full bg-[#ff4d1f] transition-[width]" />
          </ProgressTrack>
        </Progress>
      ) : null}
      {moving.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-[13px] text-muted-foreground">Jobs · {moving.length}</h2>
          <Rows label="Jobs in this run">{moving.map(row)}</Rows>
        </section>
      ) : null}
      {dropped.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-[13px] text-muted-foreground">Skipped · {dropped.length}</h2>
          <div className="border-b">
            {reasons.map((r) => {
              const these = dropped.filter((j) => reason(j.why) === r)
              return (
                <Fold key={r} title={r} aside={these.length}>
                  <Rows label={r}>{these.map(row)}</Rows>
                </Fold>
              )
            })}
          </div>
        </section>
      ) : null}
      {data && jobs.length === 0 ? (
        <Nothing title={data.run?.status === "running" ? "Looking for jobs" : "No jobs yet"}>
          {data.run?.status === "running" ? "The jobs picked for this run appear here as soon as the sources are read." : "Start a run. A dry run does everything except send."}
        </Nothing>
      ) : null}
      {data?.run ? <Found /> : null}
      <Panel open={open !== null} onClose={() => setOpen(null)} title={job?.company ?? "Job"} about={job?.role ?? ""}>
        {open ? <JobDetail key={open} jobId={open} /> : null}
      </Panel>
    </Page>
  )
}

/** Every posting the run read, with why it was or was not picked; loaded only when asked for. */
function Found() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="self-start text-[13px] text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
        See every posting this run found
      </button>
      <Panel open={open} onClose={() => setOpen(false)} title="Postings found" about="Best match first">
        {open ? <Postings /> : null}
      </Panel>
    </>
  )
}

function Postings() {
  const list = usePoll(core.postings, 5000)
  if (!list.data) return list.error ? <NoticeAlert notice={{ tone: "error", title: "Could not load the postings", text: list.error }} /> : <Skeleton className="h-40" />
  const postings = [...list.data.postings].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
  return (
    <ul className="flex flex-col gap-3 text-sm">
      {postings.map((p) => (
        <li key={p.id} className="flex flex-col border-b pb-2">
          <span className="font-medium">{p.company}, {p.title}</span>
          <span className="text-muted-foreground">{stageWords(p.outcome)}{p.score !== null ? `, score ${p.score}` : ""}{p.reason ? `: ${p.reason}` : ""}</span>
          <PostingLink url={p.url} />
        </li>
      ))}
    </ul>
  )
}
