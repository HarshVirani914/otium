// The base CVs page: draft one per role family, read it, edit what it says and approve it. Owns
// the editing state of one base CV; what a base CV may hold and who may approve is the service's.

import { useCallback, useEffect, useState } from "react"
import { post } from "@/api"
import { Button } from "@/ui/button"
import { AreaField, TagField, TextField } from "@/ui/field"

interface Bullet { id: string; text: string; from: string }
interface Content {
  headline: string
  summary: string
  experience: { ref: string; employer: string; title: string; start: string; end: string; bullets: Bullet[] }[]
  projects: { ref: string; title: string; start: string; end: string; bullets: Bullet[] }[]
  skills: string[]
}
interface Base { id: string; version: number; family: string; titles: string[]; status: "draft" | "approved" | "retired"; content: Content }
interface Listed { id: string; family: string; latest_version: number; latest_status: Base["status"]; approved_version: number | null }

const give = <T,>(command: string, input: object = {}) => post<T>(`/api/commands/${command}`, input)

const state = (l: Listed): string => (l.approved_version === null ? `${l.latest_status}, none in use` : `version ${l.approved_version} in use${l.latest_status === "draft" ? `, version ${l.latest_version} is a draft` : ""}`)

export function BaseCvsPage() {
  const [bases, setBases] = useState<Listed[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [base, setBase] = useState<Base | null>(null)
  const [edit, setEdit] = useState<{ headline: string; summary: string; skills: string[]; bullets: Record<string, string> } | null>(null)
  const [family, setFamily] = useState("")
  const [titles, setTitles] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const fail = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), [])
  const reload = useCallback(() => give<{ bases: Listed[] }>("list_base_cvs").then((a) => setBases(a.bases), fail), [fail])
  useEffect(() => void reload(), [reload])

  const show = (b: Base) => {
    setBase(b)
    setEdit({ headline: b.content.headline, summary: b.content.summary, skills: b.content.skills, bullets: Object.fromEntries([...b.content.experience, ...b.content.projects].flatMap((e) => e.bullets.map((x) => [x.id, x.text]))) })
    setError(null)
  }
  const load = (id: string) => {
    setOpen(id)
    give<{ base: Base }>("get_base_cv", { id }).then((a) => show(a.base), fail)
  }
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await work()
      await reload()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  const draft = () =>
    run(async () => {
      const out = await give<{ drafts: { id: string }[] }>("draft_base_cvs", { families: [{ name: family, titles }] })
      setFamily("")
      setTitles([])
      if (out.drafts[0]) load(out.drafts[0].id)
    })
  const save = () =>
    run(async () => {
      if (!base || !edit) return
      const changed = [...base.content.experience, ...base.content.projects].flatMap((e) => e.bullets).filter((b) => edit.bullets[b.id] !== b.text)
      const a = await give<{ base: Base }>("edit_base_cv", { id: base.id, based_on: base.version, headline: edit.headline, summary: edit.summary, skills: edit.skills, set_bullets: changed.map((b) => ({ id: b.id, text: edit.bullets[b.id] })) })
      show(a.base)
    })
  const approve = () =>
    run(async () => {
      if (base) show((await give<{ base: Base }>("approve_base_cv", { id: base.id, version: base.version })).base)
    })
  const retire = () =>
    run(async () => {
      if (!base) return
      await give("retire_base_cv", { id: base.id })
      load(base.id)
    })

  return (
    <div className="flex w-full flex-col gap-6 pb-12">
      <section className="flex flex-col gap-3">
        <h2 className="text-base font-medium">Role families</h2>
        <p className="text-[0.875rem] text-muted-foreground">One base CV per kind of role. The agent drafts it from your profile; you edit and approve it once. Only an approved one is used.</p>
        {bases.length === 0 ? <p className="text-sm text-muted-foreground">No base CV yet. Draft one below.</p> : null}
        <ul className="flex flex-col divide-y border-y">
          {bases.map((l) => (
            <li key={l.id} className="flex items-center gap-3 py-2">
              <button type="button" className="min-w-0 flex-1 text-left text-sm font-medium" onClick={() => load(l.id)} aria-current={open === l.id}>{l.family}</button>
              <span className="text-[0.875rem] text-muted-foreground">{state(l)}</span>
            </li>
          ))}
        </ul>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="Role family" value={family} onChange={setFamily} placeholder="AI engineer" />
          <TagField name="Titles it may use as a headline" values={titles} onChange={setTitles} />
        </div>
        <div>
          <Button look="primary" onClick={() => void draft()} disabled={busy || family.trim() === ""}>{busy ? "Working" : "Draft a base CV"}</Button>
        </div>
      </section>

      {base && edit ? (
        <section className="flex flex-col gap-4 border-t pt-6">
          <h2 className="text-base font-medium">{base.family}, version {base.version} ({base.status})</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField name="Headline" value={edit.headline} onChange={(headline) => setEdit({ ...edit, headline })} className="sm:col-span-2" />
            <AreaField name="Summary" value={edit.summary} onChange={(summary) => setEdit({ ...edit, summary })} className="sm:col-span-2" />
            <TagField name="Skills" values={edit.skills} onChange={(skills) => setEdit({ ...edit, skills })} className="sm:col-span-2" hint="Only skills in your profile are kept when drafting" />
          </div>
          {[...base.content.experience.map((e) => ({ ref: e.ref, name: `${e.title}, ${e.employer}`, bullets: e.bullets })), ...base.content.projects.map((p) => ({ ref: p.ref, name: p.title, bullets: p.bullets }))].map((entry) => (
            <div key={entry.ref} className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">{entry.name}</h3>
              {entry.bullets.map((b) => (
                <AreaField key={b.id} name={`Bullet ${b.id}`} value={edit.bullets[b.id] ?? ""} onChange={(text) => setEdit({ ...edit, bullets: { ...edit.bullets, [b.id]: text } })} />
              ))}
              {entry.bullets.length === 0 ? <p className="text-[0.875rem] text-muted-foreground">No bullets backed by your profile.</p> : null}
            </div>
          ))}
          <p className="text-[0.875rem] text-muted-foreground">Employers, titles and dates come from your profile. Change them there.</p>
          <div className="flex gap-2">
            <Button look="quiet" onClick={() => void save()} disabled={busy || base.status === "retired"}>Save changes</Button>
            <Button look="primary" onClick={() => void approve()} disabled={busy || base.status !== "draft"}>Approve this version</Button>
            <Button look="quiet" onClick={() => void retire()} disabled={busy}>Retire</Button>
          </div>
        </section>
      ) : null}
      {error ? <p role="alert" className="text-[0.875rem] text-destructive">{error}</p> : null}
    </div>
  )
}
