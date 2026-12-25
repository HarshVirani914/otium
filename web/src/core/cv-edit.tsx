// Changing the wording of a base CV: its headline, titles, summary, skills and lines. Owns what is
// typed until it is saved. Employers, titles and dates are the profile's and cannot be changed here.

import { useState } from "react"

import { errorText } from "@/components/frame"
import { core, type BaseCv, type BaseCvEdit, type SkillGroup } from "@/core/api"
import { groupsToSave, skillGroupsOf } from "@/core/cv-words"
import { Button } from "@/ui/button"
import { AreaField, TagField, TextField } from "@/ui/field"

const same = (a: string[], b: string[]): boolean => a.join("\n") === b.join("\n")

/** What differs from the base CV as it was read: an emptied line is taken out. */
function editOf(base: BaseCv, now: { headline: string; summary: string; titles: string[]; groups: SkillGroup[]; lines: Record<string, string>; added: { entry: string; text: string }[] }): BaseCvEdit {
  const c = base.content
  const lines = [...c.experience, ...c.projects].flatMap((e) => e.bullets).filter((b) => (now.lines[b.id] ?? b.text).trim() !== b.text)
  const gone = lines.filter((b) => now.lines[b.id]!.trim() === "").map((b) => b.id)
  const reworded = lines.filter((b) => !gone.includes(b.id)).map((b) => ({ id: b.id, text: now.lines[b.id]!.trim() }))
  const added = now.added.filter((a) => a.text.trim() !== "")
  return {
    ...(now.headline.trim() !== c.headline ? { headline: now.headline } : {}),
    ...(now.summary.trim() !== c.summary ? { summary: now.summary } : {}),
    ...(same(now.titles, base.titles) ? {} : { titles: now.titles }),
    ...(JSON.stringify(now.groups) === JSON.stringify(skillGroupsOf(c)) ? {} : { skill_groups: now.groups }),
    ...(reworded.length ? { set_bullets: reworded } : {}),
    ...(gone.length ? { remove_bullets: gone } : {}),
    ...(added.length ? { add_bullets: added } : {}),
  }
}

export function CvEdit({ base, onSaved, onClose }: { base: BaseCv; onSaved: (base: BaseCv) => Promise<void>; onClose: () => void }) {
  const c = base.content
  const [headline, setHeadline] = useState(c.headline)
  const [summary, setSummary] = useState(c.summary)
  const [titles, setTitles] = useState(base.titles)
  const [groups, setGroups] = useState(() => skillGroupsOf(c))
  const [lines, setLines] = useState<Record<string, string>>({})
  const [added, setAdded] = useState<{ entry: string; text: string }[]>([])
  const [error, setError] = useState<string | null>(null)

  const skills = groupsToSave(groups)
  const edit = editOf(base, { headline, summary, titles, groups: skills.groups, lines, added })
  const setGroup = (at: number, change: Partial<SkillGroup>) => setGroups(groups.map((g, i) => (i === at ? { ...g, ...change } : g)))
  const entries = [...c.experience.map((e) => ({ ref: e.ref, name: `${e.title}, ${e.employer}`, bullets: e.bullets })), ...c.projects.map((p) => ({ ref: p.ref, name: p.title, bullets: p.bullets }))]
  const save = async () => {
    if (skills.problem) return setError(skills.problem)
    try {
      await onSaved(await core.editBase(base.id, base.version, edit))
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <form
      aria-label={`Wording of ${base.family}`}
      className="flex flex-col gap-5 rounded-3xl bg-card p-5 text-sm sm:p-7"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div>
        <h2 className="text-2xl leading-tight font-bold">Change the wording</h2>
        <p className="mt-1 text-muted-foreground">Employers, job titles and dates come from <a className="underline" href="#profile">your profile</a>. {base.status === "approved" ? "Saving makes a new draft; the approved one stays in use until you approve the draft." : ""}</p>
      </div>
      <TextField name="Headline" value={headline} onChange={setHeadline} />
      <TagField name="Titles it may use as a headline" values={titles} onChange={setTitles} />
      <AreaField name="Summary" value={summary} onChange={setSummary} max={1200} />
      <fieldset className="flex min-w-0 flex-col gap-4">
        <legend className="mb-2 font-heading text-lg font-semibold">Skills</legend>
        {groups.map((g, i) => (
          <div key={i} role="group" aria-label={g.name || `Group ${i + 1}`} className="flex min-w-0 flex-col gap-3">
            <TextField name="Group" value={g.name} onChange={(name) => setGroup(i, { name })} placeholder="Such as Backend" />
            <TagField name={g.name ? `Skills in ${g.name}` : "Skills in this group"} values={g.skills} onChange={(list) => setGroup(i, { skills: list })} hint={g.skills.length === 0 ? "Empty, so this group is not kept." : undefined} />
          </div>
        ))}
        <Button look="quiet" className="self-start underline" onClick={() => setGroups([...groups, { name: "", skills: [] }])}>Add a group</Button>
      </fieldset>
      {entries.map((entry) => (
        <fieldset key={entry.ref} className="flex min-w-0 flex-col gap-3">
          <legend className="mb-2 font-heading text-lg font-semibold">{entry.name}</legend>
          {entry.bullets.map((b, i) => (
            <AreaField key={b.id} name={`Line ${i + 1}`} value={lines[b.id] ?? b.text} max={400} onChange={(text) => setLines({ ...lines, [b.id]: text })} hint={lines[b.id]?.trim() === "" ? "Empty, so this line is taken out." : undefined} />
          ))}
          {added.map((a, i) => (a.entry === entry.ref ? <AreaField key={i} name="New line" value={a.text} max={400} onChange={(text) => setAdded(added.map((x, at) => (at === i ? { ...x, text } : x)))} /> : null))}
          <Button look="quiet" className="self-start underline" onClick={() => setAdded([...added, { entry: entry.ref, text: "" }])}>Add a line</Button>
        </fieldset>
      ))}
      {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button type="submit" look="primary" className="min-h-12 px-6" disabled={Object.keys(edit).length === 0}>Save the wording</Button>
        <Button className="min-h-12 px-6" onClick={onClose}>{Object.keys(edit).length === 0 ? "Close" : "Discard my changes"}</Button>
      </div>
    </form>
  )
}
