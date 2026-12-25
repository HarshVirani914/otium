// Employer replies on the Applications page: when the mailbox was last read, asking for a read, and
// placing the mails the service could not tie to one application.

import { useState } from "react"

import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { core, type Reply } from "@/core/api"
import { whenSaid } from "@/core/track-words"
import { usePoll } from "@/lib/use-poll"
import { Button } from "@/ui/button"

const READS: Record<Reply["class"], string> = { confirmation: "a confirmation", rejection: "a rejection", "interview-invite": "an interview invite", other: "a reply" }

export function Replies({ onChanged }: { onChanged: () => Promise<void> }) {
  const list = usePoll(core.replies, 5000)
  const [notice, setNotice] = useState<Notice>(null)
  const now = new Date()
  const mail = list.data?.mail
  const asking = !!mail?.requestedAt && (!mail.readAt || mail.requestedAt > mail.readAt)
  const open = list.data?.replies.filter((r) => r.outcome === "to_confirm") ?? []

  const run = async (work: () => Promise<unknown>) => {
    try {
      await work()
      setNotice(null)
      await Promise.all([list.refresh(), onChanged()])
    } catch (error) {
      setNotice({ tone: "error", title: "That did not work", text: errorText(error) })
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-label="Employer replies">
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-[0.875rem] text-muted-foreground">
        <span role="status">
          {asking ? "Waiting for the Otium service to read the mailbox." : mail?.readAt ? `Mailbox last read: ${whenSaid(mail.readAt, now)}` : mail ? "The mailbox has not been read yet." : ""}
        </span>
        <Button look="quiet" className="-mx-3 underline" disabled={asking} onClick={() => run(core.readReplies)}>Read the mail now</Button>
      </div>
      <NoticeAlert notice={notice ?? (mail?.error ? { tone: "error", title: "The mailbox could not be read", text: mail.error } : null)} />
      {open.map((reply) => (
        <section key={reply.id} aria-labelledby={`reply-${reply.id}`} className="on-notice flex flex-col gap-3 rounded-2xl bg-background p-5 text-foreground">
          <div>
            <h2 id={`reply-${reply.id}`} className="text-xl leading-tight font-bold">Which application is this mail about?</h2>
            <p className="mt-1 text-sm break-words">From {reply.from}, {whenSaid(reply.receivedAt, now)}. It reads as {READS[reply.class]}.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {reply.candidates.map((c) => (
              <Button key={c.id} className="max-w-full py-2 text-left whitespace-normal" onClick={() => run(() => core.settleReply(reply.id, c.id))}>{c.company}, {c.role}</Button>
            ))}
            <Button look="quiet" className="underline" onClick={() => run(() => core.settleReply(reply.id))}>None of these</Button>
          </div>
        </section>
      ))}
    </section>
  )
}
