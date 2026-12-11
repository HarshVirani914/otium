// Needs you: the jobs that wait for the user, one row each, and in a row's panel why it
// stopped and the decisions: approve it, hand it back after doing your part, or skip it.

import { useEffect, useState } from "react"
import { CheckIcon, Undo2Icon, XIcon } from "lucide-react"

import { core, type AccountUse, type Waiting } from "@/core/api"
import { WaitingForAgent } from "@/core/agent"
import { JobAccounts } from "@/core/job-account"
import { Letter } from "@/core/letter"
import { PostingLink } from "@/core/posting-link"
import { WaitingWhy } from "@/core/waiting-why"
import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { usePoll } from "@/lib/use-poll"
import { Page } from "@/ui/page"
import { Panel } from "@/ui/panel"
import { Nothing, Row, Rows, Status } from "@/ui/rows"

const allAccounts = () => core.jobAccounts()

export function CoreNeedsYou({ jobs, error, focus, onDecided }: { jobs: Waiting[] | null; error: string | null; focus: string | null; onDecided: () => Promise<void> }) {
  const [open, setOpen] = useState(focus)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [decided, setDecided] = useState(false)
  const accounts = usePoll(allAccounts, 10_000)
  const item = jobs?.find((j) => j.job.id === open)
  useEffect(() => {
    if (focus) setOpen(focus)
  }, [focus])

  const decide = async (item: Waiting, command: Parameters<typeof core.decide>[0], note: string, said: string) => {
    setBusy(`${command}:${item.job.id}`)
    try {
      await core.decide(command, item.job.id, note)
      setDecided(command !== "skip_job")
      setNotice({ tone: "info", title: said, text: `${item.job.company}, ${item.job.role}` })
      setOpen(null)
    } catch (error) {
      setNotice({ tone: "error", title: "That did not work", text: errorText(error) })
    } finally {
      setBusy(null)
      await onDecided()
    }
  }

  return (
    <Page wide title="Needs you" about={jobs && jobs.length > 0 ? `${jobs.length} ${jobs.length === 1 ? "job waits" : "jobs wait"} for you` : "Jobs that wait for your decision"}>
      {error ? <NoticeAlert notice={{ tone: "error", title: "Could not load the jobs waiting for you", text: error }} /> : null}
      <NoticeAlert notice={notice} />
      {decided && notice?.tone === "info" ? <WaitingForAgent /> : null}
      {jobs === null && !error ? <Skeleton className="h-40" /> : null}
      {jobs?.length === 0 ? (
        <Nothing title="Nothing needs you">A job comes here when it cannot be finished without you, such as a CAPTCHA, a login or a question your answers do not cover. Your Mac shows a notification.</Nothing>
      ) : null}
      {jobs && jobs.length > 0 ? (
        <Rows label="Jobs waiting for your decision">
          {jobs.map((j) => (
            <Row key={j.job.id} id={`job-${j.job.id}`} title={j.job.company} detail={j.job.role} status={<Status tone="waiting">{j.approval === "asked" ? "Wants your yes" : j.why}</Status>} onOpen={() => setOpen(j.job.id)} />
          ))}
        </Rows>
      ) : null}
      <Panel open={item !== undefined} onClose={() => setOpen(null)} title={item?.job.company ?? ""} about={item?.job.role ?? ""}>
        {item ? <Decision key={item.job.id} item={item} accounts={(accounts.data?.uses ?? []).filter((u) => u.job.id === item.job.id)} busy={busy} onDecided={onDecided} onDecide={(command, note, said) => void decide(item, command, note, said)} /> : null}
        {notice?.tone === "error" ? <NoticeAlert notice={notice} /> : null}
      </Panel>
    </Page>
  )
}

function Decision({ item, accounts, busy, onDecide, onDecided }: { item: Waiting; accounts: AccountUse[]; busy: string | null; onDecided: () => Promise<void>; onDecide: (command: Parameters<typeof core.decide>[0], note: string, said: string) => void }) {
  const [note, setNote] = useState("")
  const asks = item.approval === "asked"
  const spinning = (command: string) => busy === `${command}:${item.job.id}`
  return (
    <div className="flex flex-col gap-3 text-sm">
      <PostingLink url={item.job.url} jobId={item.job.id} />
      <WaitingWhy why={item.why} />
      <JobAccounts uses={accounts} />
      {asks ? <Letter jobId={item.job.id} onDecided={onDecided} /> : null}
      {asks ? null : <Textarea aria-label={`Note on ${item.job.company}`} placeholder="Note for the record (optional)" value={note} onChange={(e) => setNote(e.target.value)} />}
      <div className="flex flex-wrap gap-2">
        {asks ? (
          <Button disabled={busy !== null} onClick={() => onDecide("approve_job", note, "Approved")}>
            {spinning("approve_job") ? <Spinner data-icon="inline-start" /> : <CheckIcon data-icon="inline-start" />}
            Approve
          </Button>
        ) : (
          <Button disabled={busy !== null} onClick={() => onDecide("hand_back_job", note, "Handed back")}>
            {spinning("hand_back_job") ? <Spinner data-icon="inline-start" /> : <Undo2Icon data-icon="inline-start" />}
            Hand back
          </Button>
        )}
        <Button variant="outline" disabled={busy !== null} onClick={() => onDecide("skip_job", note, "Skipped")}>
          {spinning("skip_job") ? <Spinner data-icon="inline-start" /> : <XIcon data-icon="inline-start" />}
          Skip
        </Button>
      </div>
    </div>
  )
}
