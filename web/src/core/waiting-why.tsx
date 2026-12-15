// Why a job waits for approval, made readable: the reasons the gate gave as one line, split up,
// grouped by document, with the problems of one sentence kept together. Shows only; the text
// and what holds a job are the service's.

import { useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

interface Problem {
  sentence: string | null
  notes: string[]
}

const GROUPS = [
  { prefix: "cover letter: ", title: "Cover letter" },
  { prefix: "CV: ", title: "CV" },
  { prefix: "", title: "Before sending" },
] as const

/** Splits at "; ", except inside a quoted sentence, which may hold one itself. */
function reasons(why: string): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < why.length; i++) {
    if (why[i] === "“") depth++
    else if (why[i] === "”") depth = Math.max(0, depth - 1)
    else if (depth === 0 && why.startsWith("; ", i)) {
      out.push(why.slice(from, i))
      from = i + 2
    }
  }
  out.push(why.slice(from))
  return out.filter(Boolean)
}

/** A reason that ends in a quoted sentence is a note on that sentence. */
function grouped(all: string[]): Problem[] {
  const found: Problem[] = []
  for (const reason of all) {
    const quoted = /^(.*?):\s*“(.*)”$/s.exec(reason)
    const sentence = quoted?.[2] ?? null
    const note = quoted?.[1] ?? reason
    const same = sentence ? found.find((p) => p.sentence === sentence) : undefined
    if (same) same.notes.push(note)
    else found.push({ sentence, notes: [note] })
  }
  return found
}

const SHOWN = 2

function Group({ title, problems }: { title: string; problems: Problem[] }) {
  const [all, setAll] = useState(false)
  const shown = all ? problems : problems.slice(0, SHOWN)
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 font-medium">
        {title}
        <Badge variant="secondary">{problems.length}</Badge>
      </h3>
      <ul className="flex flex-col gap-2">
        {shown.map((p, i) => (
          <li key={i} className="flex flex-col gap-1 rounded-md border p-3">
            {p.sentence ? <p>“{p.sentence}”</p> : null}
            <ul className={p.sentence ? "text-muted-foreground flex flex-col gap-0.5" : "flex flex-col gap-0.5"}>
              {p.notes.map((note, n) => (
                <li key={n}>{note.charAt(0).toUpperCase() + note.slice(1)}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {problems.length > SHOWN ? (
        <Button variant="ghost" size="sm" className="self-start" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show ${problems.length - SHOWN} more`}
        </Button>
      ) : null}
    </section>
  )
}

/** A reason the agent wrote as "Problem: … Your step: …", shown as two labelled parts; any other message as it is. */
function Message({ why }: { why: string }) {
  const parts = /^Problem:\s*(.*?)\s*Your step:\s*(.*)$/s.exec(why)
  if (!parts) return <p>{why}</p>
  return (
    <dl className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <dt className="font-medium">What stopped</dt>
        <dd className="text-muted-foreground">{parts[1]}</dd>
      </div>
      <div className="flex flex-col gap-1 rounded-md border p-3">
        <dt className="font-medium">What you do</dt>
        <dd>{parts[2]}</dd>
      </div>
    </dl>
  )
}

export function WaitingWhy({ why }: { why: string }) {
  const lead = /^approve(?: before submitting)?:\s*/.exec(why)
  if (!lead) return <Message why={why} />
  let left = reasons(why.slice(lead[0].length))
  const groups = GROUPS.map(({ prefix, title }) => {
    const mine = left.filter((r) => r.startsWith(prefix))
    left = left.filter((r) => !r.startsWith(prefix))
    return { title, problems: grouped(mine.map((r) => r.slice(prefix.length))) }
  }).filter((g) => g.problems.length > 0)
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <Group key={g.title} {...g} />
      ))}
    </div>
  )
}
