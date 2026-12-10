// One structured story as the user reads it: its facts with their qualifiers and numbers,
// its facets and what must never be claimed. Shows only; the page around it decides.

import { Badge } from "@/components/ui/badge"
import type { Story } from "@/core/api"

const words = (value: string) => value.replaceAll("_", " ")

export function StoryView({ story }: { story: Story }) {
  const says = new Map(story.facts.map((f) => [f.id, f.says]))
  return (
    <div className="flex min-w-0 flex-col gap-4 text-sm">
      <p className="text-muted-foreground">{[story.kind, story.for_whom, story.dates, story.role, words(story.team)].filter(Boolean).join(" · ")}</p>
      <Part title="Facts">
        <ul className="flex flex-col divide-y">
          {story.facts.map((f) => (
            <li key={f.id} className="flex flex-col gap-1.5 py-2 first:pt-0 last:pb-0">
              <span>{f.says}</span>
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
            </li>
          ))}
        </ul>
      </Part>
      {story.facets.length ? (
        <Part title="Ways to tell it">
          <dl className="flex flex-col gap-2">
            {story.facets.map((facet) => (
              <div key={facet.name}>
                <dt className="font-medium">{facet.name}</dt>
                <dd className="text-muted-foreground">{facet.facts.map((id) => says.get(id) ?? id).join(" ")}</dd>
              </div>
            ))}
          </dl>
        </Part>
      ) : null}
      <Part title="Never claim">
        {story.absences.length ? (
          <ul className="list-disc pl-5">
            {story.absences.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Nothing listed.</p>
        )}
      </Part>
    </div>
  )
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium">{title}</h3>
      {children}
    </section>
  )
}
