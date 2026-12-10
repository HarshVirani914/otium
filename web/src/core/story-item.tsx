// The sheet that adds, changes or removes one fact, facet or never-claim item of a story.
// Owns the unsaved draft and turns it into the whole story to save; the command decides
// whether it fits.

import { useState, type FormEvent } from "react"
import { SaveIcon, Trash2Icon } from "lucide-react"

import { Choice } from "@/components/choice"
import { Confirm } from "@/components/confirm"
import { NoticeAlert, errorText } from "@/components/frame"
import { TagInput } from "@/components/tag-input"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import type { Story } from "@/core/api"
import type { StoryPart } from "@/core/story-view"

/** Which item the sheet is on; no index for a new one. */
export type Editing = { part: StoryPart; index: number | null }

type Fact = Story["facts"][number]
type Facet = Story["facets"][number]
type Basis = NonNullable<Fact["number"]>["basis"]

const KINDS = ["action", "tool", "number", "outcome", "constraint", "lesson"]
const NO_NUMBER = { value: "", meaning: "", basis: "measured" as Basis, source: "" }

/** An id from the first words of a new fact, which no other fact of the story has. */
function idFor(says: string, taken: string[]): string {
  const base = (says.toLowerCase().match(/[a-z0-9]+/g) ?? []).slice(0, 4).join("-").slice(0, 60) || "fact"
  let id = base
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`
  return id
}

const put = <T,>(list: T[], index: number | null, item: T): T[] => (index === null ? [...list, item] : list.map((x, i) => (i === index ? item : x)))
const without = <T,>(list: T[], index: number): T[] => list.filter((_, i) => i !== index)

const TITLES: Record<StoryPart, string> = { fact: "fact", facet: "facet", absence: "never-claim item" }

export function StoryItemSheet({ story, editing, onClose, onSave }: { story: Story; editing: Editing; onClose: () => void; onSave: (story: Story, note: string) => Promise<void> }) {
  const { part, index } = editing
  const [fact, setFact] = useState<Fact>(() => (part === "fact" && index !== null ? story.facts[index]! : { id: "", says: "", kind: "action", tools: [], qualifiers: [] }))
  const [number, setNumber] = useState(() => fact.number ?? NO_NUMBER)
  const [facet, setFacet] = useState<Facet>(() => (part === "facet" && index !== null ? story.facets[index]! : { name: "", facts: [] }))
  const [absence, setAbsence] = useState(() => (part === "absence" && index !== null ? story.absences[index]! : ""))
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const complete =
    part === "fact"
      ? fact.says.trim() !== "" && (fact.kind !== "number" || (number.value.trim() !== "" && number.meaning.trim() !== ""))
      : part === "facet"
        ? facet.name.trim() !== "" && facet.facts.length > 0
        : absence.trim() !== ""

  const changed = (): Story => {
    if (part === "facet") return { ...story, facets: put(story.facets, index, facet) }
    if (part === "absence") return { ...story, absences: put(story.absences, index, absence.trim()) }
    const { number: _, ...rest } = fact
    const id = fact.id || idFor(fact.says, story.facts.map((f) => f.id))
    return { ...story, facts: put(story.facts, index, { ...rest, id, ...(fact.kind === "number" ? { number } : {}) }) }
  }

  const removed = (at: number): Story => {
    if (part === "facet") return { ...story, facets: without(story.facets, at) }
    if (part === "absence") return { ...story, absences: without(story.absences, at) }
    const gone = story.facts[at]!.id
    // A facet that rested on this fact alone has nothing left to tell.
    const facets = story.facets.map((f) => ({ ...f, facts: f.facts.filter((id) => id !== gone) })).filter((f) => f.facts.length > 0)
    return { ...story, facts: without(story.facts, at), facets }
  }

  const send = async (next: Story) => {
    setBusy(true)
    setError(null)
    try {
      await onSave(next, note.trim())
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (complete && !busy) void send(changed())
  }
  // A story holds at least one fact.
  const removable = index !== null && !(part === "fact" && story.facts.length === 1)

  return (
    <Sheet open onOpenChange={(open) => !open && !busy && onClose()}>
      <SheetContent className="data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <SheetHeader>
            <SheetTitle>
              {index === null ? "Add" : "Edit"} {TITLES[part]}
            </SheetTitle>
            <SheetDescription>Saving makes a new version of {story.id}.</SheetDescription>
          </SheetHeader>
          <FieldGroup className="min-h-0 flex-1 gap-4 overflow-y-auto px-4 py-1">
            {error ? <NoticeAlert notice={{ tone: "error", title: "Not saved", text: error }} /> : null}
            {part === "fact" ? (
              <>
                <Field>
                  <FieldLabel htmlFor="fact-says">What is true</FieldLabel>
                  <Textarea id="fact-says" maxLength={2000} value={fact.says} onChange={(e) => setFact({ ...fact, says: e.target.value })} />
                  <FieldDescription>One thing, in English.</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="fact-kind">Kind</FieldLabel>
                  <Choice id="fact-kind" value={fact.kind} onChange={(kind) => setFact({ ...fact, kind })} options={KINDS.map((k) => ({ value: k, label: k }))} />
                </Field>
                {fact.kind === "number" ? (
                  <>
                    <Field>
                      <FieldLabel htmlFor="number-value">Number, as it may be written</FieldLabel>
                      <Input id="number-value" maxLength={300} placeholder="about 30" value={number.value} onChange={(e) => setNumber({ ...number, value: e.target.value })} />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="number-meaning">What it counts</FieldLabel>
                      <Input id="number-meaning" maxLength={300} value={number.meaning} onChange={(e) => setNumber({ ...number, meaning: e.target.value })} />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="number-basis">How you know it</FieldLabel>
                      <Choice id="number-basis" value={number.basis} onChange={(basis) => setNumber({ ...number, basis: basis as Basis })} options={[{ value: "measured", label: "measured" }, { value: "estimate", label: "estimate" }]} />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="number-source">Where it comes from</FieldLabel>
                      <Input id="number-source" maxLength={300} value={number.source} onChange={(e) => setNumber({ ...number, source: e.target.value })} />
                      <FieldDescription>Leave empty if you do not know; the story then shows a warning.</FieldDescription>
                    </Field>
                  </>
                ) : null}
                <Field>
                  <FieldLabel htmlFor="fact-tools">Tools</FieldLabel>
                  <TagInput id="fact-tools" placeholder="Add a tool" value={fact.tools} onChange={(tools) => setFact({ ...fact, tools })} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="fact-qualifiers">Qualifiers</FieldLabel>
                  <TagInput id="fact-qualifiers" placeholder="co-developed, in testing" value={fact.qualifiers} onChange={(qualifiers) => setFact({ ...fact, qualifiers })} />
                  <FieldDescription>Words that must go with the fact.</FieldDescription>
                </Field>
              </>
            ) : part === "facet" ? (
              <>
                <Field>
                  <FieldLabel htmlFor="facet-name">Name</FieldLabel>
                  <Input id="facet-name" maxLength={300} placeholder="evaluation rigour" value={facet.name} onChange={(e) => setFacet({ ...facet, name: e.target.value })} />
                </Field>
                <FieldSet>
                  <FieldLegend variant="label">Facts it rests on</FieldLegend>
                  {story.facts.map((f) => (
                    <Field key={f.id} orientation="horizontal">
                      <Checkbox
                        id={`facet-fact-${f.id}`}
                        checked={facet.facts.includes(f.id)}
                        onCheckedChange={(on) => setFacet({ ...facet, facts: story.facts.map((x) => x.id).filter((id) => (id === f.id ? on : facet.facts.includes(id))) })}
                      />
                      <FieldLabel htmlFor={`facet-fact-${f.id}`} className="font-normal">
                        {f.says}
                      </FieldLabel>
                    </Field>
                  ))}
                </FieldSet>
              </>
            ) : (
              <Field>
                <FieldLabel htmlFor="absence">What must never be claimed</FieldLabel>
                <Input id="absence" maxLength={300} placeholder="used in production" value={absence} onChange={(e) => setAbsence(e.target.value)} />
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="story-note">What you changed (optional)</FieldLabel>
              <Input id="story-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </FieldGroup>
          <SheetFooter className="flex-row justify-between">
            {removable ? (
              <Confirm title={`Remove this ${TITLES[part]}?`} about={part === "fact" ? "It also leaves every facet that names it. Earlier versions keep it." : "Earlier versions keep it."} confirm="Remove" onConfirm={() => void send(removed(index))}>
                <Button type="button" variant="ghost" disabled={busy}>
                  <Trash2Icon data-icon="inline-start" />
                  Remove
                </Button>
              </Confirm>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={busy || !complete}>
              {busy ? <Spinner data-icon="inline-start" /> : <SaveIcon data-icon="inline-start" />}
              Save as a new version
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
