// The PDFs written for one job, each opened in a new tab; nothing is changed here.

import { useState } from "react"
import { FileTextIcon } from "lucide-react"

import { NoticeAlert } from "@/components/frame"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { core } from "@/core/api"
import { openPdf } from "@/lib/open-pdf"
import { usePoll } from "@/lib/use-poll"

export const LABELS: Record<string, string> = { "cv.pdf": "CV", "cover-letter.pdf": "Cover letter" }

export function JobDocuments({ jobId }: { jobId: string }) {
  const list = usePoll(() => core.jobDocuments(jobId), 10_000)
  const [busy, setBusy] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const files = list.data?.files ?? []
  if (files.length === 0) return null

  const open = async (file: string) => {
    setBusy(file)
    try {
      const { content } = await core.jobDocument(jobId, file)
      openPdf(content)
      setFailure(null)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium">Documents</h3>
      <div className="flex flex-wrap gap-2">
        {files.map(({ file }) => (
          <Button key={file} variant="outline" size="sm" disabled={busy !== null} onClick={() => void open(file)}>
            {busy === file ? <Spinner data-icon="inline-start" /> : <FileTextIcon data-icon="inline-start" />}
            {LABELS[file] ?? file}
          </Button>
        ))}
      </div>
      <NoticeAlert notice={failure ? { tone: "error", title: "Could not open the document", text: failure } : null} />
    </section>
  )
}
