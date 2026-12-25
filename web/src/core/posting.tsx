// What a posting says, as the job list keeps it: its facts, where it is found, and its text. Used
// beside the job list and where the jobs are shown one at a time.

import type { ReactNode } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import type { FoundJob } from "@/core/api"
import { dayOf } from "@/core/ages"
import { payOf, said } from "@/core/found-words"

const web = (url: string): boolean => /^https?:\/\//i.test(url)

/** `text` is null while it is being read. */
export function Posting({ job, text }: { job: FoundJob; text: string | null }) {
  const facts: [string, ReactNode][] = [
    ["Kind of job", said(job.kind)],
    ["Level", said(job.level)],
    ["Work mode", said(job.workMode)],
    ["Pay", payOf(job.salary)],
    ["German asked for", said(job.german)],
    ["Language", said(job.language)],
    ["Posted", job.postedAt ? dayOf(job.postedAt) : said(null)],
    ["First found", dayOf(job.firstSeen)],
    ["Last seen", dayOf(job.lastSeen)],
  ]
  return (
    <>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-x-6 gap-y-3.5">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-[0.875rem] text-muted-foreground">{name}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <ul aria-label="Links" className="flex flex-wrap gap-x-5 gap-y-1.5 font-semibold">
        {job.links.filter((l) => web(l.url)).map((l) => (
          <li key={l.url}>
            <a className="underline" href={l.url} target="_blank" rel="noopener noreferrer">{l.companyPage ? `The company's own page (${said(l.source)})` : `Open on ${said(l.source)}`}</a>
          </li>
        ))}
      </ul>
      {text === null ? <Skeleton className="h-40" /> : <p className="max-w-[68ch] text-base leading-7 break-words whitespace-pre-line">{text || "This source gave no text. Open the job to read it."}</p>}
    </>
  )
}
