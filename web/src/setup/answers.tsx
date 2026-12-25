// The setup's step for what every form asks: the details typed into forms, how soon and where the
// user can work, and two questions employers ask that no profile field answers. All of it stands on
// the Profile page too, with the rarer fields.

import { useEffect, useState } from "react"

import { errorText } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { core, type Answers as Bank } from "@/core/api"
import { changeProfile, readProfile, type Profile } from "@/core/profile-state"
import { payKinds, TITLES } from "@/core/setup-words"
import type { StepProps } from "@/setup/setup"
import { Step } from "@/setup/step"
import { AreaField, NumberField, SwitchField, TagField, TextField } from "@/ui/field"

const QUESTIONS: { question: string; placeholder?: string }[] = [
  { question: "How did you hear about this job?", placeholder: "Through an online job search" },
  { question: "Do you need visa sponsorship?" },
]
const PAY: Record<string, string> = { full_time: "Pay you ask for, full-time", werkstudent: "Pay you ask for, working student", internship: "Pay you ask for, internship" }
const ME = [["name", "Your name", "name"], ["email", "Email", "email"], ["phone", "Phone", "tel"]] as const
/** A day no month has, so that a start is never moved to the next month's first unless the user asks for it. */
const NEVER = 32

const kept = (bank: Bank, question: string) => bank.answers.find((a) => a.questions.includes(question))

export function Answers({ nav }: StepProps) {
  const [p, setProfile] = useState<Profile | null>(null)
  const [asksMe, setAsksMe] = useState(false)
  const [given, setGiven] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void (async () => {
      const [{ profile }, bank] = await Promise.all([readProfile(), core.answers()])
      setAsksMe(ME.some(([field]) => profile.about[field].trim() === ""))
      setGiven(Object.fromEntries(QUESTIONS.map(({ question }) => [question, kept(bank, question)?.answer ?? ""])))
      const { availability: a, forms: f } = profile
      setProfile({
        ...profile,
        // Suggested from what was said before; shown, so that the user can change it.
        availability: { ...a, places: a.places.length > 0 ? a.places : (profile.searches.find((s) => s.enabled && s.places.length > 0)?.places ?? []) },
        forms: { ...f, city: f.city || profile.about.city, country: f.country || (profile.searches.find((s) => s.country)?.country ?? "") },
      })
    })().catch((e) => setError(errorText(e)))
  }, [])
  if (!p) return error ? <p role="alert" className="text-destructive">{error}</p> : <Skeleton className="h-96" />

  const { about, availability: a, forms: f } = p
  const me = (changes: Partial<Profile["about"]>) => setProfile({ ...p, about: { ...about, ...changes } })
  const when = (changes: Partial<Profile["availability"]>) => setProfile({ ...p, availability: { ...a, ...changes } })
  const put = (changes: Partial<Profile["forms"]>) => setProfile({ ...p, forms: { ...f, ...changes } })
  const pays = payKinds(p.searches)
  const empty = [
    ...(asksMe ? ME.map(([field]) => about[field]) : []),
    a.noticeDays === null ? "" : "said",
    ...pays.map((k) => f.salaryByRole[k] ?? ""),
    a.workPermit, f.street, f.postalCode, f.city, f.country,
    ...QUESTIONS.map(({ question }) => given[question] ?? ""),
  ].filter((v) => v.trim() === "").length

  const save = async () => {
    await changeProfile((now) => ({ ...now, about: { ...now.about, name: about.name, email: about.email, phone: about.phone }, availability: { ...a, monthEndCutoffDay: a.monthEndCutoffDay ?? NEVER }, forms: f }))
    const bank = await core.answers()
    for (const { question } of QUESTIONS) {
      const [was, now] = [kept(bank, question), (given[question] ?? "").trim()]
      if (now === (was?.answer ?? "") || (now === "" && !was)) continue
      if (!was) await core.saveAnswer(question, now, "")
      else if (now === "") await core.removeAnswer(was.id)
      else await core.editAnswer(was.id, { answer: now })
    }
  }
  return (
    <Step nav={nav} title={TITLES.answers} about="Otium fills these in exactly as you write them. Leave one empty, and a job that asks for it waits for you." onGo={save}>
      <div className="grid max-w-2xl gap-x-5 gap-y-4 sm:grid-cols-2">
        {asksMe ? ME.map(([field, name, complete]) => <TextField key={field} name={name} type={field === "email" ? "email" : undefined} autoComplete={complete} value={about[field]} onChange={(v) => me({ [field]: v })} />) : null}
        <NumberField name="Days from applying until you can start" value={a.noticeDays} onChange={(noticeDays) => when({ noticeDays })} placeholder="14" hint="0 when you can start at once" />
        {pays.map((k) => <TextField key={k} name={PAY[k] ?? k} value={f.salaryByRole[k] ?? ""} onChange={(v) => put({ salaryByRole: { ...f.salaryByRole, [k]: v } })} />)}
        <TagField name="Places you can work without moving" values={a.places} onChange={(places) => when({ places })} className="sm:col-span-2" />
        <SwitchField name="I would move for a job" checked={a.willRelocate} onChange={(willRelocate) => when({ willRelocate })} />
        <SwitchField name="I am a student" checked={a.enrolled} onChange={(enrolled) => when({ enrolled })} />
        {a.enrolled ? (
          <>
            <TextField name="Enrolled until" value={a.studentUntil} onChange={(studentUntil) => when({ studentUntil })} placeholder="2028-03" hint="Year and month" />
            <SwitchField name="I can take a full-time job now" checked={a.fullTimeNow} onChange={(fullTimeNow) => when({ fullTimeNow })} />
            <NumberField name="Most hours a week in the semester" value={a.hoursSemester} onChange={(hoursSemester) => when({ hoursSemester })} />
            <NumberField name="Most hours a week in the breaks" value={a.hoursBreaks} onChange={(hoursBreaks) => when({ hoursBreaks })} />
          </>
        ) : null}
        <AreaField name="Work permit" value={a.workPermit} onChange={(workPermit) => when({ workPermit })} placeholder="EU citizen, no permit needed" className="sm:col-span-2" />
        <TextField name="Street and number" autoComplete="street-address" value={f.street} onChange={(street) => put({ street })} className="sm:col-span-2" />
        <TextField name="Postcode" autoComplete="postal-code" value={f.postalCode} onChange={(postalCode) => put({ postalCode })} />
        <TextField name="City" autoComplete="address-level2" value={f.city} onChange={(city) => put({ city })} />
        <TextField name="Country" autoComplete="country-name" value={f.country} onChange={(country) => put({ country })} />
        {QUESTIONS.map(({ question, placeholder }) => <TextField key={question} name={question} value={given[question] ?? ""} placeholder={placeholder} onChange={(v) => setGiven({ ...given, [question]: v })} className="sm:col-span-2" />)}
      </div>
      <p role="status">{empty === 0 ? "Nothing missing." : `${empty} ${empty === 1 ? "field is" : "fields are"} empty.`}</p>
    </Step>
  )
}
