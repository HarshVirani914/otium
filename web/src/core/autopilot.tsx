// Autopilot on the Today page: whether Otium applies by itself, why it waits, what of the daily
// number is used and the jobs it took. Everything that would send real applications is asked once
// more, in place; the service does the work.

import { useEffect, useRef, useState } from "react"

import { NoticeAlert, errorText } from "@/components/frame"
import { core, type Autopilot } from "@/core/api"
import { JobDetail } from "@/core/job-sheet"
import { stageWords, standOf } from "@/core/words"
import { usePoll } from "@/lib/use-poll"
import { Button } from "@/ui/button"
import { SwitchField } from "@/ui/field"
import { Fold } from "@/ui/fold"
import { Panel } from "@/ui/panel"
import { Row, Rows, Status } from "@/ui/rows"

const RELOAD_MS = 5_000

/** What the user is about to allow; each one leads to real applications. */
type Asking = "on" | "real" | "now"
const ASKED: Record<Asking, { title: string; text: string; yes: string }> = {
  on: { title: "Apply automatically?", text: "Otium writes a CV and letter for each good new job and sends real applications in your name, without asking you first.", yes: "Yes, send applications" },
  real: { title: "Stop practising?", text: "From now on Otium sends real applications in your name, without asking you first. The jobs it practised on are sent too.", yes: "Yes, send applications" },
  now: { title: "Search and apply now?", text: "Otium reads the job sources that are due, then sends real applications to the good jobs without asking you first, until none is left or your daily number is reached.", yes: "Yes, search and apply" },
}

function stands(a: Autopilot): [words: string, tone: "working" | "waiting" | "quiet"] {
  if (!a.on && !a.now) return ["Off. Otium keeps finding jobs and applies to none.", "quiet"]
  if (a.waits) return [a.waits, "waiting"]
  return [a.practice ? "Practising: everything except sending." : a.on ? "On. Good new jobs are applied to as they appear." : "Applying to the good jobs found so far.", "working"]
}

export function AutopilotSection() {
  const state = usePoll(core.autopilot, RELOAD_MS)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (asking) back.current?.focus()
  }, [asking])
  const a = state.data
  if (!a) return state.error ? <NoticeAlert notice={{ tone: "error", title: "Could not load Autopilot", text: state.error }} /> : null

  const act = async (work: () => Promise<unknown>) => {
    try {
      await work()
      setError(null)
    } catch (e) {
      setError(errorText(e))
    }
    setAsking(null)
    await state.refresh()
  }
  const change = (to: { on?: boolean; practice?: boolean }) => act(() => core.setAutopilot(to))
  const yes = { on: () => change({ on: true, practice: false }), real: () => change({ practice: false }), now: () => act(core.searchAndApplyNow) }
  const [words, tone] = stands(a)
  const shown = a.jobs.find((j) => j.id === open)
  const shared = a.shares.filter((s) => s.share !== null || s.used > 0)

  return (
    <section aria-labelledby="autopilot" className="flex flex-col gap-3 rounded-[10px] bg-card p-4">
      <h2 id="autopilot" className="text-sm font-medium">Autopilot</h2>
      {asking ? (
        <div role="group" aria-label={ASKED[asking].title} className="flex flex-col gap-2 text-sm">
          <p className="font-medium">{ASKED[asking].title}</p>
          <p className="max-w-prose">{ASKED[asking].text}</p>
          <div className="flex flex-wrap gap-2">
            <Button ref={back} onClick={() => setAsking(null)}>Not yet</Button>
            <Button look="primary" onClick={yes[asking]}>{ASKED[asking].yes}</Button>
          </div>
        </div>
      ) : !a.answered ? (
        <div role="group" aria-label="Should Otium apply by itself?" className="flex flex-col gap-2 text-sm">
          <p className="font-medium">Should Otium apply by itself?</p>
          <p className="max-w-prose">It would write a CV and letter for each good new job and send up to {a.daily.limit} real applications a day in your name, without asking you first. In practice it does the same but sends nothing. You can change this here at any time.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => change({ on: false })}>No, only show me jobs</Button>
            <Button onClick={() => change({ on: true, practice: true })}>Practise first</Button>
            <Button look="primary" onClick={yes.on}>Yes, send applications</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
            <SwitchField name="Apply automatically" checked={a.on} onChange={(on) => (on && !a.practice ? setAsking("on") : void change({ on }))} />
            <SwitchField name="Practice: send nothing" checked={a.practice} onChange={(practice) => (!practice && (a.on || a.now) ? setAsking("real") : void change({ practice }))} />
            {a.now ? null : <Button onClick={() => (a.practice ? act(core.searchAndApplyNow) : setAsking("now"))}>Search and apply now</Button>}
          </div>
          <div role="status" className="flex gap-2 text-sm">
            <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${{ working: "bg-[#ff4d1f]", waiting: "bg-warning", quiet: "bg-muted-foreground/50" }[tone]}`} />
            <span className="min-w-0 break-words">{words}</span>
          </div>
          {a.agents.map((w) => (
            <p key={`${w.agent} ${w.about}`} className="text-[13px] text-muted-foreground">{w.agent.replace(/^agent:/, "")} {w.job === null ? `is reading ${stageWords(w.about)}` : w.doing === "apply" ? `is applying to ${w.about}` : `is writing for ${w.about}`}</p>
          ))}
          <p className="text-[13px] text-muted-foreground">
            {a.daily.used} of {a.daily.limit} applications used in the last 24 hours
            {shared.length > 0 ? `: ${shared.map((s) => `${s.name} ${s.used}${s.share === null ? "" : ` of ${s.share}`}`).join(", ")}` : ""}
          </p>
        </>
      )}
      {error ? <p role="alert" className="break-words text-sm text-destructive">{error}</p> : null}
      {a.jobs.length > 0 ? (
        <Fold title="Jobs Autopilot took" aside={a.jobs.length} open>
          <Rows label="Jobs Autopilot took">
            {a.jobs.map((j) => {
              const [stand, dot] = standOf(j.state)
              return <Row key={j.id} title={j.company} detail={j.title} status={<Status tone={dot}>{j.rehearsed && a.practice ? "Practised, not sent" : stand}</Status>} onOpen={() => setOpen(j.id)} />
            })}
          </Rows>
        </Fold>
      ) : null}
      <Panel open={open !== null} onClose={() => setOpen(null)} title={shown?.company ?? "Job"} about={shown?.title ?? ""}>
        {open ? <JobDetail key={open} jobId={open} /> : null}
      </Panel>
    </section>
  )
}
