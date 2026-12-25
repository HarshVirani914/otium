// The Autopilot page: how Otium works by itself, how many a day, on which days and how well a job
// must match, beside what it does now, what comes next and what it took. Everything that would send
// real applications is asked once more, in place; the service does the work.

import { useEffect, useRef, useState } from "react"

import { NoticeAlert, errorText } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { core, type Autopilot, type NextInLine } from "@/core/api"
import { AUTOPILOT_LIMITS, DAYS, matchLine, modeOf, MODES, nowLine, percent, type Mode } from "@/core/autopilot-words"
import { JobDetail } from "@/core/job-sheet"
import { stageWords, standOf } from "@/core/words"
import { usePoll } from "@/lib/use-poll"
import { useSettings } from "@/lib/use-settings"
import { TopicsForm } from "@/pages/settings-topics"
import { Ask } from "@/ui/ask"
import { Button } from "@/ui/button"
import { OneOf, Pills } from "@/ui/choices"
import { Fold } from "@/ui/fold"
import { Panel } from "@/ui/panel"
import { Row, Rows, Status } from "@/ui/rows"
import { SliderField } from "@/ui/slider"

const LINE_MS = 30_000
const DAILY = "pipeline.autopilot.daily"
const ON_DAYS = "pipeline.autopilot.days"
const LEAST = "pipeline.autopilot.min_score"
/** The slider's reach; a higher number set elsewhere widens it. */
const MOST = 30

type State = { data: Autopilot | null; error: string | null; refresh: () => Promise<void> }

export function AutopilotPage({ state }: { state: State }) {
  const [asking, setAsking] = useState<"send" | "now" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const line = usePoll(core.nextInLine, LINE_MS)
  const settings = useSettings(async () => void (await Promise.all([state.refresh(), line.refresh()])))
  const a = state.data
  if (!a) return state.error ? <NoticeAlert notice={{ tone: "error", title: "Could not load Autopilot", text: state.error }} /> : <Skeleton className="h-96" />

  const act = async (work: () => Promise<unknown>) => {
    try {
      await work()
      setError(null)
    } catch (e) {
      setError(errorText(e))
    }
    setAsking(null)
    await Promise.all([state.refresh(), line.refresh()])
  }
  const mode = modeOf(a)
  // Practice is left as it is when switching off, so that nothing still in hand is sent for real.
  const choose = (to: Mode) => (to === mode ? undefined : to === "send" ? setAsking("send") : void act(() => core.setAutopilot(to === "off" ? { on: false } : { on: true, practice: true })))
  const once = () =>
    act(async () => {
      if (a.practice && !a.on) await core.setAutopilot({ practice: false })
      await core.searchAndApplyNow()
    })

  return (
    <div className="grid min-w-0 items-start gap-x-14 gap-y-10 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-7">
        <NoticeAlert notice={error ? { tone: "error", title: "That did not work", text: error } : settings.error ? { tone: "error", title: settings.values ? "The change was not saved" : "Could not load the limits", text: settings.error } : null} />
        <OneOf big name="What Autopilot does" value={mode} options={MODES} onChange={(v) => choose(v as Mode)} />
        {asking === "send" ? (
          <Ask
            title="Send real applications?"
            text={`Otium writes a CV and letter for each good new job and sends up to ${a.daily.limit} real applications a day in your name, without asking you first.${a.practice ? " The jobs it practised on are sent too." : ""}`}
            yes="Yes, send applications"
            onYes={() => act(() => core.setAutopilot({ on: true, practice: false }))}
            onNo={() => setAsking(null)}
          />
        ) : null}
        {settings.values ? <Limits values={settings.values} save={settings.save} scores={line.data?.scores ?? null} /> : settings.error ? null : <Skeleton className="h-64" />}
        <div className="border-b">
          <Fold title="How fast it goes, and what each job site allows">
            <TopicsForm only={AUTOPILOT_LIMITS} />
          </Fold>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-9">
        {asking === "now" ? (
          <Ask
            title="Search and apply now?"
            text={`Otium reads the job sources that are due, then sends real applications to the good jobs without asking you first, until none is left or your daily number is reached.${a.practice ? " The jobs it practised on are sent too." : ""}`}
            yes="Yes, search and apply"
            onYes={once}
            onNo={() => setAsking(null)}
          />
        ) : (
          <Now a={a} quiet={asking !== null} onNow={() => (mode === "practise" ? act(core.searchAndApplyNow) : setAsking("now"))} onStop={() => act(() => core.setAutopilot({ on: false }))} />
        )}
        <Next line={line.data} error={line.error} refresh={line.refresh} />
        <Taken a={a} />
      </div>
    </div>
  )
}

/** Each saves by itself once it is let go. */
function Limits({ values, save, scores }: { values: Map<string, unknown>; save: (set: Record<string, unknown>) => Promise<void>; scores: number[] | null }) {
  const [moving, setMoving] = useState<{ daily?: number; least?: number }>({})
  const daily = moving.daily ?? Number(values.get(DAILY))
  const least = moving.least ?? Math.round(Number(values.get(LEAST)) * 100)
  const days = values.get(ON_DAYS) as string[]
  const keep = async (set: Record<string, unknown>) => {
    await save(set)
    setMoving({})
  }
  return (
    <>
      <SliderField big name="At most a day" value={daily} min={1} max={daily > MOST ? 100 : MOST} says={String} onChange={(v) => setMoving({ daily: v })} onDone={(v) => void keep({ [DAILY]: v })} />
      <Pills big name="On these days" options={DAYS} chosen={days} onChange={(v) => void keep({ [ON_DAYS]: v })} hint={days.length === 0 ? "No day is picked, so nothing goes out by itself." : "Jobs are found every day."} />
      <div>
        <SliderField big name="Only jobs that match at least" value={least} min={0} max={100} step={5} says={(v) => `${v}%`} onChange={(v) => setMoving({ least: v })} onDone={(v) => void keep({ [LEAST]: v / 100 })} />
        {scores ? <p role="status">{matchLine(scores, least / 100)}</p> : null}
      </div>
    </>
  )
}

function Now({ a, quiet, onNow, onStop }: { a: Autopilot; quiet: boolean; onNow: () => void; onStop: () => Promise<void> }) {
  const { words, tone } = nowLine(a)
  const shared = a.shares.filter((s) => s.share !== null || s.used > 0)
  const practises = a.on && a.practice
  return (
    <section aria-labelledby="right-now" className="flex flex-col items-start gap-3 rounded-3xl bg-card p-7">
      <h2 id="right-now" className="text-[1.75rem] leading-tight font-bold tracking-[-0.01em]">Right now</h2>
      <div role="status" className="flex gap-2.5">
        <span aria-hidden className={`mt-2 size-2.5 shrink-0 rounded-full ${{ working: "bg-sun", waiting: "bg-warning", quiet: "bg-muted-foreground/50" }[tone]}`} />
        <span className="min-w-0 break-words">{words} {a.waits && Object.values(a.parts).includes(false) ? <a className="font-semibold underline" href="#settings">Open Settings</a> : null}</span>
      </div>
      {a.agents.length > 0 ? (
        <ul className="text-sm">
          {a.agents.map((w) => (
            <li key={`${w.agent} ${w.about}`}>{w.agent.replace(/^agent:/, "")} {w.job === null ? `is reading ${stageWords(w.about)}` : w.doing === "apply" ? `is applying to ${w.about}` : `is writing for ${w.about}`}.</li>
          ))}
        </ul>
      ) : null}
      <p className="text-sm text-muted-foreground">
        {a.daily.used} of {a.daily.limit} used in the last 24 hours{shared.length > 0 ? `: ${shared.map((s) => `${s.name} ${s.used}${s.share === null ? "" : ` of ${s.share}`}`).join(", ")}` : ""}.
      </p>
      <Button look={quiet || a.now ? "secondary" : "main"} className="mt-1 min-h-12 px-6" onClick={a.now ? onStop : onNow}>{a.now ? "Stop" : practises ? "Search and practise now" : "Search and apply now"}</Button>
    </section>
  )
}

function Next({ line, error, refresh }: { line: NextInLine | null; error: string | null; refresh: () => Promise<void> }) {
  const [skipped, setSkipped] = useState<NextInLine["jobs"][number] | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const undo = useRef<HTMLButtonElement>(null)
  // The button that was pressed is gone with its job, which would drop the focus.
  useEffect(() => {
    if (skipped) undo.current?.focus()
  }, [skipped])
  const hide = async (job: NextInLine["jobs"][number], hidden: boolean) => {
    try {
      await core.hideJob(job.id, hidden)
      setSkipped(hidden ? job : null)
      setFailed(null)
    } catch (e) {
      setFailed(errorText(e))
    }
    await refresh()
  }
  return (
    <section aria-labelledby="next-in-line">
      <h2 id="next-in-line" className="text-2xl font-bold tracking-[-0.01em]">Next in line</h2>
      {error && !line ? <p role="alert" className="mt-3 text-destructive">{error}</p> : null}
      {failed ? <p role="alert" className="mt-3 text-destructive">{failed}</p> : null}
      <p role="status" className={skipped ? "mt-3 flex flex-wrap items-center gap-x-2" : "sr-only"}>
        {skipped ? <><span>Skipped {skipped.title} at {skipped.company}.</span><Button ref={undo} look="quiet" className="underline" onClick={() => hide(skipped, false)}>Put it back</Button></> : null}
      </p>
      {line && line.jobs.length > 0 ? (
        <ol className="mt-3 border-b-2 border-foreground">
          {line.jobs.map((j) => (
            <li key={j.id} className="flex items-center gap-4 border-t-2 border-foreground py-3">
              <span className="min-w-0 flex-1">
                <strong className="block font-heading text-lg leading-snug font-bold break-words">{j.title}</strong>
                <span className="block break-words">{j.company}{j.place ? `, ${j.place}` : ""}</span>
              </span>
              <span className="font-heading text-xl font-bold tabular-nums"><span className="sr-only">Matches </span>{percent(j.score)}</span>
              <Button className="min-h-11" aria-label={`Skip ${j.title} at ${j.company}`} onClick={() => hide(j, true)}>Skip</Button>
            </li>
          ))}
        </ol>
      ) : line ? <p className="mt-3 border-y-2 border-foreground py-4">Nothing is waiting. Lower the match, or widen a search.</p> : error ? null : <Skeleton className="mt-3 h-40" />}
      <p className="mt-3"><a className="inline-flex min-h-11 items-center font-semibold underline" href="#jobs/searches">How many go to each search</a></p>
    </section>
  )
}

function Taken({ a }: { a: Autopilot }) {
  const [open, setOpen] = useState<string | null>(null)
  const shown = a.jobs.find((j) => j.id === open)
  if (a.jobs.length === 0) return null
  return (
    <section aria-label="Jobs Autopilot took" className="border-b">
      <Fold title="Jobs Autopilot took" aside={a.jobs.length} open>
        <Rows label="Jobs Autopilot took">
          {a.jobs.map((j) => {
            const [stand, dot] = standOf(j.state)
            return <Row key={j.id} title={j.company} detail={j.title} status={<Status tone={dot}>{j.rehearsed && a.practice ? "Practised, not sent" : stand}</Status>} onOpen={() => setOpen(j.id)} />
          })}
        </Rows>
      </Fold>
      <Panel open={open !== null} onClose={() => setOpen(null)} title={shown?.company ?? "Job"} about={shown?.title ?? ""}>
        {open ? <JobDetail key={open} jobId={open} /> : null}
      </Panel>
    </section>
  )
}
