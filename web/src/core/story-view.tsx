// One structured story as the user reads it: its facts with their qualifiers and numbers,
// its facets and what must never be claimed. Shows only; the page around it decides what
// can be changed and what to warn about, through the slots it is given.

import type { ReactNode } from "react"
import { TriangleAlertIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import type { Story, StoryWarning } from "@/core/api"

const words = (value: string) => value.replaceAll("_", " ")

export type StoryPart = "fact" | "facet" | "absence"

export function StoryView({
  story,
  warnings = [],
  action,
  add,
}: {
  story: Story
  warnings?: StoryWarning[]
  /** What sits beside one item, found by its position in its list. */
  action?: (part: StoryPart, index: number) => ReactNode
  /** What sits at the head of a list. */
  add?: (part: StoryPart) => ReactNode
}) {
  const says = new Map(story.facts.map((f) => [f.id, f.says]))
  return (
    <div className="flex min-w-0 flex-col gap-5 text-sm">
      <p className="text-muted-foreground">{[story.kind, story.for_whom, story.dates, story.role, words(story.team)].filter(Boolean).join(" · ")}</p>
      <Part title="Facts" aside={add?.("fact")}>
        <ul className="flex flex-col divide-y">
          {story.facts.map((f, i) => (
            <li key={f.id} className="flex items-start gap-2 py-2 first:pt-0 last:pb-0">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="break-words">{f.says}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline">{f.kind}</Badge>
                  {f.qualifiers.map((q) => (
                    <Badge key={q} className="bg-warning text-warning-foreground">
                      {q}
                    </Badge>
                  ))}
                  {f.tools.map((t) => (
                    <Badge key={t} variant="secondary">
                      {t}
                    </Badge>
                  ))}
                </span>
                {f.number ? (
                  <span className="text-muted-foreground">
                    <span className="font-medium text-foreground">{f.number.value}</span>: {f.number.meaning} ({f.number.basis === "estimate" ? "estimate" : "measured"}, {f.number.source ? `from ${f.number.source}` : "no source given"})
                  </span>
                ) : null}
                {warnings
                  .filter((w) => w.facts.includes(f.id))
                  .map((w) => (
                    <Warning key={w.text}>{w.text}</Warning>
                  ))}
              </div>
              {action?.("fact", i)}
            </li>
          ))}
        </ul>
      </Part>
      {story.facets.length || add ? (
        <Part title="Ways to tell it" aside={add?.("facet")}>
          {warnings
            .filter((w) => w.kind === "no_facets")
            .map((w) => (
              <Warning key={w.text}>{w.text}</Warning>
            ))}
          {story.facets.length ? (
            <dl className="flex flex-col divide-y">
              {story.facets.map((facet, i) => (
                <div key={facet.name} className="flex items-start gap-2 py-2 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <dt className="font-medium">{facet.name}</dt>
                    <dd className="break-words text-muted-foreground">{facet.facts.map((id) => says.get(id) ?? id).join(" ")}</dd>
                  </div>
                  {action?.("facet", i)}
                </div>
              ))}
            </dl>
          ) : null}
        </Part>
      ) : null}
      <Part title="Never claim" aside={add?.("absence")}>
        {story.absences.length ? (
          <ul className="flex flex-col divide-y">
            {story.absences.map((a, i) => (
              <li key={a} className="flex items-start gap-2 py-2 first:pt-0 last:pb-0">
                <span className="min-w-0 flex-1 break-words">{a}</span>
                {action?.("absence", i)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Nothing listed.</p>
        )}
      </Part>
    </div>
  )
}

export function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-sm">
      <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
      <span className="min-w-0 break-words">
        <span className="sr-only">Warning: </span>
        {children}
      </span>
    </p>
  )
}

function Part({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex min-h-7 items-center justify-between gap-2 border-b pb-1">
        <h3 className="font-medium">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}
