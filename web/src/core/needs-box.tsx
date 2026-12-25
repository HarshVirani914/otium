// What one application needs from the user, and settling it there: answering the form's questions and
// handing the job back in one step, handing it back after doing something in the browser, saying it
// was sent by hand, or skipping it. The commands decide what is allowed.

import { useState } from "react"

import { errorText } from "@/components/frame"
import { core, type OpenQuestion, type Track } from "@/core/api"
import { JobAccounts } from "@/core/job-account"
import { answersReady } from "@/core/track-words"
import { gateParked, WaitingWhy } from "@/core/waiting-why"
import { usePoll } from "@/lib/use-poll"
import { Button } from "@/ui/button"
import { Check, PickField } from "@/ui/choices"
import { AreaField, TextField } from "@/ui/field"

const EMPTY = "Choose one"

function Question({ asked, name, answer, onAnswer, keep, onKeep }: { asked: OpenQuestion; name: string; answer: string; onAnswer: (v: string) => void; keep: boolean; onKeep: (v: boolean) => void }) {
  return (
    <div className="flex flex-col gap-2 [&_[role=combobox]]:bg-white [&_input]:bg-white">
      {asked.options.length > 0 ? (
        <PickField name={name} value={answer} options={[{ value: "", label: EMPTY }, ...asked.options.map((o) => ({ value: o, label: o }))]} onChange={onAnswer} />
      ) : (
        <TextField name={name} value={answer} onChange={onAnswer} />
      )}
      <Check checked={keep} onChange={onKeep}>Use this answer whenever a form asks it</Check>
    </div>
  )
}

/** `onDone` is called once a decision is made, so that the page can show what came of it. */
export function NeedsBox({ track, onDone }: { track: Track; onDone: () => Promise<void> }) {
  const [given, setGiven] = useState<Record<string, string>>({})
  const [once, setOnce] = useState<string[]>([])
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ error: boolean; text: string } | null>(null)
  const accounts = usePoll(() => core.jobAccounts(track.id), 10_000)
  const { questions } = track
  const why = track.why ?? "Otium cannot go on without you."
  const [only] = questions.length === 1 ? questions : []

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await work()
      await onDone()
    } catch (error) {
      setSaid({ error: true, text: errorText(error) })
    } finally {
      setBusy(false)
    }
  }
  const showForm = async () => {
    try {
      const { shown } = await core.showTab(track.id)
      setSaid({ error: false, text: shown === "tab" ? "The form is in front in Otium's browser." : "Opened in a new tab of Otium's browser." })
    } catch (error) {
      setSaid({ error: true, text: errorText(error) })
    }
  }
  const answer = () => act(() => core.answerAndHandBack(track.id, questions.map(({ question }) => ({ question, answer: given[question] ?? "", keep: !once.includes(question) }))))

  return (
    <section aria-labelledby="needs" className="on-notice flex flex-col gap-4 rounded-2xl bg-background p-5 text-foreground sm:p-6">
      <h3 id="needs" className="text-2xl leading-tight font-bold text-balance break-words">{only ? only.question : questions.length > 1 ? `The form asks ${questions.length} things only you can answer` : "Otium cannot go on without you"}</h3>
      {questions.length > 0 ? (
        <form
          id="answers"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy && answersReady(questions, given)) void answer()
          }}
        >
          <p>Neither your profile nor your saved answers cover {only ? "this" : "these"}.</p>
          {questions.map((q) => (
            <Question
              key={q.question}
              asked={q}
              name={only ? "Your answer" : q.question}
              answer={given[q.question] ?? ""}
              onAnswer={(v) => setGiven((g) => ({ ...g, [q.question]: v }))}
              keep={!once.includes(q.question)}
              onKeep={(on) => setOnce((all) => (on ? all.filter((x) => x !== q.question) : [...all, q.question]))}
            />
          ))}
          <p className="break-words text-muted-foreground">Why it stopped: {why}</p>
        </form>
      ) : (
        <>
          <WaitingWhy why={why} />
          <JobAccounts uses={accounts.data?.uses ?? []} />
          {gateParked({ stoppedAt: track.stoppedAt ?? "", why }) ? null : (
            <div className="[&_textarea]:min-h-12 [&_textarea]:bg-white">
              <AreaField name="A note for Otium, if it needs one" value={note} onChange={setNote} max={500} />
            </div>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2.5">
        {questions.length > 0 ? <Button type="submit" form="answers" look="primary" className="min-h-12 px-5" disabled={busy || !answersReady(questions, given)}>Answer and carry on</Button> : null}
        {questions.length === 0 && !gateParked({ stoppedAt: track.stoppedAt ?? "", why }) ? <Button look="primary" className="min-h-12 px-5" onClick={() => act(() => core.decide("hand_back_job", track.id, note))}>Done, carry on</Button> : null}
        <Button className="min-h-12 px-5" onClick={showForm}>Open the form</Button>
        <Button className="min-h-12 px-5" onClick={() => act(() => core.drop(track.id, "already_applied", "I applied myself."))}>I applied myself</Button>
        <Button className="min-h-12 px-5" onClick={() => act(() => core.decide("skip_job", track.id, note))}>Skip this job</Button>
      </div>
      {said ? <p role={said.error ? "alert" : "status"} className={said.error ? "break-words text-destructive" : "break-words"}>{said.text}</p> : null}
    </section>
  )
}
