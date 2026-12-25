// Profile: what Otium knows about the user, one part at a time, and the bar that saves it. Owns
// the fields; the draft they change is profile-state.ts's. Answers, documents, accounts and the
// mailbox are parts of the page with a file each, since they save by themselves.

import { useEffect, useState, type ReactNode } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { addressOf } from "@/core/job-filters"
import { countSkillsAsked, type Availability, type Credential, type FormDetails, type Language, type Profile, type ProfileState, type Project, type Research, type School, type Search, type Work } from "@/core/profile-state"
import { askedFor, askedLine, byDemand, datesOf, numberTyped, type Asked } from "@/core/profile-words"
import { Articles } from "@/ui/articles"
import { Button } from "@/ui/button"
import { PickField } from "@/ui/choices"
import { Entries } from "@/ui/entries"
import { AreaField, SwitchField, TagField, TextField } from "@/ui/field"
import { Part } from "@/ui/page"
import { Toggle } from "@ui-sdk/react/toggle"

const grid = "grid gap-x-5 gap-y-4 sm:grid-cols-2"
const wide = "sm:col-span-2"

type Edit = { draft: Profile; set: ProfileState["set"] }

export function ProfilePart({ part, state }: { part: string; state: ProfileState }) {
  const { draft, saved, error } = state
  if (part === "documents" || part === "accounts") return null
  if (!draft || !saved) return error ? <p role="alert" className="text-destructive">{error}</p> : <Skeleton className="h-96" />
  const edit = { draft, set: state.set }
  return (
    <>
      {saved.version === 0 && !state.changed ? (
        <div className="flex flex-col items-start gap-3 rounded-3xl bg-card p-5 sm:p-7">
          <p className="max-w-[60ch]">Nothing is saved yet. Fill in the parts here, or take over the profile file of an earlier Otium.</p>
          <Button onClick={state.importEarlier}>Import my earlier profile</Button>
        </div>
      ) : null}
      {part === "work" ? <WorkPart {...edit} /> : null}
      {part === "studies" ? <StudiesPart {...edit} /> : null}
      {part === "skills" ? <SkillsPart {...edit} saved={saved.profile.skills} version={saved.version} /> : null}
      {part === "about" ? <AboutPart {...edit} /> : null}
      {part === "searches" ? <SearchesPart {...edit} /> : null}
      {part === "forms" ? <FormsPart {...edit} /> : null}
    </>
  )
}

/** Stays in view while something is unsaved, or was refused. */
export function SaveBar({ state }: { state: ProfileState }) {
  const { changed, error, draft } = state
  if (!draft || (!changed && !error)) return null
  return (
    <div className="sticky bottom-4 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-3xl border bg-popover p-3 pl-5 shadow-lg">
      <p role={error ? "alert" : "status"} className={error ? "min-w-0 flex-1 break-words text-destructive" : "min-w-0 flex-1"}>{error ?? "Not saved yet"}</p>
      <div className="flex flex-wrap gap-2">
        <Button look="quiet" className="underline" onClick={state.undo}>Undo them</Button>
        <Button look="main" disabled={!changed} onClick={state.save}>Save changes</Button>
      </div>
    </div>
  )
}

/** Takes digits only, so what is typed is always a number or empty. */
function NumberField({ value, onChange, ...field }: { name: string; value: number | null; onChange: (value: number | null) => void; hint?: string; placeholder?: string; className?: string }) {
  return (
    <TextField
      {...field}
      inputMode="numeric"
      value={value === null ? "" : String(value)}
      onChange={(typed) => {
        const n = numberTyped(typed)
        if (n !== undefined) onChange(n)
      }}
    />
  )
}

const named = (...parts: string[]) => parts.filter(Boolean).join(", ")

const Dates = ({ entry, set, now }: { entry: { start: string; end: string }; set: (changes: { start?: string; end?: string }) => void; now?: string }) => (
  <>
    <TextField name="From" value={entry.start} onChange={(start) => set({ start })} placeholder="2024-07" />
    <TextField name="To" value={entry.end} onChange={(end) => set({ end })} placeholder={now ?? "Empty if it is still going on"} />
  </>
)

function WorkPart({ draft, set }: Edit) {
  return (
    <>
      <Part title="Work">
        <Articles<Work>
          items={draft.experience}
          onChange={(v) => set("experience", v)}
          add="Add a job"
          blank={() => ({ title: "", company: "", location: "", start: "", end: "", what: "", skills: [] })}
          title={(e) => named(e.title, e.company)}
          detail={datesOf}
          about="Title, company and dates"
          fields={(e, change) => (
            <>
              <TextField name="Job title" value={e.title} onChange={(title) => change({ title })} />
              <TextField name="Company" value={e.company} onChange={(company) => change({ company })} />
              <Dates entry={e} set={change} now="Empty if you still work there" />
              <TextField name="Location" value={e.location} onChange={(location) => change({ location })} className={wide} />
            </>
          )}
        >
          {(e, change) => (
            <>
              <AreaField name="What you did, in your own words" value={e.what} onChange={(what) => change({ what })} placeholder="What you built, for whom, and what came of it" />
              <TagField name="Skills used" values={e.skills} onChange={(skills) => change({ skills })} />
            </>
          )}
        </Articles>
      </Part>
      <Part title="Projects">
        <Articles<Project>
          items={draft.projects}
          onChange={(v) => set("projects", v)}
          add="Add a project"
          blank={() => ({ title: "", link: "", start: "", end: "", what: "", skills: [] })}
          title={(p) => p.title}
          detail={datesOf}
          about="Name, dates and link"
          fields={(p, change) => (
            <>
              <TextField name="Project" value={p.title} onChange={(title) => change({ title })} className={wide} />
              <Dates entry={p} set={change} />
              <TextField name="Link" value={p.link} onChange={(link) => change({ link })} className={wide} />
            </>
          )}
        >
          {(p, change) => (
            <>
              <AreaField name="What you did, in your own words" value={p.what} onChange={(what) => change({ what })} />
              <TagField name="Skills used" values={p.skills} onChange={(skills) => change({ skills })} />
            </>
          )}
        </Articles>
      </Part>
      <Part title="Research" about="Your thesis and any papers.">
        <Articles<Research>
          items={draft.research}
          onChange={(v) => set("research", v)}
          add="Add research"
          blank={() => ({ title: "", link: "", start: "", end: "", what: "" })}
          title={(r) => r.title}
          detail={datesOf}
          about="Title, dates and link"
          fields={(r, change) => (
            <>
              <TextField name="Title" value={r.title} onChange={(title) => change({ title })} className={wide} />
              <Dates entry={r} set={change} />
              <TextField name="Link" value={r.link} onChange={(link) => change({ link })} className={wide} />
            </>
          )}
        >
          {(r, change) => <AreaField name="What it is about" value={r.what} onChange={(what) => change({ what })} />}
        </Articles>
      </Part>
    </>
  )
}

function StudiesPart({ draft, set }: Edit) {
  return (
    <>
      <Part title="Studies">
        <Articles<School>
          items={draft.education}
          onChange={(v) => set("education", v)}
          add="Add a degree"
          blank={() => ({ degree: "", school: "", location: "", start: "", end: "", grade: "", what: "", field: "", expectedEnd: "", degreeDe: "", schoolDe: "", gradeDe: "" })}
          title={(e) => named(e.degree, e.school)}
          detail={(e) => named(datesOf(e), /^[\d.,]+$/.test(e.grade) ? `grade ${e.grade}` : e.grade)}
          about="Degree, school, dates and grade"
          fields={(e, change) => (
            <>
              <TextField name="Degree" value={e.degree} onChange={(degree) => change({ degree })} />
              <TextField name="Field of study" value={e.field} onChange={(field) => change({ field })} />
              <TextField name="School" value={e.school} onChange={(school) => change({ school })} />
              <TextField name="Location" value={e.location} onChange={(location) => change({ location })} />
              <Dates entry={e} set={change} now="Empty if you still study there" />
              <TextField name="Expected to end" value={e.expectedEnd} onChange={(expectedEnd) => change({ expectedEnd })} placeholder="2027-05" hint="Only for a degree in progress" />
              <TextField name="Grade" value={e.grade} onChange={(grade) => change({ grade })} />
              <TextField name="Degree, in German forms" value={e.degreeDe} onChange={(degreeDe) => change({ degreeDe })} placeholder="Empty uses the same words" />
              <TextField name="School, in German forms" value={e.schoolDe} onChange={(schoolDe) => change({ schoolDe })} placeholder="Empty uses the same words" />
              <TextField name="Grade, in German forms" value={e.gradeDe} onChange={(gradeDe) => change({ gradeDe })} placeholder="Empty uses the same words" />
            </>
          )}
        >
          {(e, change) => <AreaField name="Coursework" value={e.what} onChange={(what) => change({ what })} />}
        </Articles>
      </Part>
      <Part title="Languages">
        <Entries<Language> items={draft.languages} onChange={(v) => set("languages", v)} add="Add a language" blank={() => ({ name: "", level: "" })} title={(l) => l.name} detail={(l) => l.level}>
          {(l, change) => (
            <>
              <TextField name="Language" value={l.name} onChange={(name) => change({ name })} />
              <TextField name="Level" value={l.level} onChange={(level) => change({ level })} placeholder="C1" />
            </>
          )}
        </Entries>
      </Part>
      <Part title="Certificates">
        <Credentials items={draft.certifications} onChange={(v) => set("certifications", v)} add="Add a certificate" />
      </Part>
      <Part title="Awards">
        <Credentials items={draft.awards} onChange={(v) => set("awards", v)} add="Add an award" />
      </Part>
    </>
  )
}

function Credentials({ items, onChange, add }: { items: Credential[]; onChange: (items: Credential[]) => void; add: string }) {
  return (
    <Entries<Credential> items={items} onChange={onChange} add={add} blank={() => ({ name: "", issuer: "", date: "", link: "" })} title={(c) => c.name} detail={(c) => c.issuer}>
      {(c, change) => (
        <>
          <TextField name="Name" value={c.name} onChange={(name) => change({ name })} className={wide} />
          <TextField name="Issued by" value={c.issuer} onChange={(issuer) => change({ issuer })} />
          <TextField name="Date" value={c.date} onChange={(date) => change({ date })} placeholder="2025-06" />
          <TextField name="Link" value={c.link} onChange={(link) => change({ link })} className={wide} />
        </>
      )}
    </Entries>
  )
}

function SkillsPart({ draft, set, saved, version }: Edit & { saved: string[]; version: number }) {
  const [asked, setAsked] = useState<Asked | null>(null)
  const [typed, setTyped] = useState("")
  useEffect(() => {
    // The page works without the numbers when they cannot be had.
    countSkillsAsked().then(setAsked, () => {})
  }, [version])
  // One that was just unticked stays, to be ticked again.
  const all = byDemand([...new Set([...saved, ...draft.skills])], asked)
  const add = () => {
    const skill = typed.trim()
    if (skill && !draft.skills.some((s) => s.toLowerCase() === skill.toLowerCase())) set("skills", [...draft.skills, skill])
    setTyped("")
  }
  return (
    <Part title="Skills" about={`Jobs are matched on what is ticked here. Untick what you could not defend in an interview. ${askedLine(asked)}`}>
      {all.length > 0 ? (
        <ul aria-label="Your skills" className="flex flex-wrap gap-2">
          {all.map((skill) => {
            const on = draft.skills.includes(skill)
            const jobs = askedFor(skill, asked)
            return (
              <li key={skill} className="max-w-full">
                <Toggle
                  pressed={on}
                  onPressedChange={(now) => set("skills", now ? [...draft.skills, skill] : draft.skills.filter((s) => s !== skill))}
                  className="flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-full border-2 border-foreground px-4 text-left font-semibold outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background data-pressed:bg-primary data-pressed:text-primary-foreground"
                >
                  <span className="min-w-0 break-words">{skill}</span>
                  {jobs ? <span className="tabular-nums">{jobs}<span className="sr-only"> jobs ask for it</span></span> : null}
                </Toggle>
              </li>
            )
          })}
        </ul>
      ) : null}
      <form
        className="flex max-w-md flex-wrap items-end gap-2.5"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <TextField name="Another skill" value={typed} onChange={setTyped} className="flex-1" />
        <Button type="submit" disabled={typed.trim() === ""}>Add it</Button>
      </form>
    </Part>
  )
}

function AboutPart({ draft, set }: Edit) {
  const { about } = draft
  const put = (key: keyof Profile["about"]) => (v: string) => set("about", { ...about, [key]: v })
  return (
    <Part title="About you" about="The head of every CV and letter, and the first fields of every form.">
      <div className={grid}>
        <TextField name="Name" value={about.name} onChange={put("name")} />
        <TextField name="Headline" value={about.headline} onChange={put("headline")} placeholder="AI engineer, full-stack" />
        <TextField name="Email" type="email" value={about.email} onChange={put("email")} />
        <TextField name="Phone" type="tel" value={about.phone} onChange={put("phone")} />
        <TextField name="City" value={about.city} onChange={put("city")} />
        <TextField name="LinkedIn" value={about.linkedin} onChange={put("linkedin")} />
        <TextField name="GitHub" value={about.github} onChange={put("github")} />
        <TextField name="Website" value={about.website} onChange={put("website")} />
        <TextField name="Photo for your CV" value={about.photo} onChange={put("photo")} hint="A picture file inside your Otium data folder" placeholder="assets/photo.png" className={wide} />
      </div>
    </Part>
  )
}

const WHERE: { value: Availability["remote"]; label: string }[] = [
  { value: "any", label: "Any of them" },
  { value: "remote", label: "Remote only" },
  { value: "hybrid", label: "Remote or hybrid" },
  { value: "onsite", label: "On-site or hybrid" },
]

/** Pay is asked for by kind of job, since a form takes the figure for the kind it is about. */
const PAY = [["full_time", "Pay you ask for, full-time"], ["werkstudent", "Pay you ask for, working student"], ["internship", "Pay you ask for, internship"]] as const

function FormsPart({ draft, set }: Edit) {
  const { availability: a, forms: f } = draft
  const when = (changes: Partial<Availability>) => set("availability", { ...a, ...changes })
  const put = (changes: Partial<FormDetails>) => set("forms", { ...f, ...changes })
  return (
    <>
      <Part title="Details for forms" about="Typed into forms exactly as written, and never put on a CV or shown to the model that writes. When a form insists on one that is empty, the job waits for you.">
        <div className={grid}>
          {PAY.map(([kind, name]) => (
            <TextField key={kind} name={name} value={f.salaryByRole[kind] ?? ""} onChange={(v) => put({ salaryByRole: { ...f.salaryByRole, [kind]: v } })} />
          ))}
          <TextField name="Date of birth" value={f.dateOfBirth} onChange={(dateOfBirth) => put({ dateOfBirth })} />
          <TextField name="Street and number" value={f.street} onChange={(street) => put({ street })} className={wide} />
          <TextField name="Postcode" value={f.postalCode} onChange={(postalCode) => put({ postalCode })} />
          <TextField name="City" value={f.city} onChange={(city) => put({ city })} />
          <TextField name="Country" value={f.country} onChange={(country) => put({ country })} />
          <TextField name="Nationality" value={f.nationality} onChange={(nationality) => put({ nationality })} />
          <TextField name="Salutation" value={f.salutation} onChange={(salutation) => put({ salutation })} />
          <TextField name="Salutation, in German forms" value={f.salutationDe} onChange={(salutationDe) => put({ salutationDe })} placeholder="Empty uses the same words" />
        </div>
      </Part>
      <Part title="When and where you can work" about="Letters, forms and the choice of jobs go by this.">
        <div className={grid}>
          <TextField name="Can start" value={a.startDate} onChange={(startDate) => when({ startDate })} />
          <NumberField name="Days between applying and starting" value={a.noticeDays} onChange={(noticeDays) => when({ noticeDays })} placeholder="14" />
          <NumberField name="From this day of the month on, start on the next 1st" value={a.monthEndCutoffDay} onChange={(monthEndCutoffDay) => when({ monthEndCutoffDay })} hint="32 means never" placeholder="15" />
          <TextField name="Hours a week" value={a.hoursPerWeek} onChange={(hoursPerWeek) => when({ hoursPerWeek })} />
          <TagField name="Places you can work without moving" values={a.places} onChange={(places) => when({ places })} className={wide} />
          <TagField name="Places you can reach now and then" values={a.occasionalPlaces} onChange={(occasionalPlaces) => when({ occasionalPlaces })} className={wide} hint="For a hybrid job with a few office days" />
          <PickField name="Remote or on-site" value={a.remote} options={WHERE} onChange={(remote) => when({ remote: remote as Availability["remote"] })} />
          <div className="flex items-end">
            <SwitchField name="Willing to relocate" checked={a.willRelocate} onChange={(willRelocate) => when({ willRelocate })} />
          </div>
          <AreaField name="Work permit" value={a.workPermit} onChange={(workPermit) => when({ workPermit })} className={wide} />
          <TextField name="Work permit in one sentence" value={a.permitSummary} onChange={(permitSummary) => when({ permitSummary })} hint="For a letter, when the posting asks" className={wide} />
          <NumberField name="Full days a year the permit allows" value={a.permitFullDaysPerYear} onChange={(permitFullDaysPerYear) => when({ permitFullDaysPerYear })} hint="Empty when there is no such limit" />
        </div>
      </Part>
      <Part title="While you study">
        <SwitchField name="I am a student" checked={a.enrolled} onChange={(enrolled) => when({ enrolled })} />
        {a.enrolled ? (
          <div className={grid}>
            <TextField name="Enrolled until" value={a.studentUntil} onChange={(studentUntil) => when({ studentUntil })} placeholder="2027-05" />
            <div className="flex items-end">
              <SwitchField name="I can take a full-time job now" checked={a.fullTimeNow} onChange={(fullTimeNow) => when({ fullTimeNow })} />
            </div>
            <NumberField name="Most hours a week in the semester" value={a.hoursSemester} onChange={(hoursSemester) => when({ hoursSemester })} />
            <NumberField name="Most hours a week in the breaks" value={a.hoursBreaks} onChange={(hoursBreaks) => when({ hoursBreaks })} />
            <SwitchField name="My degree requires an internship" checked={a.mandatoryInternship} onChange={(mandatoryInternship) => when({ mandatoryInternship })} />
          </div>
        ) : null}
      </Part>
    </>
  )
}

const cell = (field: ReactNode) => <div className="flex items-end">{field}</div>

function SearchesPart({ draft, set }: Edit) {
  return (
    <Part title="Searches" about="What to look for, like the saved searches of a job portal. Each one finds the kinds of job it names.">
      <Entries<Search>
        items={draft.searches}
        onChange={(v) => set("searches", v)}
        add="Add a search"
        blank={() => ({ id: "", name: "", enabled: true, mode: "show", queries: [], keywords: [], excluded: [], places: [], country: draft.forms.country, remote: false, workplace: [], jobTypes: [], levels: [], postedWithinDays: null, dailyShare: null })}
        title={(s) => s.name || "New search"}
        detail={(s) => (s.enabled ? s.jobTypes.join(", ") || "any kind of job" : "off")}
      >
        {(s, change) => (
          <>
            <TextField name="Name" value={s.name} onChange={(name) => change({ name })} />
            {cell(<SwitchField name="On" checked={s.enabled} onChange={(enabled) => change({ enabled })} />)}
            {s.filters ? (
              <p className={`text-muted-foreground ${wide}`}>
                Saved from the job list, so it only shows jobs. <a className="underline" href={addressOf({ filters: s.filters, page: 1, job: null })}>Open it on the Jobs page</a> to see its filters.
              </p>
            ) : (
              <>
                {cell(<SwitchField name="Apply to these jobs" checked={s.mode === "show-and-apply"} onChange={(on) => change({ mode: on ? "show-and-apply" : "show" })} />)}
                <TagField name="Search for" values={s.queries} onChange={(queries) => change({ queries })} className={wide} hint="Up to 5, as you would type them on a job portal. Each one counts against a portal's daily searches" />
                <TagField name="Job titles or topics" values={s.keywords} onChange={(keywords) => change({ keywords })} className={wide} hint="A title must start a word with one of these" />
                <TagField name="Words to leave out" values={s.excluded} onChange={(excluded) => change({ excluded })} className={wide} hint="Whole words in a title" />
                <TagField name="Kinds of job" values={s.jobTypes} onChange={(jobTypes) => change({ jobTypes })} className={wide} hint="full-time, part-time, working-student, internship, contract. Empty is any" />
                <TagField name="Levels" values={s.levels} onChange={(levels) => change({ levels })} className={wide} hint="entry, junior, mid, senior, lead. Empty is any" />
                <TagField name="Places" values={s.places} onChange={(places) => change({ places })} className={wide} />
                <TextField name="Country" value={s.country} onChange={(country) => change({ country })} />
                <NumberField name="Posted within (days)" value={s.postedWithinDays} onChange={(postedWithinDays) => change({ postedWithinDays })} placeholder="30" />
                {s.mode === "show-and-apply" ? <NumberField name="Applications a day" value={s.dailyShare} onChange={(dailyShare) => change({ dailyShare })} hint="Its share of Autopilot's daily number. Empty takes what the other searches leave" /> : null}
                {cell(<SwitchField name="Remote roles open to the country" checked={s.remote} onChange={(remote) => change({ remote })} />)}
              </>
            )}
          </>
        )}
      </Entries>
    </Part>
  )
}
