// The PDFs written for one job, each opened as openPdf does; nothing is changed here.

import { useState } from "react"

import { errorText } from "@/components/frame"
import { core } from "@/core/api"
import { openPdf } from "@/lib/open-pdf"
import { usePoll } from "@/lib/use-poll"
import { Button } from "@/ui/button"

export const LABELS: Record<string, string> = { "cv.pdf": "CV", "cover-letter.pdf": "Cover letter" }

export function JobDocuments({ jobId, title }: { jobId: string; title: string }) {
  const list = usePoll(() => core.jobDocuments(jobId), 10_000)
  const [failure, setFailure] = useState<string | null>(null)
  const files = list.data?.files ?? []
  if (files.length === 0) return null
  const open = async (file: string) => {
    try {
      await openPdf((await core.jobDocument(jobId, file)).content, LABELS[file] ?? file)
      setFailure(null)
    } catch (error) {
      setFailure(errorText(error))
    }
  }
  return (
    <section>
      <h3 className="font-bold">{title}</h3>
      <div className="-ml-3 flex flex-wrap">
        {files.map(({ file }) => (
          <Button key={file} look="quiet" className="font-medium underline" onClick={() => open(file)}>{LABELS[file] ?? file}</Button>
        ))}
      </div>
      {failure ? <p role="alert" className="text-destructive">{failure}</p> : null}
    </section>
  )
}
