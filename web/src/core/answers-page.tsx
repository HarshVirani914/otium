// Answers: unanswered screening questions and the user's saved answers.

import { SuggestInput } from "@/components/suggest-input"
import { useState } from "react"
import { CheckIcon, DownloadIcon, MessageSquareTextIcon, PencilIcon, Trash2Icon } from "lucide-react"
import { core, type Answers } from "@/core/api"
import { PageHeader } from "@/components/frame"
import { Button } from "@/components/ui/button"
import { Confirm } from "@/components/confirm"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { useLoad, useAction, NoticeAlert, LoadState, Nothing } from "@/components/shared"

export function Answers() {
  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <PageHeader title="Answers">Questions the application forms asked that your answers do not cover. Answer once and every later run uses it.</PageHeader>
      <AnswersPage />
    </div>
  )
}

function AnswersPage() {
  const { data, error, reload } = useLoad<Answers>(core.answers)
  const { busy, notice, run } = useAction(reload)
  return (
    <div className="flex flex-col gap-6">
      <NoticeAlert notice={notice} />
      <LoadState error={error} loading={data === null} />
      {data && data.pending.length === 0 ? (
        <Nothing icon={MessageSquareTextIcon} title="No open questions" text="Screening questions a flagged job asked and your answers do not cover appear here, to answer once." />
      ) : null}
      {data?.pending.map((p) => (
        <AnswerCard
          key={p.question}
          question={p.question}
          jobs={p.jobs.join(", ")}
          entries={data.answers.map((e) => e.id)}
          busy={busy === `answer:${p.question}`}
          disabled={busy !== null}
          onSave={(answer, id) =>
            void run(`answer:${p.question}`, async () => {
              const res = await core.saveAnswer(p.question, answer, id)
              return {
                tone: "info",
                title: "Saved",
                text: `${res.created ? `New entry ${res.id}.` : `Added as a wording of ${res.id}.`} Hand the waiting job back in Needs you.`,
              }
            })
          }
        />
      ))}
      {data ? <Bank answers={data.answers} busy={busy !== null} run={run} /> : null}
    </div>
  )
}

function AnswerCard(props: {
  question: string
  jobs: string
  entries: string[]
  busy: boolean
  disabled: boolean
  onSave: (answer: string, id: string) => void
}) {
  const [answer, setAnswer] = useState("")
  const [id, setId] = useState("")
  const known = id.trim() !== "" && props.entries.includes(id.trim())
  return (
    <Card>
      <CardHeader>
        <CardTitle>{props.question}</CardTitle>
        <CardDescription>Asked by {props.jobs}</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={`a-${props.question}`}>Your answer</FieldLabel>
            <Textarea id={`a-${props.question}`} value={answer} onChange={(e) => setAnswer(e.target.value)} disabled={known} />
          </Field>
          <Field>
            <FieldLabel htmlFor={`id-${props.question}`}>Entry id (optional)</FieldLabel>
            <SuggestInput id={`id-${props.question}`} value={id} onChange={setId} suggestions={props.entries} />
            <FieldDescription>
              {known ? "Saved as another wording of this entry, with its answer." : "Leave empty for a new entry named after the question."}
            </FieldDescription>
          </Field>
        </FieldGroup>
      </CardContent>
      <CardFooter className="justify-end">
        <Button disabled={props.disabled || (!known && answer.trim() === "")} onClick={() => props.onSave(answer, id.trim())}>
          {props.busy ? <Spinner data-icon="inline-start" /> : <CheckIcon data-icon="inline-start" />}
          Save the answer
        </Button>
      </CardFooter>
    </Card>
  )
}

type Run = ReturnType<typeof useAction>["run"]

/** Every saved answer, to change, give another wording, remove, or back up; a user with none can seed the bank from a file. */
function Bank({ answers, busy, run }: { answers: Answers["answers"]; busy: boolean; run: Run }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [text, setText] = useState("")
  const [path, setPath] = useState("")
  const being = answers.find((a) => a.id === editing)
  return (
    <section className="flex flex-col gap-3" aria-label="Your answers">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium">Your answers ({answers.length})</h2>
        {answers.length > 0 ? (
          <Confirm
            title="Write your answers into a file?"
            about="An answers.json is written into backup in your data folder, to seed another bank from. A file that is replaced is kept beside it."
            confirm="Export"
            onConfirm={() => void run("export", async () => ({ tone: "info", title: "Done", text: `${(await core.exportAnswers()).entries} answers written.` }))}
          >
            <Button variant="outline" size="sm" disabled={busy}>
              <DownloadIcon data-icon="inline-start" />
              Export a backup
            </Button>
          </Confirm>
        ) : null}
      </div>
      {being ? (
        <Card>
          <CardContent className="flex flex-col gap-3 pt-4">
            <Field>
              <FieldLabel htmlFor="edit-answer">Answer to “{being.questions[0]}”</FieldLabel>
              <Textarea id="edit-answer" value={text} onChange={(e) => setText(e.target.value)} />
              <FieldDescription>It covers {being.questions.length === 1 ? "this wording" : `${being.questions.length} wordings`} of the question.</FieldDescription>
            </Field>
            <div className="flex gap-2">
              <Button
                disabled={busy || text.trim() === ""}
                onClick={() =>
                  void run("edit", async () => {
                    await core.editAnswer(being.id, { answer: text })
                    setEditing(null)
                    return { tone: "info", title: "Saved", text: `${being.id} is changed.` }
                  })
                }
              >
                Save
              </Button>
              <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
      {answers.length === 0 ? (
        <form
          className="flex max-w-xl flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void run("import", async () => ({ tone: "info", title: "Done", text: `${(await core.importAnswers(path.trim())).added} answers taken in.` }))
          }}
        >
          <Field>
            <FieldLabel htmlFor="seed-answers">None yet. Fill the bank from an answers file (answers.yml or answers.json)</FieldLabel>
            <div className="flex gap-2">
              <Input id="seed-answers" placeholder="/Users/you/answers.yml" value={path} onChange={(e) => setPath(e.target.value)} />
              <Button type="submit" variant="outline" disabled={busy || path.trim() === ""}>Import</Button>
            </div>
          </Field>
        </form>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border">
          {answers.map((a) => (
            <li key={a.id} className="flex items-start gap-2 p-3 text-sm">
              <div className="mr-auto min-w-0">
                <p className="font-medium break-words">{a.questions[0]}</p>
                <p className="break-words text-muted-foreground">{a.answer}</p>
                {a.questions.length > 1 ? <p className="text-xs text-muted-foreground">and {a.questions.length - 1} more wording{a.questions.length > 2 ? "s" : ""}</p> : null}
              </div>
              <Button size="icon-sm" variant="ghost" aria-label={`Edit ${a.id}`} disabled={busy} onClick={() => (setEditing(a.id), setText(a.answer))}>
                <PencilIcon />
              </Button>
              <Confirm title={`Remove the answer ${a.id}?`} about="Its questions are unknown again, and a job that meets one waits for you." confirm="Remove" onConfirm={() => void run("remove", async () => (await core.removeAnswer(a.id), { tone: "info", title: "Removed", text: `${a.id} is removed.` }))}>
                <Button size="icon-sm" variant="ghost" aria-label={`Remove ${a.id}`} disabled={busy}>
                  <Trash2Icon />
                </Button>
              </Confirm>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
