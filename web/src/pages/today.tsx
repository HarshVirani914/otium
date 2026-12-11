// Today, the dashboard's home: the newest run's jobs, one row each with how far it got, the
// run's controls and its progress. Owns the page; a job's history and decisions are in its panel.

import { useState } from "react"
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress"

import { core, type Board } from "@/core/api"
import { JobDetail } from "@/core/job-sheet"
import { PostingLink } from "@/core/posting-link"
import { RunControls } from "@/core/run-controls"
import { stageWords } from "@/core/words"
import { NoticeAlert } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { usePoll } from "@/lib/use-poll"
import { Page } from "@/ui/page"
import { Panel } from "@/ui/panel"
import { Nothing, Row, Rows, Status, type Tone } from "@/ui/rows"

/** Where a job stands, in the user's words, in the order the list shows them. */
const STANDS: [stage: string, words: string, tone: Tone][] = [
  ["needs_you", "Needs you", "waiting"],
  ["applying", "Applying", "quiet"],
  ["staged", "Ready to send", "quiet"],
  ["gated", "Ready to apply", "quiet"],
  ["tailored", "Checking the documents", "quiet"],
  ["checked_open", "Writing the documents", "quiet"],
  ["selected", "Queued", "quiet"],
  ["retrying", "Will try again", "quiet"],
  ["applied", "Applied", "sent"],
  ["skipped", "Skipped", "quiet"],
  ["closed", "Posting closed", "quiet"],
]
const SETTLED = new Set(["needs_you", "applied", "skipped", "closed"])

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

function runLine(board: Board, jobs: number): string {
  const run = board.run
  if (!run) return "No run yet"
  const state = run.paused ? `Paused: ${run.paused}` : run.status === "running" ? (board.sourcing === "sourcing" ? "Reading the job sources" : "Running") : run.status === "stopped" ? "Stopped" : "Finished"
  const found = board.stages.find((s) => s.stage === "sourced")?.count ?? 0
  const picked = found > 0 ? ` · ${jobs} ${jobs === 1 ? "job" : "jobs"} picked from ${found.toLocaleString()}` : ""
  return `${state}${run.dryRun ? " · dry run, nothing is sent" : ""}${picked}`
}

export function TodayPage() {
  const board = usePoll(core.board, 2000)
  const [open, setOpen] = useState<string | null>(null)
  const data = board.data
  const jobs = data ? jobsOf(data) : []
  const done = jobs.filter((j) => SETTLED.has(j.stage)).length
  const job = jobs.find((j) => j.id === open)

  return (
    <Page wide title="Today" about={data ? runLine(data, jobs.length) : "Loading"}>
      {board.error ? <NoticeAlert notice={{ tone: "error", title: "Could not load the run", text: board.error }} /> : null}
      {!data && !board.error ? <Skeleton className="h-64" /> : null}
      {data ? <RunControls run={data.run} onChanged={board.refresh} /> : null}
      {jobs.length > 0 ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <Progress value={done} max={jobs.length} aria-label="Jobs finished in this run" className="flex-1">
              <ProgressTrack className="h-0.5 overflow-hidden rounded-full bg-border">
                <ProgressIndicator className="h-full bg-[#ff4d1f] transition-[width]" />
              </ProgressTrack>
            </Progress>
            <span className="text-[13px] text-muted-foreground tabular-nums">{done} of {jobs.length} done</span>
          </div>
          <Rows label="Jobs in this run">
            {jobs.map((j) => (
              <Row key={j.id} title={j.company} detail={j.role} status={<Status tone={j.tone}>{j.status}</Status>} onOpen={() => setOpen(j.id)} />
            ))}
          </Rows>
        </div>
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
