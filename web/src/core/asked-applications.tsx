// Applying to one job by hand: which documents go out, the one question before they do, and what
// is special about an application asked for. The service and its agent do the rest, whether Autopilot is on or off.

import { useEffect, useRef, useState } from "react"

import { errorText } from "@/components/frame"
import { useParts } from "@/core/parts"
import { core, type ApplyInput, type AskedApplication, type MadeDocuments } from "@/core/api"
import { standOf } from "@/core/words"
import { asBase64 } from "@/lib/files"
import { usePoll } from "@/lib/use-poll"
import { Button } from "@/ui/button"
import { TextField } from "@/ui/field"
import { Status } from "@/ui/rows"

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
  const parts = useParts()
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
  if (!parts.apply) return null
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
export function ApplyToListed({ job, company, urls, made, applied, onAsked }: { job: string; company: string; urls: string[]; made: MadeDocuments | undefined; applied: boolean; onAsked?: () => void }) {
  const list = usePoll(core.askedApplications, RELOAD_MS)
  const asked = list.data?.find((a) => urls.includes(a.url))
  if (asked) return <div role="status"><Stand asked={asked} /></div>
  if (!list.data) return list.error ? <p role="alert" className="text-destructive">{list.error}</p> : null
  return applied ? null : <Apply folded key={made?.id ?? "own"} company={company} target={{ job }} made={made} onAsked={async () => { await list.refresh(); onAsked?.() }} />
}

const EMPTY = { company: "", title: "", url: "" }

/** Applying to a job that is not in the job list, by its address. `onAsked` is called once it is asked for. */
export function ApplyByAddress({ onAsked }: { onAsked: () => Promise<void> }) {
  const [posting, setPosting] = useState(EMPTY)
  const set = (field: keyof typeof EMPTY) => (value: string) => setPosting((p) => ({ ...p, [field]: value }))
  const whole = Object.values(posting).every((v) => v.trim() !== "")
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="Company" value={posting.company} onChange={set("company")} />
        <TextField name="Job title" value={posting.title} onChange={set("title")} />
      </div>
      <TextField name="Link to the application form or the posting" type="url" value={posting.url} onChange={set("url")} />
      <Apply company={posting.company} target={whole ? { posting } : null} onAsked={onAsked} />
      <p className="text-[0.875rem] text-muted-foreground">
        This works with Autopilot off, and it does not count towards your daily number. To have a CV written first, open the job under <a className="underline" href="#jobs">Jobs</a> or use <a className="underline" href="#make-cv">Make one for a job</a>.
      </p>
    </div>
  )
}

/** What only an application asked for by hand has: what it waits for, and what the saved searches would have left it out for. */
export function AskedNotes({ id }: { id: string }) {
  const asked = usePoll(core.askedApplications, RELOAD_MS).data?.find((a) => a.id === id)
  if (!asked) return null
  return (
    <>
      <div role="status"><Stand asked={asked} /></div>
      {asked.warnings.length > 0 ? <p>Your saved searches would have left this job out: {asked.warnings.join("; ")}.</p> : null}
    </>
  )
}
