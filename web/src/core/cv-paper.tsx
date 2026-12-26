// A base CV as a sheet of paper, to be read through before it is approved. It shows what the base
// CV holds in the order the built CV has it; the PDF itself is made for each job by the service.

import type { ReactNode } from "react"

import type { BaseCv, ProfileAbout } from "@/core/api"
import { periodOf, skillGroupsOf } from "@/core/cv-words"

const HEADINGS = {
  en: { education: "Education", work: "Work", projects: "Projects", skills: "Skills", languages: "Languages", certificates: "Certificates" },
  de: { education: "Studium", work: "Berufserfahrung", projects: "Projekte", skills: "Kernkompetenzen", languages: "Sprachen", certificates: "Zertifikate" },
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="border-b-2 border-[#0b1230] pb-1 text-base font-bold">{title}</h3>
      <div className="mt-2 flex flex-col gap-3">{children}</div>
    </section>
  )
}

function Entry({ title, at, when, lines }: { title: string; at?: string; when: string; lines?: string[] }) {
  return (
    <div className="break-words">
      <p><strong>{title}</strong>{at ? `, ${at}` : ""}</p>
      {when ? <p className="text-[#4c5874]">{when}</p> : null}
      {lines?.length ? <ul className="mt-1 list-disc pl-4.5">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul> : null}
      {lines?.length === 0 ? <p className="text-[#4c5874]">Nothing in your profile backs a line here.</p> : null}
    </div>
  )
}

export function CvPaper({ base, about, lang = "en" }: { base: BaseCv; about: ProfileAbout | null; lang?: "en" | "de" }) {
  const c = base.content
  const heading = HEADINGS[lang]
  const german = new Map(lang === "de" ? c.german.map((g) => [g.text, g.german]) : [])
  const say = (text: string) => german.get(text.trim()) ?? text
  const credentials = c.certificates.map((x) => [x.name, x.issuer].filter(Boolean).join(", "))
  return (
    <div className="rounded-3xl bg-[#6fc3ff] p-3 sm:p-8 dark:bg-secondary">
      {/* Paper is white by night too: this is what the employer gets. */}
      <article lang={lang} aria-label={`Base CV ${base.family}`} className="mx-auto max-w-140 bg-white px-5 py-8 text-sm leading-normal text-[#0b1230] scheme-light sm:px-11 sm:py-10">
        <header>
          {about?.name ? <p className="font-heading text-[1.875rem] leading-[1.1] font-bold">{about.name}</p> : null}
          <h2 className="mt-1 font-sans text-base font-semibold">{say(c.headline)}</h2>
          <p className="break-words text-[#4c5874]">{[about?.city ? say(about.city) : undefined, about?.email].filter(Boolean).join(", ")}</p>
        </header>
        {c.summary ? <p className="mt-3.5">{say(c.summary)}</p> : null}
        {c.education.length > 0 ? <Part title={heading.education}>{c.education.map((e) => <Entry key={e.ref} title={say(e.degree)} at={e.school} when={[periodOf(e.start, e.end, lang), say(e.grade)].filter(Boolean).join(", ")} />)}</Part> : null}
        {c.experience.length > 0 ? <Part title={heading.work}>{c.experience.map((e) => <Entry key={e.ref} title={say(e.title)} at={e.employer} when={periodOf(e.start, e.end, lang)} lines={e.bullets.map((b) => say(b.text))} />)}</Part> : null}
        {c.projects.length > 0 ? <Part title={heading.projects}>{c.projects.map((p) => <Entry key={p.ref} title={say(p.title)} when={periodOf(p.start, p.end, lang)} lines={p.bullets.map((b) => say(b.text))} />)}</Part> : null}
        {c.skills.length > 0 ? <Part title={heading.skills}><ul className="flex flex-col gap-1">{skillGroupsOf(c).map((g) => <li key={g.name}><strong>{say(g.name)}:</strong> {g.skills.join(", ")}</li>)}</ul></Part> : null}
        {c.languages.length > 0 ? <Part title={heading.languages}><p>{c.languages.map((l) => `${say(l.name)} ${say(l.level)}`.trim()).join(", ")}</p></Part> : null}
        {credentials.length > 0 ? <Part title={heading.certificates}><ul className="list-disc pl-4.5">{credentials.map((x, i) => <li key={i}>{x}</li>)}</ul></Part> : null}
      </article>
    </div>
  )
}
