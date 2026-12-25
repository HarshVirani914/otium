// Applying to one job by hand: which documents go out, the one question before they do, and where
// every application asked for stands. The service and its agent do the rest, whether Autopilot is on or off.

import { useEffect, useRef, useState } from "react"

import { NoticeAlert, errorText } from "@/components/frame"
import { core, type ApplyInput, type AskedApplication, type MadeDocuments } from "@/core/api"
import { JobDetail } from "@/core/job-sheet"
import { standOf } from "@/core/words"
import { asBase64 } from "@/lib/files"
import { usePoll } from "@/lib/use-poll"
import { Button } from "@/ui/button"
import { TextField } from "@/ui/field"
import { Fold } from "@/ui/fold"
import { Panel } from "@/ui/panel"
import { Row, Rows, Status } from "@/ui/rows"

const RELOAD_MS = 5_000

/** Where an application asked for stands, in a dot and a few words. */
function Stand({ asked }: { asked: AskedApplication }) {
  const [words, tone] = standOf(asked.state)
  return <Status tone={tone}>{words}{asked.why ? `: ${asked.why}` : ""}</Status>
}

function PdfField({ name, onPick }: { name: string; onPick: (file: File | null) => void }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium">{name}</span>
      <input
        type="file"
        accept="application/pdf"
        onChange={(e) => onPick(e.target.files?.[0] ?? null)}
        className="rounded-[6px] text-[0.875rem] outline-none file:mr-3 file:h-10 file:rounded-full file:border file:border-solid file:border-input file:bg-transparent file:px-3 file:text-[0.875rem] file:font-medium focus-visible:ring-2 focus-visible:ring-ring"
      />
    </label>
  )
}

/**
 * Sends one application after a second click: with a made set of documents when there is one, else
 * with the PDFs the user picks. `target` says where; null keeps it from being sent yet. `folded`
 * asks for the PDFs only once the user wants to apply with them.
 */
export function Apply({ company, target, made, folded, onAsked }: { folded?: boolean; company: string; target: Pick<ApplyInput, "job" | "posting"> | null; made?: MadeDocuments | undefined; onAsked: () => Promise<void> }) {
  const [own, setOwn] = useState(made === undefined)
  const [picking, setPicking] = useState(!folded)
  const [cv, setCv] = useState<File | null>(null)
  const [letter, setLetter] = useState<File | null>(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (asking) back.current?.focus()
  }, [asking])
  const ready = target !== null && (!own || cv !== null)
  const withLetter = own ? letter !== null : (made?.files.some((f) => f.file === "cover-letter.pdf") ?? false)
  if (own && !picking) return <Button onClick={() => setPicking(true)}>Apply with my own CV</Button>
  const send = async () => {
    if (!target) return
    try {
      const documents = own ? { cv: { content: await asBase64(cv!) }, ...(letter && { letter: { content: await asBase64(letter) } }) } : { made: made!.id }
      await core.applyToJob({ ...target, documents })
      setError(null)
      await onAsked()
    } catch (e) {
      setError(errorText(e))
    }
    setAsking(false)
  }
  return (
    <div className="flex flex-col gap-3 text-sm">
      {own ? (
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <PdfField name="Your CV (PDF)" onPick={setCv} />
          <PdfField name="Your cover letter (PDF), if you want one" onPick={setLetter} />
        </div>
      ) : null}
      {asking ? (
        <div role="group" aria-label="Send this application?" className="flex flex-col gap-2">
          <p>
            Send an application to {company || "this company"} with {own ? "your own" : "these"} {withLetter ? "CV and letter" : "CV"}? Otium fills in the form and sends it without asking again.
            {!own && made && made.problems.length > 0 ? " The check found problems in these documents: read them first." : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button ref={back} onClick={() => setAsking(false)}>Not yet</Button>
            <Button look="main" onClick={send}>Send the application</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button look={own ? "secondary" : "main"} disabled={!ready} onClick={() => setAsking(true)}>{own ? "Apply with my own CV" : "Apply with these documents"}</Button>
          {made ? <Button look="quiet" className="min-h-12" onClick={() => { setOwn(!own); setPicking(true) }}>{own ? "Use the documents Otium made" : "Use my own CV instead"}</Button> : null}
        </div>
      )}
      {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
    </div>
  )
}

/** Applying to a job of the job list: how far it is once asked for, else the offer. `applied` hides the offer for a job applied to otherwise. */
export function ApplyToListed({ job, company, urls, made, applied }: { job: string; company: string; urls: string[]; made: MadeDocuments | undefined; applied: boolean }) {
  const list = usePoll(core.askedApplications, RELOAD_MS)
  const asked = list.data?.find((a) => urls.includes(a.url))
  if (asked) return <div role="status"><Stand asked={asked} /></div>
  if (!list.data) return list.error ? <p role="alert" className="text-destructive">{list.error}</p> : null
  return applied ? null : <Apply folded key={made?.id ?? "own"} company={company} target={{ job }} made={made} onAsked={list.refresh} />
}

const EMPTY = { company: "", title: "", url: "" }

/** The applications asked for by hand, and the form for a job that is not in the job list. */
export function AskedApplications() {
  const list = usePoll(core.askedApplications, RELOAD_MS)
  const [posting, setPosting] = useState(EMPTY)
  const [sent, setSent] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const set = (field: keyof typeof EMPTY) => (value: string) => setPosting((p) => ({ ...p, [field]: value }))
  const whole = Object.values(posting).every((v) => v.trim() !== "")
  const shown = list.data?.find((a) => a.id === open)
  return (
    <section aria-labelledby="asked" className="flex flex-col gap-2">
      <h2 id="asked" className="text-[0.875rem] text-muted-foreground">Applications you asked for{list.data?.length ? ` · ${list.data.length}` : ""}</h2>
      {list.error ? <NoticeAlert notice={{ tone: "error", title: "Could not load the applications you asked for", text: list.error }} /> : null}
      {list.data && list.data.length > 0 ? (
        <Rows label="Applications you asked for">
          {[...list.data].reverse().map((a) => <Row key={a.id} title={a.company} detail={a.title} status={<Stand asked={a} />} onOpen={() => setOpen(a.id)} />)}
        </Rows>
      ) : null}
      <Fold title="Apply to one job now">
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField name="Company" value={posting.company} onChange={set("company")} />
            <TextField name="Job title" value={posting.title} onChange={set("title")} />
          </div>
          <TextField name="Link to the application form or the posting" type="url" value={posting.url} onChange={set("url")} />
          <Apply
            key={sent}
            company={posting.company}
            target={whole ? { posting } : null}
            onAsked={async () => {
              setPosting(EMPTY)
              setSent(sent + 1)
              await list.refresh()
            }}
          />
          <p className="text-[0.875rem] text-muted-foreground">This works with Autopilot off, and it does not count towards your daily number. To have a CV written first, open the job under <a className="underline" href="#jobs">Jobs</a> or use <a className="underline" href="#make-cv">Make a CV</a>.</p>
        </div>
      </Fold>
      <Panel open={open !== null} onClose={() => setOpen(null)} title={shown?.company ?? "Job"} about={shown?.title ?? ""}>
        {shown && shown.warnings.length > 0 ? <p className="text-sm">Your saved searches would have left this job out: {shown.warnings.join("; ")}.</p> : null}
        {open ? <JobDetail key={open} jobId={open} /> : null}
      </Panel>
    </section>
  )
}
