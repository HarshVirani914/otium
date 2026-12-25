// The user's answers to what forms ask: the questions still open, and every saved answer to
// change, remove or back up. Which question an answer covers is decided by the service.

import { useState, type ReactNode } from "react"

import { Confirm } from "@/components/confirm"
import { errorText } from "@/components/frame"
import { core, type Answers as Bank } from "@/core/api"
import { Button } from "@/ui/button"
import { PickField } from "@/ui/choices"
import { AreaField, TagField, TextField } from "@/ui/field"
import { Part } from "@/ui/page"

type Entry = Bank["answers"][number]
type Act = (work: () => Promise<string>) => Promise<boolean>

/** Runs one change of the answers, and keeps what came of it to say. */
function useAct(onChanged: () => Promise<void>): { act: Act; said: ReactNode } {
  const [said, setSaid] = useState<{ error: boolean; text: string } | null>(null)
  const act: Act = async (work) => {
    try {
      setSaid({ error: false, text: await work() })
      await onChanged()
      return true
    } catch (e) {
      setSaid({ error: true, text: errorText(e) })
      return false
    }
  }
  return { act, said: said ? <p role={said.error ? "alert" : "status"} className={said.error ? "break-words text-destructive" : "break-words"}>{said.text}</p> : null }
}

type Props = { bank: Bank | null; error: string | null; onChanged: () => Promise<void> }

/** What jobs wait for, ahead of everything else forms ask. */
export function OpenQuestions({ bank, onChanged }: Props) {
  const { act, said } = useAct(onChanged)
  if (!bank || (bank.pending.length === 0 && !said)) return null
  return (
    <section aria-label="Open questions" className="flex flex-col gap-4">
      {said}
      {bank.pending.map((p) => <Open key={p.question} asked={p} answers={bank.answers} act={act} />)}
    </section>
  )
}

export function Answers({ bank, error, onChanged }: Props) {
  const { act, said } = useAct(onChanged)
  return (
    <Part title="Answers you gave before" about="Otium gives them again when another form asks the same.">
      {!bank && error ? <p role="alert" className="text-destructive">{error}</p> : null}
      {said}
      {bank && bank.answers.length > 0 ? (
        <>
          <ul aria-label="Your answers">
            {bank.answers.map((a) => <Answer key={a.id} entry={a} act={act} />)}
          </ul>
          <Confirm title="Write your answers into a file?" about="An answers.json is written into backup in your data folder, to fill another Otium from. A file that is replaced is kept beside it." confirm="Export" onConfirm={() => void act(async () => `${(await core.exportAnswers()).entries} answers written into backup in your data folder.`)}>
            <Button className="self-start">Export a backup</Button>
          </Confirm>
        </>
      ) : null}
      {bank?.answers.length === 0 ? <Seed act={act} /> : null}
    </Part>
  )
}

const NEW = ""

function Open({ asked, answers, act }: { asked: Bank["pending"][number]; answers: Entry[]; act: Act }) {
  const [answer, setAnswer] = useState("")
  const [same, setSame] = useState(NEW)
  const jobs = asked.jobs.length === 1 ? "One job waits" : `${asked.jobs.length} jobs wait`
  return (
    <form
      aria-label={asked.question}
      className="on-notice flex flex-col gap-4 rounded-2xl bg-background p-5 text-foreground sm:p-6 [&_[role=combobox]]:bg-white [&_textarea]:bg-white"
      onSubmit={(e) => {
        e.preventDefault()
        void act(async () => {
          await core.saveAnswer(asked.question, answer, same)
          return "Saved. The job goes on once you hand it back under Applications, Needs you."
        })
      }}
    >
      <div>
        <h3 className="text-2xl leading-tight font-bold text-balance break-words">{asked.question}</h3>
        <p className="mt-1">{jobs} for this. <a className="underline" href="#needs-you">Answer it there</a> to carry on at once.</p>
      </div>
      {same === NEW ? <AreaField name="Your answer" value={answer} onChange={setAnswer} /> : null}
      {answers.length > 0 ? (
        <PickField name="Did you answer this before, in other words?" value={same} options={[{ value: NEW, label: "No, it is new" }, ...answers.map((a) => ({ value: a.id, label: a.questions[0] ?? a.id }))]} onChange={setSame} />
      ) : null}
      <Button type="submit" look="primary" className="min-h-12 self-start px-5" disabled={same === NEW && answer.trim() === ""}>Save the answer</Button>
    </form>
  )
}

function Answer({ entry, act }: { entry: Entry; act: Act }) {
  const [changing, setChanging] = useState(false)
  const [answer, setAnswer] = useState("")
  const [questions, setQuestions] = useState<string[]>([])
  const [first = entry.id, ...others] = entry.questions
  if (changing) {
    return (
      <li className="border-t-2 border-foreground py-4">
        <form
          aria-label={`Change the answer to ${first}`}
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void act(async () => {
              await core.editAnswer(entry.id, { answer, questions })
              return "Saved."
            }).then((ok) => ok && setChanging(false))
          }}
        >
          <AreaField name={`Your answer to “${first}”`} value={answer} onChange={setAnswer} />
          <TagField name="Questions it answers" values={questions} onChange={setQuestions} placeholder="The same question in other words, then press Enter" />
          <div className="flex flex-wrap gap-2.5">
            <Button type="submit" look="primary" disabled={answer.trim() === "" || questions.length === 0}>Save the answer</Button>
            <Button look="quiet" onClick={() => setChanging(false)}>Cancel</Button>
          </div>
        </form>
      </li>
    )
  }
  return (
    <li className="flex flex-wrap items-start gap-x-5 gap-y-1 border-t-2 border-foreground py-4">
      <div className="min-w-0 flex-[1_1_20rem]">
        <p className="font-bold break-words">{first}</p>
        <p className="break-words whitespace-pre-line">{entry.answer}</p>
        {others.length > 0 ? <p className="text-muted-foreground">Also asked in {others.length === 1 ? "one other way" : `${others.length} other ways`}</p> : null}
      </div>
      <div className="flex">
        <Button
          look="quiet"
          className="underline"
          aria-label={`Change the answer to ${first}`}
          onClick={() => {
            setAnswer(entry.answer)
            setQuestions(entry.questions)
            setChanging(true)
          }}
        >
          Change
        </Button>
        <Confirm title="Remove this answer?" about={`“${first}” is unknown again, and a job that asks it waits for you.`} confirm="Remove" onConfirm={() => void act(async () => (await core.removeAnswer(entry.id), "Removed."))}>
          <Button look="quiet" className="underline" aria-label={`Remove the answer to ${first}`}>Remove</Button>
        </Confirm>
      </div>
    </li>
  )
}

/** Fills an empty bank from a file an export wrote. */
function Seed({ act }: { act: Act }) {
  const [path, setPath] = useState("")
  return (
    <form
      className="flex max-w-xl flex-wrap items-end gap-2.5"
      onSubmit={(e) => {
        e.preventDefault()
        void act(async () => `${(await core.importAnswers(path.trim())).added} answers taken in.`)
      }}
    >
      <TextField name="None yet. You can take them from an answers file" value={path} onChange={setPath} placeholder="/Users/you/answers.json" className="flex-[1_1_18rem]" />
      <Button type="submit" disabled={path.trim() === ""}>Import</Button>
    </form>
  )
}
