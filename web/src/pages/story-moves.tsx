// Move story cards: each old card beside the structured story the agent proposed from it,
// for the user to approve or reject. Owns the picked card and the reason of a rejection;
// the commands check that a proposal loses nothing of the card.

import { useCallback, useEffect, useState } from "react"
import { ArrowRightLeftIcon, CheckIcon, XIcon } from "lucide-react"

import { Frame, PageHeader, Well } from "@/components/frame"
import { LoadState, NoticeAlert, Nothing, useAction, useLoad } from "@/components/shared"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { core, type CardLine, type CardMove } from "@/core/api"
import { StoryView } from "@/core/story-view"

const STATE: Record<CardLine["state"], string> = { proposed: "waits for you", not_moved: "not moved", moved: "moved" }
const ORDER: CardLine["state"][] = ["proposed", "not_moved", "moved"]

export function StoryMovesPage() {
  const { data, error, reload } = useLoad(core.cardMoves)
  const { busy, notice, run } = useAction(reload)
  const [picked, setPicked] = useState<string | null>(null)
  const cards = [...(data?.cards ?? [])].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))
  const open = cards.find((c) => c.id === picked) ?? cards[0]
  const count = cards.filter((c) => c.state === "moved").length

  return (
    <div className="flex min-w-0 max-w-6xl flex-col gap-5">
      <PageHeader title="Move story cards">
        Your agent turns each story card into single facts. Compare the two and approve what is right. Ask your agent to “move my story cards” to get proposals.
      </PageHeader>
      <NoticeAlert notice={notice} />
      <LoadState error={error} loading={data === null} />
      {data && !open ? <Nothing icon={ArrowRightLeftIcon} title="No story cards" text="Story cards appear here once you have taken them in on the Profile and stories page." /> : null}
      {data && open ? (
        <>
          <p className="text-sm text-muted-foreground">
            {count} of {cards.length} moved.
          </p>
          <nav aria-label="Story cards" className="flex flex-wrap gap-2">
            {cards.map((c) => (
              <Button
                key={c.id}
                variant={c.id === open.id ? "secondary" : "outline"}
                aria-pressed={c.id === open.id}
                onClick={() => {
                  // Pinned, so that a decision which reorders the list does not switch cards.
                  setPicked(c.id)
                }}
              >
                {c.id}
                <Badge variant={c.state === "proposed" ? "default" : "outline"}>{STATE[c.state]}</Badge>
              </Button>
            ))}
          </nav>
          <Card
            key={`${open.id}:${open.state}`}
            id={open.id}
            busy={busy}
            onApprove={(proposal) => {
              setPicked(open.id)
              void run("approve", async () => {
                await core.approveStory(proposal)
                return { tone: "info", title: "Approved", text: `${open.id} is now a story in your evidence store.` }
              })
            }}
            onReject={(proposal, why) => {
              setPicked(open.id)
              void run("reject", async () => {
                await core.rejectStory(proposal, why)
                return { tone: "info", title: "Rejected", text: `The card ${open.id} stays as it is.` }
              })
            }}
          />
        </>
      ) : null}
    </div>
  )
}

function Card({ id, busy, onApprove, onReject }: { id: string; busy: string | null; onApprove: (proposal: number) => void; onReject: (proposal: number, why: string) => void }) {
  const load = useCallback(() => core.cardMove(id), [id])
  const { data, error, reload } = useLoad<CardMove>(load)
  const [why, setWhy] = useState("")
  // A refused decision leaves the card open, perhaps with a newer proposal, so it is read again.
  useEffect(() => {
    if (busy === null) void reload()
  }, [busy, reload])
  if (!data) return <LoadState error={error} loading />
  const waiting = data.proposal

  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
      <Frame title="The story card" aside={`stories/${id}.yml`}>
        <Well className="flex flex-col gap-4">
          <pre className="whitespace-pre-wrap break-words font-mono text-xs">{data.card}</pre>
          {data.library.length ? (
            <section className="flex flex-col gap-2 text-sm">
              <h3 className="font-medium">Library sentences about it</h3>
              <ul className="flex flex-col gap-2">
                {data.library.map((s) => (
                  <li key={s.id} className="flex flex-col gap-1">
                    <span>{s.en || s.de}</span>
                    {s.angles.length ? <span className="text-muted-foreground">{s.angles.join(", ")}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </Well>
      </Frame>
      <Frame title={data.state === "moved" ? "Moved" : "Proposed story"}>
        <Well className="flex flex-col gap-4">
          {waiting ? (
            <>
              <StoryView story={waiting.story} />
              <Field>
                <FieldLabel htmlFor="reject-why">What is wrong, if you reject it (optional)</FieldLabel>
                <Input id="reject-why" maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} />
              </Field>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" disabled={busy !== null} onClick={() => onReject(waiting.proposal, why.trim())}>
                  {busy === "reject" ? <Spinner data-icon="inline-start" /> : <XIcon data-icon="inline-start" />}
                  Reject
                </Button>
                <Button disabled={busy !== null} onClick={() => onApprove(waiting.proposal)}>
                  {busy === "approve" ? <Spinner data-icon="inline-start" /> : <CheckIcon data-icon="inline-start" />}
                  Approve
                </Button>
              </div>
            </>
          ) : data.state === "moved" ? (
            <p className="text-sm text-muted-foreground">This story is in your evidence store. The card is kept as it was.</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              No proposal waits for this card.{data.rejected !== null ? ` You rejected the last one${data.rejected ? `: “${data.rejected}”` : ""}.` : ""} Ask your agent to move it.
            </p>
          )}
        </Well>
      </Frame>
    </div>
  )
}
