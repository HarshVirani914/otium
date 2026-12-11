// The jobs that wait for the user, each with its decisions in one click: approve
// one that asks for it, or hand one back after doing your part, or skip it for good.

import { useState } from "react"
import { CheckIcon, Undo2Icon, XIcon } from "lucide-react"

import { core, type AccountUse, type Waiting } from "@/core/api"
import { WaitingForAgent } from "@/core/agent"
import { JobAccounts } from "@/core/job-account"
import { Letter } from "@/core/letter"
import { PostingLink } from "@/core/posting-link"
import { WaitingWhy } from "@/core/waiting-why"
import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { usePoll } from "@/lib/use-poll"

const allAccounts = () => core.jobAccounts()

export function CoreNeedsYou({ jobs, onDecided }: { jobs: Waiting[]; onDecided: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [decided, setDecided] = useState(false)
  const accounts = usePoll(allAccounts, 10_000)

  const decide = async (item: Waiting, command: Parameters<typeof core.decide>[0], note: string, said: string) => {
    setBusy(`${command}:${item.job.id}`)
    try {
      await core.decide(command, item.job.id, note)
      setDecided(command !== "skip_job")
      setNotice({ tone: "info", title: said, text: `${item.job.company}, ${item.job.role}` })
    } catch (error) {
      setNotice({ tone: "error", title: "That did not work", text: errorText(error) })
    } finally {
      setBusy(null)
      await onDecided()
    }
  }

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <NoticeAlert notice={notice} />
      {jobs.length > 1 ? <p className="text-muted-foreground text-sm">{jobs.length} jobs wait for you.</p> : null}
      {decided && notice?.tone === "info" ? <WaitingForAgent /> : null}
      {jobs.length > 0 ? (
        <ul className="flex flex-col gap-4" aria-label="Jobs waiting for your decision">
          {jobs.map((item) => (
            <li key={item.job.id}>
              <WaitingCard item={item} accounts={(accounts.data?.uses ?? []).filter((u) => u.job.id === item.job.id)} busy={busy} onDecided={onDecided} onDecide={(command, note, said) => void decide(item, command, note, said)} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function WaitingCard({ item, accounts, busy, onDecide, onDecided }: { item: Waiting; accounts: AccountUse[]; busy: string | null; onDecided: () => Promise<void>; onDecide: (command: Parameters<typeof core.decide>[0], note: string, said: string) => void }) {
  const [note, setNote] = useState("")
  const asks = item.approval === "asked"
  const spinning = (command: string) => busy === `${command}:${item.job.id}`
  return (
    <Card id={`job-${item.job.id}`}>
      <CardHeader>
        <CardTitle>{item.job.company}, {item.job.role}</CardTitle>
        <CardDescription>Stopped at {item.stoppedAt.replace("_", " ")}</CardDescription>
        <CardAction>
          <Badge variant="outline">{asks ? "Asks for approval" : "Needs you"}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <PostingLink url={item.job.url} jobId={item.job.id} />
        <WaitingWhy why={item.why} />
        <JobAccounts uses={accounts} />
        {asks ? <Letter jobId={item.job.id} onDecided={onDecided} /> : null}
        {asks ? null : <Textarea aria-label={`Note on ${item.job.company}`} placeholder="Note for the record (optional)" value={note} onChange={(e) => setNote(e.target.value)} />}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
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
      </CardFooter>
    </Card>
  )
}
