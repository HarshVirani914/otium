// The link to a job's posting. The address comes from job boards, agents and imported rows,
// so only a web address is made a link. With a job it opens in the agent's own browser window,
// where the logins and the half-filled form are (show_tab); the plain link stays for this browser.

import { useState } from "react"
import { AppWindowIcon, ExternalLinkIcon } from "lucide-react"

import { errorText } from "@/components/frame"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { core } from "@/core/api"
import { cn } from "@/lib/utils"

const web = (url: string): boolean => /^https?:\/\//i.test(url)

export function PostingLink({ url, jobId, className }: { url: string; jobId?: string; className?: string }) {
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ error: boolean; text: string } | null>(null)
  if (!jobId && !web(url)) return null
  const link = (label: string, own: string) => (
    <a href={url} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1.5 self-start underline", own)}>
      <ExternalLinkIcon aria-hidden className="size-3.5" />
      {label}
    </a>
  )
  if (!jobId) return link("Open the posting", className ?? "")

  const show = async () => {
    setBusy(true)
    try {
      const shown = await core.showTab(jobId)
      setSaid({ error: false, text: shown.shown === "tab" ? "Brought to the front of the agent's browser." : "Opened in a new tab of the agent's browser." })
    } catch (error) {
      setSaid({ error: true, text: errorText(error) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={cn("flex flex-col items-start gap-1", className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void show()}>
          {busy ? <Spinner data-icon="inline-start" /> : <AppWindowIcon data-icon="inline-start" />}
          Open in the agent's browser
        </Button>
        {web(url) ? link("Open in this browser", "text-xs text-muted-foreground") : null}
      </div>
      {said ? <p role={said.error ? "alert" : "status"} className={cn("text-xs", said.error ? "text-destructive" : "text-muted-foreground")}>{said.text}</p> : null}
    </div>
  )
}
