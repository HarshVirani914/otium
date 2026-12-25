// The Profile page: everything Otium writes applications from, as one form. Owns editing and
// saving it; what the fields may hold is checked by the service when it is saved.

import { useCallback, useEffect, useState, type ReactNode } from "react"
import { post } from "@/api"
import { addressOf, type JobFilters } from "@/core/job-filters"
import { Button } from "@/ui/button"
import { Entries } from "@/ui/entries"
import { AreaField, SwitchField, TagField, TextField } from "@/ui/field"

interface Job { title: string; company: string; location: string; start: string; end: string; what: string; skills: string[] }
interface Project { title: string; link: string; start: string; end: string; what: string; skills: string[] }
interface School { degree: string; school: string; location: string; start: string; end: string; grade: string; what: string }
interface Research { title: string; link: string; start: string; end: string; what: string }
interface Credential { name: string; issuer: string; date: string; link: string }
interface Profile {
  about: { name: string; email: string; phone: string; city: string; headline: string; linkedin: string; github: string; website: string; photo: string }
  experience: Job[]
  projects: Project[]
  research: Research[]
  education: School[]
  skills: string[]
  searches: Search[]
  languages: { name: string; level: string }[]
  certifications: Credential[]
  awards: Credential[]
  availability: { startDate: string; hoursPerWeek: string; enrolled: boolean; studentUntil: string; fullTimeNow: boolean; places: string[]; willRelocate: boolean; workPermit: string; permitSummary: string }
  forms: { street: string; postalCode: string; city: string; country: string; nationality: string; salutation: string; dateOfBirth: string; salary: string }
}
interface Search { id: string; name: string; enabled: boolean; mode: "show" | "show-and-apply"; queries: string[]; keywords: string[]; excluded: string[]; places: string[]; country: string; remote: boolean; workplace: string[]; jobTypes: string[]; levels: string[]; postedWithinDays: number | null; dailyShare: number | null; filters?: JobFilters }
interface Answer { version: number; profile: Profile }

const give = (command: string, input: object = {}) => post<Answer>(`/api/commands/${command}`, input)

const dates = (e: { start: string; end: string }) => (!e.start || e.start === e.end ? e.end : `${e.start} to ${e.end || "now"}`)

function Section({ id, title, about, children }: { id: string; title: string; about?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-16 border-t pt-6 first:border-t-0 first:pt-0">
      <h2 className="text-base font-medium">{title}</h2>
      {about ? <p className="mt-1 text-[0.875rem] text-muted-foreground">{about}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  )
}

const grid = "grid gap-3 sm:grid-cols-2"
const wide = "sm:col-span-2"

export function ProfilePage() {
  const [saved, setSaved] = useState<Answer | null>(null)
  const [draft, setDraft] = useState<Profile | null>(null)
  const [error, setError] = useState<string | null>(null)

  const show = useCallback((answer: Answer) => {
    setSaved(answer)
    setDraft(answer.profile)
    setError(null)
  }, [])
  const fail = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), [])
  useEffect(() => {
    give("get_profile").then(show, fail)
  }, [show, fail])

  const changed = saved !== null && draft !== null && JSON.stringify(draft) !== JSON.stringify(saved.profile)
  useEffect(() => {
    if (!changed) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [changed])

  if (!draft || !saved) return <p className="text-sm text-muted-foreground">{error ?? "Loading your profile"}</p>

  const set = <K extends keyof Profile>(key: K, value: Profile[K]) => setDraft({ ...draft, [key]: value })
  const about = (key: keyof Profile["about"]) => (v: string) => set("about", { ...draft.about, [key]: v })
  const when = (changes: Partial<Profile["availability"]>) => set("availability", { ...draft.availability, ...changes })
  const form = (key: keyof Profile["forms"]) => (v: string) => set("forms", { ...draft.forms, [key]: v })

  return (
    <div className="w-full pb-24">
      {saved.version === 0 ? (
        <Button onClick={() => give("import_profile").then(show, fail)}>Import my earlier profile</Button>
      ) : null}

      <div className="mt-2 flex flex-col gap-8">
        <Section id="about" title="About you">
          <div className={grid}>
            <TextField name="Name" value={draft.about.name} onChange={about("name")} />
            <TextField name="Headline" value={draft.about.headline} onChange={about("headline")} placeholder="AI engineer, full-stack" />
            <TextField name="Email" type="email" value={draft.about.email} onChange={about("email")} />
            <TextField name="Phone" value={draft.about.phone} onChange={about("phone")} />
            <TextField name="City" value={draft.about.city} onChange={about("city")} />
            <TextField name="LinkedIn" value={draft.about.linkedin} onChange={about("linkedin")} />
            <TextField name="GitHub" value={draft.about.github} onChange={about("github")} />
            <TextField name="Website" value={draft.about.website} onChange={about("website")} />
            <TextField name="Photo for your CV" value={draft.about.photo} onChange={about("photo")} hint="A picture file inside your Otium data folder" placeholder="assets/photo.png" className={wide} />
          </div>
        </Section>

        <Section id="experience" title="Experience">
          <Entries<Job> items={draft.experience} onChange={(v) => set("experience", v)} add="Add a job" blank={() => ({ title: "", company: "", location: "", start: "", end: "", what: "", skills: [] })} title={(e) => [e.title, e.company].filter(Boolean).join(", ")} detail={dates}>
            {(e, change) => (
              <>
                <TextField name="Job title" value={e.title} onChange={(title) => change({ title })} />
                <TextField name="Company" value={e.company} onChange={(company) => change({ company })} />
                <TextField name="From" value={e.start} onChange={(start) => change({ start })} placeholder="2024-07" />
                <TextField name="To" value={e.end} onChange={(end) => change({ end })} placeholder="Empty if you still work there" />
                <TextField name="Location" value={e.location} onChange={(location) => change({ location })} className={wide} />
                <AreaField name="What did you do?" value={e.what} onChange={(what) => change({ what })} className={wide} placeholder="What you built, for whom, and what came of it" />
                <TagField name="Skills used" values={e.skills} onChange={(skills) => change({ skills })} className={wide} />
              </>
            )}
          </Entries>
        </Section>

        <Section id="projects" title="Projects">
          <Entries<Project> items={draft.projects} onChange={(v) => set("projects", v)} add="Add a project" blank={() => ({ title: "", link: "", start: "", end: "", what: "", skills: [] })} title={(p) => p.title} detail={dates}>
            {(p, change) => (
              <>
                <TextField name="Project" value={p.title} onChange={(title) => change({ title })} className={wide} />
                <TextField name="From" value={p.start} onChange={(start) => change({ start })} />
                <TextField name="To" value={p.end} onChange={(end) => change({ end })} />
                <TextField name="Link" value={p.link} onChange={(link) => change({ link })} className={wide} />
                <AreaField name="What did you do?" value={p.what} onChange={(what) => change({ what })} className={wide} />
                <TagField name="Skills used" values={p.skills} onChange={(skills) => change({ skills })} className={wide} />
              </>
            )}
          </Entries>
        </Section>

        <Section id="research" title="Research" about="Your thesis and any papers">
          <Entries<Research> items={draft.research} onChange={(v) => set("research", v)} add="Add research" blank={() => ({ title: "", link: "", start: "", end: "", what: "" })} title={(r) => r.title} detail={dates}>
            {(r, change) => (
              <>
                <TextField name="Title" value={r.title} onChange={(title) => change({ title })} className={wide} />
                <TextField name="From" value={r.start} onChange={(start) => change({ start })} />
                <TextField name="To" value={r.end} onChange={(end) => change({ end })} />
                <TextField name="Link" value={r.link} onChange={(link) => change({ link })} className={wide} />
                <AreaField name="What is it about?" value={r.what} onChange={(what) => change({ what })} className={wide} />
              </>
            )}
          </Entries>
        </Section>

        <Section id="education" title="Education">
          <Entries<School> items={draft.education} onChange={(v) => set("education", v)} add="Add a degree" blank={() => ({ degree: "", school: "", location: "", start: "", end: "", grade: "", what: "" })} title={(e) => [e.degree, e.school].filter(Boolean).join(", ")} detail={dates}>
            {(e, change) => (
              <>
                <TextField name="Degree" value={e.degree} onChange={(degree) => change({ degree })} />
                <TextField name="School" value={e.school} onChange={(school) => change({ school })} />
                <TextField name="From" value={e.start} onChange={(start) => change({ start })} />
                <TextField name="To" value={e.end} onChange={(end) => change({ end })} />
                <TextField name="Location" value={e.location} onChange={(location) => change({ location })} />
                <TextField name="Grade" value={e.grade} onChange={(grade) => change({ grade })} />
                <AreaField name="Coursework" value={e.what} onChange={(what) => change({ what })} className={wide} />
              </>
            )}
          </Entries>
        </Section>

        <Section id="searches" title="Searches" about="What to look for, like the saved searches of a job portal. Each one finds the kinds of job it names">
          <Entries<Search>
            items={draft.searches}
            onChange={(v) => set("searches", v)}
            add="Add a search"
            blank={() => ({ id: "", name: "", enabled: true, mode: "show", queries: [], keywords: [], excluded: [], places: [], country: draft.forms.country, remote: false, workplace: [], jobTypes: [], levels: [], postedWithinDays: null, dailyShare: null })}
            title={(s) => s.name || "New search"}
            detail={(s) => (s.enabled ? s.jobTypes.join(", ") || "any kind of job" : "off")}
          >
            {(s, change) => s.filters ? (
              <>
                <TextField name="Name" value={s.name} onChange={(name) => change({ name })} />
                <div className="flex items-end">
                  <SwitchField name="On" checked={s.enabled} onChange={(enabled) => change({ enabled })} />
                </div>
                <p className={`text-[0.875rem] text-muted-foreground ${wide}`}>
                  Saved from the job list, so it only shows jobs. <a className="underline" href={addressOf({ filters: s.filters, page: 1, job: null })}>Open it on the Jobs page</a> to see its filters.
                </p>
              </>
            ) : (
              <>
                <TextField name="Name" value={s.name} onChange={(name) => change({ name })} />
                <div className="flex items-end">
                  <SwitchField name="On" checked={s.enabled} onChange={(enabled) => change({ enabled })} />
                </div>
                <div className="flex items-end">
                  <SwitchField name="Apply to these jobs" checked={s.mode === "show-and-apply"} onChange={(on) => change({ mode: on ? "show-and-apply" : "show" })} />
                </div>
                <TagField name="Search for" values={s.queries} onChange={(queries) => change({ queries })} className={wide} hint="Up to 5, as you would type them on a job portal. Each one counts against a portal's daily searches" />
                <TagField name="Job titles or topics" values={s.keywords} onChange={(keywords) => change({ keywords })} className={wide} hint="A title must start a word with one of these" />
                <TagField name="Words to leave out" values={s.excluded} onChange={(excluded) => change({ excluded })} className={wide} hint="Whole words in a title" />
                <TagField name="Kinds of job" values={s.jobTypes} onChange={(jobTypes) => change({ jobTypes })} className={wide} hint="full-time, part-time, working-student, internship, contract. Empty is any" />
                <TagField name="Levels" values={s.levels} onChange={(levels) => change({ levels })} className={wide} hint="entry, junior, mid, senior, lead. Empty is any" />
                <TagField name="Places" values={s.places} onChange={(places) => change({ places })} className={wide} />
                <TextField name="Country" value={s.country} onChange={(country) => change({ country })} />
                <TextField name="Posted within (days)" value={s.postedWithinDays === null ? "" : String(s.postedWithinDays)} onChange={(v) => change({ postedWithinDays: v.trim() === "" ? null : Number(v) })} placeholder="30" />
                {s.mode === "show-and-apply" ? <TextField name="Applications a day" type="number" value={s.dailyShare === null ? "" : String(s.dailyShare)} onChange={(v) => change({ dailyShare: v.trim() === "" ? null : Number(v) })} hint="Its share of Autopilot's daily number. Empty takes what the other searches leave" /> : null}
                <div className="flex items-end">
                  <SwitchField name="Remote roles open to the country" checked={s.remote} onChange={(remote) => change({ remote })} />
                </div>
              </>
            )}
          </Entries>
        </Section>

        <Section id="skills" title="Skills and languages">
          <div className="flex flex-col gap-4">
            <TagField name="Skills" values={draft.skills} onChange={(v) => set("skills", v)} hint="Jobs are matched on these" />
            <Entries<Profile["languages"][number]> items={draft.languages} onChange={(v) => set("languages", v)} add="Add a language" blank={() => ({ name: "", level: "" })} title={(l) => l.name} detail={(l) => l.level}>
              {(l, change) => (
                <>
                  <TextField name="Language" value={l.name} onChange={(name) => change({ name })} />
                  <TextField name="Level" value={l.level} onChange={(level) => change({ level })} />
                </>
              )}
            </Entries>
            <Entries<Profile["certifications"][number]> items={draft.certifications} onChange={(v) => set("certifications", v)} add="Add a certificate" blank={() => ({ name: "", issuer: "", date: "", link: "" })} title={(c) => c.name} detail={(c) => c.issuer}>
              {(c, change) => (
                <>
                  <TextField name="Name" value={c.name} onChange={(name) => change({ name })} className={wide} />
                  <TextField name="Issued by" value={c.issuer} onChange={(issuer) => change({ issuer })} />
                  <TextField name="Date" value={c.date} onChange={(date) => change({ date })} />
                  <TextField name="Link" value={c.link} onChange={(link) => change({ link })} className={wide} />
                </>
              )}
            </Entries>
            <Entries<Profile["awards"][number]> items={draft.awards} onChange={(v) => set("awards", v)} add="Add an award" blank={() => ({ name: "", issuer: "", date: "", link: "" })} title={(c) => c.name} detail={(c) => c.issuer}>
              {(c, change) => (
                <>
                  <TextField name="Name" value={c.name} onChange={(name) => change({ name })} className={wide} />
                  <TextField name="Issued by" value={c.issuer} onChange={(issuer) => change({ issuer })} />
                  <TextField name="Date" value={c.date} onChange={(date) => change({ date })} />
                  <TextField name="Link" value={c.link} onChange={(link) => change({ link })} className={wide} />
                </>
              )}
            </Entries>
          </div>
        </Section>

        <Section id="availability" title="Availability" about="Where and when you can work">
          <div className={grid}>
            <TextField name="Can start" value={draft.availability.startDate} onChange={(startDate) => when({ startDate })} />
            <TextField name="Hours a week" value={draft.availability.hoursPerWeek} onChange={(hoursPerWeek) => when({ hoursPerWeek })} />
            <div className="flex items-end">
              <SwitchField name="I am a student" checked={draft.availability.enrolled} onChange={(enrolled) => when({ enrolled })} />
            </div>
            {draft.availability.enrolled ? <TextField name="Enrolled until" value={draft.availability.studentUntil} onChange={(studentUntil) => when({ studentUntil })} placeholder="2027-05" /> : null}
            {draft.availability.enrolled ? (
              <div className="flex items-end">
                <SwitchField name="I can take a full-time job now" checked={draft.availability.fullTimeNow} onChange={(fullTimeNow) => when({ fullTimeNow })} />
              </div>
            ) : null}
            <div className="flex items-end">
              <SwitchField name="Willing to relocate" checked={draft.availability.willRelocate} onChange={(willRelocate) => when({ willRelocate })} />
            </div>
            <TagField name="Places you can work without moving" values={draft.availability.places} onChange={(places) => when({ places })} className={wide} />
            <AreaField name="Work permit" value={draft.availability.workPermit} onChange={(workPermit) => when({ workPermit })} className={wide} />
            <TextField name="Work permit in one sentence" value={draft.availability.permitSummary} onChange={(permitSummary) => when({ permitSummary })} placeholder="I may work as a working student." className={wide} />
          </div>
        </Section>

        <Section id="forms" title="Application forms" about="Filled into forms only. Never put on a CV or shown to the model that writes">
          <div className={grid}>
            <TextField name="Street" value={draft.forms.street} onChange={form("street")} className={wide} />
            <TextField name="Postal code" value={draft.forms.postalCode} onChange={form("postalCode")} />
            <TextField name="City" value={draft.forms.city} onChange={form("city")} />
            <TextField name="Country" value={draft.forms.country} onChange={form("country")} />
            <TextField name="Nationality" value={draft.forms.nationality} onChange={form("nationality")} />
            <TextField name="Salutation" value={draft.forms.salutation} onChange={form("salutation")} />
            <TextField name="Date of birth" value={draft.forms.dateOfBirth} onChange={form("dateOfBirth")} />
            <TextField name="Salary expectation" value={draft.forms.salary} onChange={form("salary")} className={wide} />
          </div>
        </Section>
      </div>

      {changed || error ? (
        <div className="fixed inset-x-0 bottom-4 z-20 mx-auto flex w-[min(42rem,calc(100%-2rem))] items-center gap-3 rounded-[10px] border bg-popover px-3 py-2 shadow-lg">
          <p role={error ? "alert" : "status"} className={`min-w-0 flex-1 text-[0.875rem] ${error ? "text-destructive" : "text-muted-foreground"}`}>
            {error ?? "Unsaved changes"}
          </p>
          <Button look="quiet" onClick={() => show(saved)}>
            Discard
          </Button>
          <Button look="primary" onClick={() => give("save_profile", { profile: draft, based_on: saved.version }).then(show, fail)}>
            Save
          </Button>
        </div>
      ) : null}
    </div>
  )
}
