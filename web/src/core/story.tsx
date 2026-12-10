// One story of the evidence store on the Profile and stories page: what it holds, what is
// weak in it and its versions. Owns which version is shown and which item is being edited;
// every save is a new version, which the commands check.

import { useCallback, useEffect, useState } from "react"
import { PencilIcon, PlusIcon } from "lucide-react"

import { NoticeAlert, clock, errorText, type Notice } from "@/components/frame"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { core, type Story, type StoryDetail, type StoryWarning } from "@/core/api"
import { StoryItemSheet, type Editing } from "@/core/story-item"
import { StoryView, type StoryPart } from "@/core/story-view"

const NAMES: Record<StoryPart, string> = { fact: "fact", facet: "facet", absence: "never-claim item" }

export function StoryEvidence({ id, warnings, onChanged }: { id: string; warnings: StoryWarning[]; onChanged: () => Promise<void> }) {
  const [detail, setDetail] = useState<StoryDetail | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [notice, setNotice] = useState<Notice>(null)

  const read = useCallback(
    async (version?: number) => {
      setNotice(null)
      try {
        setDetail(await core.story(id, version))
      } catch (error) {
        setNotice({ tone: "error", title: "Could not read the story", text: errorText(error) })
      }
    },
    [id],
  )
  useEffect(() => {
    void read()
  }, [read])

  if (!detail) return notice ? <NoticeAlert notice={notice} /> : <Skeleton className="h-96 w-full" />
  const newest = detail.versions[0]!.version
  const old = detail.version !== newest

  // A refusal is thrown to the sheet, which stays open with what was typed.
  const save = async (story: Story, note: string) => {
    const saved = await core.saveStory(story, detail.version, note)
    setDetail(saved)
    setEditing(null)
    setNotice({ tone: "info", title: `Saved as version ${saved.version}`, text: "Letters written from now on use it. What was already sent stays as it was." })
    await onChanged()
  }

  return (
    <section className="flex min-w-0 max-w-3xl flex-col gap-4" aria-label={`Story ${id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-medium">{id}</h2>
        <Badge variant="outline">
          version {detail.version}
          {old ? ", earlier" : ""}
        </Badge>
        {old ? (
          <Button variant="outline" size="sm" onClick={() => void read()}>
            Back to the one in use
          </Button>
        ) : null}
      </div>
      <NoticeAlert notice={notice} />
      <StoryView
        story={detail.story}
        warnings={old ? [] : warnings}
        add={
          old
            ? undefined
            : (part) => (
                <Button variant="ghost" size="sm" onClick={() => setEditing({ part, index: null })}>
                  <PlusIcon data-icon="inline-start" />
                  Add {NAMES[part]}
                </Button>
              )
        }
        action={
          old
            ? undefined
            : (part, index) => (
                <Button variant="ghost" size="icon-sm" aria-label={`Edit ${NAMES[part]} ${index + 1}`} onClick={() => setEditing({ part, index })}>
                  <PencilIcon />
                </Button>
              )
        }
      />
      <section className="flex flex-col gap-2 text-sm">
        <h3 className="border-b pb-1 font-medium">Versions</h3>
        <ul className="flex flex-col">
          {detail.versions.map((v) => (
            <li key={v.version}>
              <Button variant={v.version === detail.version ? "secondary" : "ghost"} size="sm" aria-current={v.version === detail.version} className="h-auto w-full justify-start gap-2 py-1.5 text-left font-normal whitespace-normal" onClick={() => void read(v.version)}>
                <span className="shrink-0 font-medium">
                  {v.version}
                  {v.version === newest ? " (in use)" : ""}
                </span>
                <span className="shrink-0 text-muted-foreground">{clock(v.at)}</span>
                <span className="min-w-0 break-words">{v.note}</span>
              </Button>
            </li>
          ))}
        </ul>
      </section>
      {editing ? <StoryItemSheet key={`${editing.part}:${editing.index}`} story={detail.story} editing={editing} onClose={() => setEditing(null)} onSave={save} /> : null}
    </section>
  )
}
