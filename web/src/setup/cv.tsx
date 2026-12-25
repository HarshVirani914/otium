// The setup's step for the user's own CV: a file is read into entries, and only those the user ticks
// go into the profile. Editing them, and typing them in by hand, is the Profile page's.

import { useEffect, useState } from "react"
import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input"
import { FileUpIcon } from "lucide-react"

import { errorText } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { core } from "@/core/api"
import { periodOf } from "@/core/cv-words"
import { changeProfile, readProfile, type Credential, type Profile, type Project, type School, type Work } from "@/core/profile-state"
import { tickedAtFirst, TITLES, withRead, type ReadCv } from "@/core/setup-words"
import { asBase64 } from "@/lib/files"
import type { StepProps } from "@/setup/setup"
import { Step } from "@/setup/step"
import { Button } from "@/ui/button"
import { Check } from "@/ui/choices"
import { TextField } from "@/ui/field"

type Read = ReadCv<Work, Project, School, Credential>
const KINDS = [".pdf", ".docx", ".doc", ".txt", ".md"]
const MOST_BYTES = 10_000_000

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`

export function Cv({ nav }: StepProps) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [read, setRead] = useState<Read | null>(null)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [reading, setReading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    readProfile().then((kept) => setProfile(kept.profile), (e: Error) => setError(e.message))
  }, [])

  const take = async (file: File) => {
    setReading(file.name)
    setError(null)
    try {
      const found = await core.readCv(file.name, await asBase64(file))
      setRead(found)
      setTicked(tickedAtFirst(found))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setReading(null)
    }
  }
  const save = async () => {
    if (!read) return
    setProfile((await changeProfile((p) => withRead(p, read, ticked))).profile)
  }
  if (!profile) return error ? <p role="alert" className="text-destructive">{error}</p> : <Skeleton className="h-96" />

  const has = profile.experience.length + profile.projects.length + profile.education.length > 0
  return (
    // Another screen of the same step, so its heading takes the focus of the button that is gone.
    <Step key={read ? "found" : "file"} nav={nav} title={TITLES.cv} about={read ? "Tick what is true. What stays unticked is not used; you can add it in your own words later, under Profile." : "Otium reads it into your profile. It copies what stands there and adds nothing, so look it over once."} stuck={reading !== null || (!read && !has)} go={read ? "Use what is ticked" : "Next"} onGo={save}>
      {read ? (
        <Found read={read} ticked={ticked} onTick={(key, on) => setTicked((t) => { const next = new Set(t); if (on) next.add(key); else next.delete(key); return next })} onAbout={(about) => setRead({ ...read, about })} />
      ) : (
        <div className="flex max-w-2xl flex-col gap-4">
          {has ? <p>Your <a className="underline" href="#profile">profile</a> already holds {many(profile.experience.length, "job", "jobs")}, {many(profile.projects.length, "project", "projects")} and {many(profile.education.length, "degree or course", "degrees or courses")}. A CV you add here only adds what is new.</p> : null}
          <FileInput accept={KINDS} maxSize={MOST_BYTES} disabled={reading !== null} onReject={() => setError("That file cannot be read. Give a PDF, Word or text file of at most 10 MB.")} onValueChange={([file]) => { if (file) void take(file) }}>
            <FileInputDropzone className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-foreground p-6 text-center data-dragging:bg-card data-drag-reject:border-destructive">
              <FileUpIcon aria-hidden className="size-8" />
              <p className="font-heading text-[1.375rem] leading-tight font-bold">{reading ? `Reading ${reading}` : "Drop your CV here"}</p>
              <p role="status">{reading ? "This can take a minute or two." : "PDF, Word or text"}</p>
              <FileInputTrigger render={<Button className="min-h-12 px-6" />}>Choose a file</FileInputTrigger>
            </FileInputDropzone>
          </FileInput>
          <p className="text-[0.875rem] text-muted-foreground">The file stays on this Mac. Its text goes to the model you chose for writing. Your email, phone, profile links, street and date of birth are taken out first where Otium recognises them.</p>
          <p>No CV at hand? <a className="font-semibold underline" href="#profile/work">Type it in on the Profile page</a>, then come back here.</p>
        </div>
      )}
      {error ? <p role="alert" className="max-w-[62ch] break-words text-destructive">{error}</p> : null}
    </Step>
  )
}

const ABOUT = [["name", "Name", "name"], ["city", "City", "address-level2"], ["email", "Email", "email"], ["phone", "Phone", "tel"], ["linkedin", "LinkedIn", "url"], ["github", "GitHub", "url"]] as const

function Found({ read, ticked, onTick, onAbout }: { read: Read; ticked: ReadonlySet<string>; onTick: (key: string, on: boolean) => void; onAbout: (about: Read["about"]) => void }) {
  const tick = (key: string) => ({ checked: ticked.has(key), onChange: (on: boolean) => onTick(key, on) })
  const line = (...parts: string[]) => parts.filter(Boolean).join(", ")
  return (
    <div className="flex max-w-2xl flex-col gap-7">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-heading text-xl font-bold">You</legend>
        {ABOUT.map(([field, name, complete]) => <TextField key={field} name={name} autoComplete={complete} value={read.about[field]} onChange={(v) => onAbout({ ...read.about, [field]: v })} />)}
      </fieldset>
      <Group title="Work">{read.experience.map(({ entry: e, doubts }, i) => <Fact key={i} {...tick(`experience ${i}`)} title={line(e.title, e.company)} when={periodOf(e.start, e.end)} what={e.what} doubts={doubts} />)}</Group>
      <Group title="Projects">{read.projects.map(({ entry: e, doubts }, i) => <Fact key={i} {...tick(`projects ${i}`)} title={e.title} when={periodOf(e.start, e.end)} what={e.what} doubts={doubts} />)}</Group>
      <Group title="Education">{read.education.map(({ entry: e, doubts }, i) => <Fact key={i} {...tick(`education ${i}`)} title={line(e.degree, e.school)} when={line(periodOf(e.start, e.end), e.grade)} what={e.what} doubts={doubts} />)}</Group>
      <Group title="Certificates">{read.certifications.map(({ entry: e, doubts }, i) => <Fact key={i} {...tick(`certifications ${i}`)} title={line(e.name, e.issuer)} when={e.date} what="" doubts={doubts} />)}</Group>
      <Group title="Languages">{read.languages.map((l, i) => <Fact key={i} {...tick(`language ${i}`)} title={line(l.name, l.level)} when="" what="" doubts={[]} />)}</Group>
      {read.skills.length > 0 ? (
        <fieldset>
          <legend className="mb-2 font-heading text-xl font-bold">Skills</legend>
          <div className="grid gap-x-5 gap-y-1 sm:grid-cols-3">{read.skills.map((s) => <Check key={s} {...tick(`skill ${s}`)}><span className="break-words">{s}</span></Check>)}</div>
        </fieldset>
      ) : null}
      {read.left_out.length > 0 ? <p className="text-muted-foreground">Left out, as they do not stand in your CV: {read.left_out.join(", ")}.</p> : null}
    </div>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode[] }) {
  if (children.length === 0) return null
  return (
    <fieldset className="border-b-2 border-foreground">
      <legend className="mb-2 font-heading text-xl font-bold">{title}</legend>
      {children}
    </fieldset>
  )
}

function Fact({ checked, onChange, title, when, what, doubts }: { checked: boolean; onChange: (on: boolean) => void; title: string; when: string; what: string; doubts: string[] }) {
  return (
    <div className="border-t-2 border-foreground py-3">
      <Check checked={checked} onChange={onChange}><span className="text-base font-semibold break-words">{title || "Without a title"}</span></Check>
      <div className="flex flex-col gap-1 pl-6 break-words">
        {when ? <p className="text-muted-foreground">{when}</p> : null}
        {what ? <p className="whitespace-pre-line">{what}</p> : null}
        {doubts.length > 0 ? <p className="on-notice self-start rounded-xl bg-notice px-3 py-1 text-notice-foreground">Check this: {doubts.join(" ")}</p> : null}
      </div>
    </div>
  )
}
