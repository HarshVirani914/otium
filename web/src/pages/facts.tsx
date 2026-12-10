// Profile and stories: the facts every application is written from, as the core keeps
// them: the profile, the stories as evidence and the older story cards. Owns the list, the
// import and the export; a text file is edited in core/facts, a story in core/story.

import { useState } from "react"
import { DownloadIcon, UploadIcon } from "lucide-react"

import { Confirm } from "@/components/confirm"
import { NoticeAlert, PageHeader, errorText, type Notice } from "@/components/frame"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { core } from "@/core/api"
import { Fact } from "@/core/facts"
import { StoryEvidence } from "@/core/story"
import { Warning } from "@/core/story-view"
import { usePoll } from "@/lib/use-poll"

const nameOf = (path: string) => (path.startsWith("stories/") ? path.slice("stories/".length).replace(/\.yml$/, "") : "Profile")

export function FactsPage() {
  const list = usePoll(core.facts, 10000)
  const stories = usePoll(core.stories, 10000)
  const weak = usePoll(core.storyWarnings, 10000)
  const [picked, setPicked] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  /** Raised after an import, which may have moved the open fact on. */
  const [read, setRead] = useState(0)
  const facts = list.data?.facts ?? []
  const kept = stories.data?.stories ?? []
  const warnings = weak.data?.warnings ?? []
  const unbacked = warnings.flatMap((w) => (w.skill ? [w.skill] : []))
  const profile = facts.filter((f) => !f.path.startsWith("stories/"))
  const cards = facts.filter((f) => f.path.startsWith("stories/"))
  const story = kept.find((s) => `story:${s.id}` === picked)
  const open = story ? undefined : (facts.find((f) => f.path === picked) ?? facts[0])
  // With no file taken in, the stories are all there is to show.
  const shown = story ?? (open ? undefined : kept[0])
  const reload = async () => {
    await Promise.all([stories.refresh(), weak.refresh()])
  }

  const item = (key: string, label: string, version: number, current: boolean, count = 0) => (
    <Button key={key} variant={current ? "secondary" : "ghost"} aria-current={current} className="h-auto w-full flex-col items-start gap-0.5 py-2 text-left" onClick={() => setPicked(key)}>
      <span className="max-w-full truncate">{label}</span>
      <span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
        version {version}
        {count ? <Badge className="bg-warning text-warning-foreground">{count === 1 ? "1 warning" : `${count} warnings`}</Badge> : null}
      </span>
    </Button>
  )
  const heading = (text: string) => <h2 className="px-2.5 pt-3 pb-1 text-xs font-medium text-muted-foreground first:pt-0">{text}</h2>

  const act = async (key: string, work: () => Promise<string>) => {
    setBusy(key)
    setNotice(null)
    try {
      setNotice({ tone: "info", title: "Done", text: await work() })
      await list.refresh()
    } catch (error) {
      setNotice({ tone: "error", title: "That did not work", text: errorText(error) })
    } finally {
      setBusy(null)
    }
  }
  const bring = () =>
    act("import", async () => {
      const { added } = await core.importFacts()
      setRead((n) => n + 1)
      return `${added.length} taken in. No file was changed, and none is read again.`
    })
  const write = () =>
    act("export", async () => {
      const { folder, written, backups } = await core.exportFacts()
      return written.length === 0 ? `Your files in ${folder} already say the same.` : `${written.length} written into ${folder}${backups.length ? `; ${backups.length} replaced files kept beside them` : ""}.`
    })

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader title="Profile and stories">The facts every CV, letter and answer is written from. Only you change them; each change you approve is a version.</PageHeader>
        <div className="flex gap-2">
          {facts.length === 0 ? (
            <Button variant="outline" disabled={busy !== null} onClick={() => void bring()}>
              {busy === "import" ? <Spinner data-icon="inline-start" /> : <DownloadIcon data-icon="inline-start" />}
              Start from my files
            </Button>
          ) : null}
          {facts.length > 0 ? (
            <Confirm title="Write the approved versions into your files?" about="Each file that is replaced is kept beside it." confirm="Export" onConfirm={() => void write()}>
              <Button variant="outline" disabled={busy !== null}>
                {busy === "export" ? <Spinner data-icon="inline-start" /> : <UploadIcon data-icon="inline-start" />}
                Export a backup
              </Button>
            </Confirm>
          ) : null}
        </div>
      </div>
      <NoticeAlert notice={notice ?? (list.error ?? stories.error ?? weak.error ? { tone: "error", title: "Could not load your facts", text: (list.error ?? stories.error ?? weak.error)! } : null)} />
      {!list.data && !list.error ? <Skeleton className="h-96" /> : null}
      {list.data && stories.data && !open && !shown ? (
        <Empty className="flex-none border">
          <EmptyHeader>
            <EmptyTitle>No profile yet</EmptyTitle>
            <EmptyDescription>No run starts without one. Start from the profile and story cards in your data folder: they are read once, and from then on you change them here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      {unbacked.length ? (
        <div className="max-w-3xl rounded-lg border p-3">
          <Warning>
            No fact backs {unbacked.length === 1 ? "this skill" : `these ${unbacked.length} skills`} of your profile: {unbacked.join(", ")}. Add it as a tool to a fact that shows it.
          </Warning>
        </div>
      ) : null}
      {open || shown ? (
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <nav aria-label="Facts" className="flex flex-col gap-1">
            {profile.map((f) => item(f.path, nameOf(f.path), f.version, f.path === open?.path))}
            {heading("Stories")}
            {kept.map((s) => item(`story:${s.id}`, s.id, s.version, s.id === shown?.id, warnings.filter((w) => w.story === s.id).length))}
            {stories.data && kept.length === 0 ? (
              <p className="px-2.5 text-sm text-muted-foreground">
                None yet.{" "}
                <a href="#story-moves" className="underline underline-offset-4">
                  Move your story cards
                </a>{" "}
                to keep them as facts.
              </p>
            ) : null}
            {cards.length ? heading("Story cards (older text form)") : null}
            {cards.map((f) => item(f.path, nameOf(f.path), f.version, f.path === open?.path))}
          </nav>
          {shown ? (
            <StoryEvidence key={shown.id} id={shown.id} warnings={warnings.filter((w) => w.story === shown.id)} onChanged={reload} />
          ) : open ? (
            <Fact key={`${open.path}:${read}`} path={open.path} onChanged={list.refresh} />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
