// One application as the Applications page shows it: how far it got, what it needs or what came of
// it, what went out with it, what the user keeps on it, and its full record.

import { useState, type ReactNode } from "react"

import { DatePicker } from "@/components/date-picker"
import { errorText } from "@/components/frame"
import { WaitingForAgent } from "@/core/agent"
import { core, type Track } from "@/core/api"
import { AskedNotes } from "@/core/asked-applications"
import { JobAccounts } from "@/core/job-account"
import { JobDocuments } from "@/core/job-documents"
import { JobDetail } from "@/core/job-sheet"
import { NeedsBox } from "@/core/needs-box"
import { PostingLink } from "@/core/posting-link"
import { noteOf, stepsOf } from "@/core/track-words"
import { usePoll } from "@/lib/use-poll"
import { cn } from "@/lib/utils"
import { Button } from "@/ui/button"
import { PickField } from "@/ui/choices"
import { AreaField } from "@/ui/field"
import { Fold } from "@/ui/fold"

export const STATUSES = ["Applied", "Replied", "Interviewing", "Offer", "Rejected", "Ghosted", "Withdrawn"]
export const statusWord = (status: string): string => ({ Interviewing: "Interview", Submitted: "Sent by Otium", Ghosted: "Never answered" })[status] ?? status

/** The way of the application, a half sun for each step along a line. */
function Steps({ track }: { track: Track }) {
  return (
    <ol aria-label="How far it got" className="grid grid-cols-5">
      {stepsOf(track, new Date()).map((s) => (
        <li key={s.name} className="min-w-0 text-center">
          <span aria-hidden className="flex h-6.5 items-end justify-center border-b-3 border-foreground">
            <span className={cn("h-5 w-9 rounded-t-full border-2 border-b-0 sm:h-5.5 sm:w-11", s.waits ? "border-sun bg-sun" : s.done ? "border-foreground bg-foreground" : "border-input")} />
          </span>
          <span className={cn("mt-2 block text-[0.8125rem] font-bold sm:text-sm", !s.done && !s.waits && "font-medium text-muted-foreground")}>
            {s.name}
            <span className="sr-only">{s.waits ? "" : s.done ? ": done" : ": not yet"}</span>
          </span>
          <span className="block px-0.5 text-xs text-muted-foreground tabular-nums">{s.when}</span>
        </li>
      ))}
    </ol>
  )
}

/** What the form was answered with, once it is asked for. */
function Answers({ jobId }: { jobId: string }) {
  const [open, setOpen] = useState(false)
  const record = usePoll(() => core.job(jobId), 10_000)
  const answers = record.data?.application?.answers ?? []
  if (answers.length === 0) return null
  return (
    <section className={open ? "col-span-full" : undefined}>
      <h3 className="font-bold">What it answered</h3>
      <Button look="quiet" className="-ml-3 font-medium underline" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide the answers" : answers.length === 1 ? "See the answer" : `See the ${answers.length} answers`}</Button>
      {open ? (
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {answers.map((a, i) => (
            <div key={`${a.field}:${i}`} className="min-w-0">
              <dt className="break-words text-muted-foreground">{a.field}</dt>
              <dd className="font-semibold break-words whitespace-pre-line">{a.value || "Left empty"}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  )
}

function Keep({ track, onChanged }: { track: Track; onChanged: () => Promise<void> }) {
  const [status, setStatus] = useState(track.status)
  const [contacts, setContacts] = useState(track.contacts)
  const [notes, setNotes] = useState(track.notes)
  const [followUp, setFollowUp] = useState(track.followUp ?? "")
  const [deadline, setDeadline] = useState(track.deadline ?? "")
  const [said, setSaid] = useState<{ error: boolean; text: string } | null>(null)
  // Only what was changed here is sent, so a change made meanwhile elsewhere is not undone.
  const changes = {
    ...(status !== track.status ? { status } : {}),
    ...(contacts !== track.contacts ? { contacts } : {}),
    ...(notes !== track.notes ? { notes } : {}),
    ...(followUp !== (track.followUp ?? "") ? { follow_up: followUp } : {}),
    ...(deadline !== (track.deadline ?? "") ? { deadline } : {}),
  }
  const changed = Object.keys(changes).length > 0
  const save = async () => {
    try {
      await core.update(track.id, changes)
      await onChanged()
      setSaid({ error: false, text: "Saved" })
    } catch (error) {
      setSaid({ error: true, text: errorText(error) })
    }
  }
  const date = (name: string, id: string, value: string, onChange: (v: string) => void): ReactNode => (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-[0.875rem] font-medium text-muted-foreground">{name}</label>
      <DatePicker id={id} value={value} onChange={onChange} />
    </div>
  )
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <PickField name="Status" value={status} options={[...new Set([track.status, ...STATUSES])].map((s) => ({ value: s, label: statusWord(s) }))} onChange={setStatus} />
        {date("Follow up on", "follow-up", followUp, setFollowUp)}
        {date("Deadline", "deadline", deadline, setDeadline)}
      </div>
      <AreaField name="Contacts" value={contacts} onChange={setContacts} max={2000} />
      <AreaField name="Notes" value={notes} onChange={setNotes} max={5000} />
      <div className="flex flex-wrap items-center gap-3">
        <Button look="primary" disabled={!changed} onClick={save}>Save</Button>
        {said && (said.error || !changed) ? <p role={said.error ? "alert" : "status"} className={said.error ? "break-words text-destructive" : undefined}>{said.text}</p> : null}
      </div>
    </div>
  )
}

const DUE = { follow_up: "You wanted to follow up by now.", deadline: "Its deadline is due.", no_reply: "No reply for a while: time to follow up." }
const OWN = ["Submitted", ...STATUSES]

export function ApplicationDetail({ track, onChanged }: { track: Track; onChanged: () => Promise<void> }) {
  const accounts = usePoll(() => core.jobAccounts(track.id), 10_000)
  const [error, setError] = useState<string | null>(null)
  const waits = track.standing === "needs_you"
  const note = noteOf(track, new Date())
  const out = ["no_proof", "arrived", "answered", "over"].includes(track.standing)
  const appliedAnyway = async () => {
    try {
      await core.update(track.id, { status: "Applied" })
      setError(null)
      await onChanged()
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <>
      <Steps track={track} />
      {waits ? <NeedsBox track={track} onDone={onChanged} /> : null}
      {note ? (
        <section role="status">
          <h3 className="text-2xl leading-tight font-bold">{note.title}</h3>
          <p className="mt-1.5 max-w-[65ch] break-words">{note.text}</p>
        </section>
      ) : null}
      {track.asked && !waits ? <AskedNotes id={track.id} /> : null}
      {track.standing === "in_progress" ? <WaitingForAgent job={track.id} /> : null}
      {track.due?.map((d) => <p key={d} className="font-semibold">{DUE[d]}</p>)}
      {track.standing === "skipped" ? <Button className="self-start" onClick={appliedAnyway}>I applied to it anyway</Button> : null}
      {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))] gap-x-6 gap-y-3.5 border-t-2 pt-4 empty:hidden">
        <JobDocuments jobId={track.id} title={out ? "What went out" : "What it prepared"} />
        <Answers jobId={track.id} />
        {track.keywords ? (
          <section>
            <h3 className="font-bold">Keywords covered</h3>
            <p className="flex min-h-10 items-center">{track.keywords.covered} of {track.keywords.asked}</p>
          </section>
        ) : null}
      </div>
      {waits ? null : <PostingLink url={track.url} />}
      {waits ? null : <JobAccounts uses={accounts.data?.uses ?? []} />}
      <div>
        {OWN.includes(track.status) ? <Fold title="Status, dates and notes" aside={[track.contacts && "contacts", track.notes && "notes"].filter(Boolean).join(", ")}><Keep track={track} onChanged={onChanged} /></Fold> : null}
        <Fold title="Full record"><JobDetail jobId={track.id} beside /></Fold>
      </div>
    </>
  )
}
