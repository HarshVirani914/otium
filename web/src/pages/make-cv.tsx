// Make a CV: paste any posting and get a CV and letter for it, and the ones made before. Owns what
// is typed; reading the posting, writing and checking are the service's. Nothing here applies.

import { useState } from "react"

import { errorText } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { core } from "@/core/api"
import { dayOf } from "@/core/found-words"
import { ApplyWithMade, Made, RELOAD_MS, summaryOf } from "@/core/made-documents"
import { usePoll } from "@/lib/use-poll"
import { Button } from "@/ui/button"
import { Check, PickField } from "@/ui/choices"
import { AreaField, TextField } from "@/ui/field"
import { Fold } from "@/ui/fold"
import { Page } from "@/ui/page"

const READ = "read"
const KINDS = [
  { value: READ, label: "As the posting says" },
  { value: "full-time", label: "Full-time" },
  { value: "part-time", label: "Part-time" },
  { value: "working-student", label: "Working student" },
  { value: "internship", label: "Internship" },
  { value: "contract", label: "Contract" },
]
const LANGUAGES = [
  { value: READ, label: "As the posting is written" },
  { value: "en", label: "English" },
  { value: "de", label: "German" },
]
const EMPTY = { company: "", title: "", text: "", url: "", place: "", kind: READ, language: READ }

export function MakeCvPage() {
  const list = usePoll(() => core.madeDocuments(), RELOAD_MS)
  const [posting, setPosting] = useState(EMPTY)
  const [letter, setLetter] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [asked, setAsked] = useState<string | null>(null)
  const set = (field: keyof typeof EMPTY) => (value: string) => setPosting((p) => ({ ...p, [field]: value }))
  const { company, title, text } = posting

  const make = async () => {
    const given = Object.entries(posting).filter(([, value]) => value.trim() !== "" && value !== READ)
    try {
      const { id } = await core.makeDocuments({ posting: Object.fromEntries(given) as unknown as typeof EMPTY }, letter)
      setAsked(id)
      setPosting(EMPTY)
      setError(null)
      await list.refresh()
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <Page title="Make a CV" about="A CV and cover letter for any job, written from your approved base CV. Nothing is sent until you ask for it.">
      <form
        aria-label="The posting"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void make()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField name="Company" value={company} onChange={set("company")} />
          <TextField name="Job title" value={title} onChange={set("title")} />
        </div>
        <AreaField name="Text of the posting" value={text} onChange={set("text")} placeholder="Paste the whole posting" />
        <Fold title="More about the job, if the text does not say it">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField name="Place" value={posting.place} onChange={set("place")} />
            <TextField name="Link to the posting" type="url" value={posting.url} onChange={set("url")} />
            <PickField name="Kind of job" value={posting.kind} options={KINDS} onChange={set("kind")} />
            <PickField name="Language to write in" value={posting.language} options={LANGUAGES} onChange={set("language")} />
          </div>
        </Fold>
        <Check checked={letter} onChange={setLetter}>With a cover letter</Check>
        <Button type="submit" look="primary" className="self-start" disabled={!company.trim() || !title.trim() || !text.trim()}>{letter ? "Make a CV and letter" : "Make a CV"}</Button>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </form>

      <section aria-labelledby="made" className="flex flex-col gap-2">
        <h2 id="made" className="text-base font-medium">Made before</h2>
        {list.error ? <p role="alert" className="text-sm text-destructive">{list.error}</p> : null}
        {!list.data && !list.error ? <Skeleton className="h-24" /> : null}
        {list.data?.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet. Paste a posting above, or open a job under <a className="underline" href="#jobs">Jobs</a>.</p> : null}
        {list.data?.map((made) => (
          <Fold key={made.id} open={made.id === asked} title={`${made.title}, ${made.company}`} aside={dayOf(made.made_at ?? made.asked_at)}>
            <p className="mb-3 text-sm text-muted-foreground">{summaryOf(made)}</p>
            <Made made={made} onChange={list.refresh} />
            <div className="mt-3"><ApplyWithMade made={made} /></div>
          </Fold>
        ))}
      </section>
    </Page>
  )
}
