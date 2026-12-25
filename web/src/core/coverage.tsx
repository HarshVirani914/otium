// How many of a posting's keywords the closest base CV has, beside a job of the job list. Without
// an approved base CV it says that one is needed first.

import { useEffect, useState } from "react"

import { core } from "@/core/api"
import { coverageOf, type Matched } from "@/core/cv-words"

export function Coverage({ job }: { job: string }) {
  const [matched, setMatched] = useState<Matched | null>(null)
  useEffect(() => {
    let wanted = true
    setMatched(null)
    // Left out when it cannot be read: making the documents says what is wrong.
    core.matchKeywords(job).then((m) => wanted && setMatched(m), () => {})
    return () => {
      wanted = false
    }
  }, [job])
  if (!matched) return null
  const coverage = coverageOf(matched)
  if (!coverage) return <p>Otium needs a base CV before it can write one for this job. <a className="font-semibold underline" href="#cvs">Approve a base CV</a></p>
  return (
    <div className="break-words">
      <p className="font-semibold">{coverage.said}</p>
      {coverage.lacking.length > 0 ? <p className="text-muted-foreground">It does not have {coverage.lacking.join(", ")}.</p> : null}
    </div>
  )
}
