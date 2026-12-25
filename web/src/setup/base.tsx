// The setup's step for the first base CV: Otium drafts one from the profile, and the user reads it
// as a sheet of paper and approves it. Further ones are made on the CVs page.

import { useEffect, useState } from "react"

import { errorText } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { core, type BaseCv, type ProfileAbout } from "@/core/api"
import { CvEdit } from "@/core/cv-edit"
import { CvPaper } from "@/core/cv-paper"
import { firstOpen } from "@/core/cv-words"
import { readProfile } from "@/core/profile-state"
import { TITLES } from "@/core/setup-words"
import type { StepProps } from "@/setup/setup"
import { Step } from "@/setup/step"
import { Button } from "@/ui/button"
import { TagField, TextField } from "@/ui/field"

const MOST_TITLES = 5

export function Base({ nav }: StepProps) {
  const [ready, setReady] = useState(false)
  const [base, setBase] = useState<BaseCv | null>(null)
  const [about, setAbout] = useState<ProfileAbout | null>(null)
  const [family, setFamily] = useState("")
  const [titles, setTitles] = useState<string[]>([])
  const [editing, setEditing] = useState(false)
  const [said, setSaid] = useState("")
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void (async () => {
      const [bases, { profile }] = await Promise.all([core.baseCvs(), readProfile()])
      // One that is approved is all this step asks for.
      const open = bases.find((b) => b.approved_version !== null) ?? firstOpen(bases)
      const wanted = profile.searches.find((s) => s.enabled && s.queries.length > 0)?.queries ?? []
      setAbout(profile.about)
      setFamily(wanted[0] ?? profile.about.headline)
      setTitles(wanted.slice(0, MOST_TITLES))
      if (open && open.latest_status !== "retired") setBase(await core.baseCv(open.id))
      setReady(true)
    })().catch((e) => setError(errorText(e)))
  }, [])
  if (!ready) return error ? <p role="alert" className="text-destructive">{error}</p> : <Skeleton className="h-96" />

  if (base && editing) {
    return <CvEdit base={base} onClose={() => setEditing(false)} onSaved={async (saved) => { setBase(saved); setSaid("Saved. Read it through once more."); setEditing(false) }} />
  }
  const draft = async () => {
    const { id, dropped } = await core.draftBase(family.trim(), titles)
    setBase(await core.baseCv(id))
    setSaid(dropped > 0 ? `${dropped === 1 ? "One line was" : `${dropped} lines were`} left out because nothing in your profile backs ${dropped === 1 ? "it" : "them"}.` : "")
    return false
  }
  const waits = base?.status === "draft"
  return (
    <Step
      // A screen of its own, so its heading takes the focus of the button that is gone.
      key={base ? "read" : "draft"}
      nav={nav}
      title={TITLES.base}
      about={base ? (waits ? "Read it through. Otium writes the CV for each job from this one, and only after your yes." : "You approved this one. Otium writes the CV for each job from it.") : "Otium drafts one CV from your profile. You read and approve it once, and every CV for a job is made from it."}
      go={base ? (waits ? "Approve it" : "Next") : "Draft it"}
      going={base ? "One moment" : "Writing, this can take a few minutes"}
      stuck={!base && family.trim() === ""}
      onGo={base ? async () => void (waits && (await core.approveBase(base))) : draft}
    >
      {base ? (
        <div className="flex flex-col items-start gap-4">
          <p role="status" className="empty:hidden">{said}</p>
          {waits ? <Button className="min-h-12 px-6" onClick={() => setEditing(true)}>Change the wording</Button> : null}
          <CvPaper base={base} about={about} />
        </div>
      ) : (
        <div className="flex max-w-2xl flex-col gap-4">
          <TextField name="Kind of job it is for" value={family} onChange={setFamily} />
          <TagField name="Titles it may use as a headline" values={titles} onChange={setTitles} placeholder="Type one and press Enter" />
        </div>
      )}
    </Step>
  )
}
