// A CV and letter made on request: how far they are, the PDFs, what was found wrong with them, and
// making them again or removing them. Used on the Make a CV page and beside a job of the job list.

import { useEffect, useRef, useState } from "react"

import { errorText } from "@/components/frame"
import { core, type MadeDocuments } from "@/core/api"
import { Apply, ApplyToListed } from "@/core/asked-applications"
import { Coverage } from "@/core/coverage"
import { said } from "@/core/found-words"
import { useParts } from "@/core/parts"
import { LABELS } from "@/core/job-documents"
import { openPdf } from "@/lib/open-pdf"
import { usePoll } from "@/lib/use-poll"
import { Button } from "@/ui/button"
import { Check } from "@/ui/choices"
import { Status, type Tone } from "@/ui/rows"

export const RELOAD_MS = 5_000

const STATES: Record<MadeDocuments["state"], [Tone, string]> = {
  waiting: ["waiting", "Waiting to be written"],
  writing: ["working", "Being written, this takes a few minutes"],
  ready: ["sent", "Ready"],
  failed: ["failed", "Not written"],
}

/** What the posting did not state, so that the user can say it and make the documents again. */
function unread({ read }: MadeDocuments): string[] {
  return [
    ...(read.place === null && read.work_mode !== "remote" ? ["the place"] : []),
    ...(read.language === null ? ["the language, so they are in English"] : []),
    ...(read.must_haves === 0 ? ["a list of requirements"] : []),
  ]
}

export function Made({ made, onChange }: { made: MadeDocuments; onChange: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (asking) keep.current?.focus()
  }, [asking])
  const act = async (work: () => Promise<unknown>) => {
    try {
      await work()
      setError(null)
      setAsking(false)
      await onChange()
    } catch (e) {
      setError(errorText(e))
    }
  }
  const [tone, words] = STATES[made.state]
  const idle = made.state === "ready" || made.state === "failed"
  const missing = unread(made)
  const lacking = made.keywords?.asked.filter((k) => !made.keywords?.found.includes(k)) ?? []
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div role="status">
        <Status tone={made.problems.length > 0 && made.state === "ready" ? "waiting" : tone}>{made.problems.length > 0 && made.state === "ready" ? "Ready, but read the problems first" : words}</Status>
      </div>
      {made.failure ? <p className="break-words">{made.files.length > 0 ? "The last try failed, so these are the earlier ones. " : ""}{made.failure}</p> : null}
      {made.files.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {made.files.map(({ file }) => (
            <Button key={file} onClick={() => act(async () => openPdf((await core.madeDocument(made.id, file)).content, `${LABELS[file] ?? file}, ${made.company}`))}>Open {LABELS[file]?.toLowerCase().replace("cv", "CV") ?? file}</Button>
          ))}
        </div>
      ) : null}
      {made.problems.length > 0 ? (
        <div>
          <p className="font-medium">Check before you use them</p>
          <ul className="mt-1 list-disc pl-5">
            {made.problems.map((p) => <li key={p} className="break-words">{p}</li>)}
          </ul>
        </div>
      ) : null}
      {made.base ? <p className="break-words text-muted-foreground">{made.keywords?.asked.length ? <strong className="text-foreground">Covers {made.keywords.found.length} of {made.keywords.asked.length} keywords. </strong> : null}Written from your base CV {made.base.id}, version {made.base.version}.{lacking.length > 0 ? ` That one does not have ${lacking.join(", ")}.` : ""}</p> : null}
      {missing.length > 0 ? <p className="text-muted-foreground">Otium could not find in the posting: {missing.join("; ")}.</p> : null}
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
      {idle && !asking ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => act(() => core.makeAgain(made.id))}>{made.files.length > 0 ? "Write them again" : "Try again"}</Button>
          <Button look="quiet" onClick={() => setAsking(true)}>Remove</Button>
        </div>
      ) : null}
      {idle && asking ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>Delete these documents for good?</span>
          <Button ref={keep} onClick={() => setAsking(false)}>Keep them</Button>
          <Button onClick={() => act(() => core.removeMade(made.id))}>Delete</Button>
        </div>
      ) : null}
    </div>
  )
}

/** Applying with a set made from a pasted posting; one without a link to the posting has nowhere to go. */
export function ApplyWithMade({ made }: { made: MadeDocuments }) {
  const [asked, setAsked] = useState(false)
  if (made.state !== "ready" || !made.url) return null
  if (asked) return <p role="status" className="text-sm">Otium is applying. <a className="underline" href="#applications">See how far it is</a></p>
  return <Apply company={made.company} target={{}} made={made} onAsked={async () => setAsked(true)} />
}

/** The documents of a job of the job list, or the offer to make them, and applying with them or the user's own. `onAsked` is called once an application is asked for. */
export function DocumentsOfJob({ job, company, urls, applied, onAsked }: { job: string; company: string; urls: string[]; applied: boolean; onAsked?: () => void }) {
  const list = usePoll(() => core.madeDocuments(job), RELOAD_MS)
  const [letter, setLetter] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const parts = useParts()
  const made = list.data?.[0]
  if (!list.data) return list.error ? <p role="alert" className="text-destructive">{list.error}</p> : null
  const make = async () => {
    try {
      await core.makeDocuments({ job }, letter)
      setError(null)
      await list.refresh()
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <section aria-label="Documents and applying" className="flex flex-col items-start gap-3 text-sm">
      {made ? (
        <Made made={made} onChange={list.refresh} />
      ) : parts.tailor ? (
        <>
          <Coverage job={job} />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Button look="primary" className="min-h-12 px-6" onClick={make}>{letter ? "Make a CV and letter" : "Make a CV"}</Button>
            <Check checked={letter} onChange={setLetter}>With a cover letter</Check>
          </div>
          <p className="text-[0.875rem] text-muted-foreground">Written from your approved base CV. It does not apply to the job.</p>
          {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        </>
      ) : null}
      <ApplyToListed job={job} company={company} urls={urls} applied={applied} made={made?.state === "ready" ? made : undefined} {...(onAsked ? { onAsked } : {})} />
    </section>
  )
}

/** A set in a word, for a row of the list. */
export const summaryOf = (made: MadeDocuments): string => [said(made.read.kind), made.read.place ?? "place not stated"].filter(Boolean).join(", ")
