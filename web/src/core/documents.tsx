// The PDFs of the user that go with applications: which employer gets each and under what name, their
// versions, the names of what Otium writes per job, and the order of the merged PDF. The commands
// check every file and setting.

import { useRef, useState } from "react"
import { ArrowDownIcon, ArrowUpIcon, UploadIcon } from "lucide-react"

import { Confirm } from "@/components/confirm"
import { errorText } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { core, type DocumentFile, type DocumentList, type PerLanguage } from "@/core/api"
import { asBase64 } from "@/lib/files"
import { usePoll } from "@/lib/use-poll"
import { Button } from "@/ui/button"
import { Check, PickField } from "@/ui/choices"
import { TextField } from "@/ui/field"
import { Fold } from "@/ui/fold"
import { Part } from "@/ui/page"

type Act = (work: () => Promise<string>) => Promise<boolean>
type Language = "en" | "de" | "any"

const WHO: { value: Language; label: string }[] = [
  { value: "any", label: "Every application" },
  { value: "en", label: "English applications only" },
  { value: "de", label: "German applications only" },
]

const ROLES: Record<string, string> = { "full-time": "Full-time", "part-time": "Part-time", werkstudent: "Working student", internship: "Internship", thesis: "Thesis", freelance: "Freelance", unknown: "Not stated" }

const BUILT = [
  { key: "cv", label: "Your CV" },
  { key: "letter", label: "Your cover letter" },
  { key: "merged", label: "All in one PDF, for a form with one upload" },
] as const

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

const goesWith = (f: DocumentFile): string => {
  const kinds = f.roleTypes?.map((r) => (ROLES[r] ?? r).toLowerCase()).join(", ")
  return `Goes with ${(WHO.find((w) => w.value === (f.language ?? "any")) ?? WHO[0]!).label.toLowerCase()}${kinds ? `, for ${kinds}` : ""}`
}

export function Documents() {
  const list = usePoll(core.documents, 10_000)
  const [said, setSaid] = useState<{ error: boolean; text: string } | null>(null)
  const { data } = list
  const act: Act = async (work) => {
    try {
      const text = await work()
      setSaid({ error: false, text })
      await list.refresh()
      return true
    } catch (e) {
      setSaid({ error: true, text: errorText(e) })
      return false
    }
  }
  if (!data) return list.error ? <p role="alert" className="text-destructive">{list.error}</p> : <Skeleton className="h-96" />
  return (
    <>
      <Part title="Your PDFs" about="Transcripts, certificates and references that go with your applications. Otium writes the CV and the letter for each job itself.">
        {said ? <p role={said.error ? "alert" : "status"} className={said.error ? "break-words text-destructive" : "break-words"}>{said.text}</p> : null}
        {data.files.length > 0 ? (
          <ul aria-label="Your PDFs">
            {data.files.map((f) => <Pdf key={f.file} file={f} act={act} />)}
          </ul>
        ) : (
          <p className="text-muted-foreground">None yet. One you upload goes with every application until you say otherwise.</p>
        )}
        <div className="flex flex-wrap gap-2.5">
          <Picker label="Upload a PDF" onPick={(f) => act(async () => `${(await core.uploadDocument(f.name, await asBase64(f))).file} is kept.`)} />
          {data.files.length > 0 ? (
            <Confirm
              title="Write your documents into a folder?"
              about="The PDFs and a documents.json are written into backup/documents in your data folder, to fill another Otium from. A file that is replaced is kept beside it."
              confirm="Export"
              onConfirm={() =>
                void act(async () => {
                  const { folder, written } = await core.exportDocuments()
                  return `${written.length} files written into ${folder}.`
                })
              }
            >
              <Button>Export a backup</Button>
            </Confirm>
          ) : null}
        </div>
        {data.files.length === 0 ? <Seed act={act} /> : null}
      </Part>
      <Part title="File names" about="What the employer sees on the files Otium writes for each job.">
        <Names data={data} act={act} />
      </Part>
      {data.order.length > 1 ? (
        <Part title="Order in the merged PDF">
          <Order data={data} act={act} />
        </Part>
      ) : null}
    </>
  )
}

/** A button that asks the browser for one PDF: the only way a page may be handed a file. */
function Picker({ label, name, quiet, onPick }: { label: string; name?: string; quiet?: boolean; onPick: (file: File) => Promise<unknown> }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button look={quiet ? "quiet" : "primary"} className={quiet ? "underline" : undefined} aria-label={name} onClick={() => input.current?.click()}>
        {quiet ? null : <UploadIcon aria-hidden />}
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        accept="application/pdf"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void onPick(file)
          e.target.value = ""
        }}
      />
    </>
  )
}

function Pdf({ file: f, act }: { file: DocumentFile; act: Act }) {
  const [changing, setChanging] = useState(false)
  const open = () =>
    act(async () => {
      const { content } = await core.document(f.file, f.version)
      const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0))
      window.open(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), "_blank", "noopener")
      return `${f.file} is open in a new tab.`
    })
  return (
    <li className="flex flex-col gap-4 border-t-2 border-foreground py-4">
      <div className="flex flex-wrap items-start gap-x-5 gap-y-2">
        <div className="min-w-0 flex-[1_1_18rem]">
          <h3 className="text-xl leading-tight font-bold break-all">{f.name}</h3>
          <p>{goesWith(f)}</p>
          <p className="break-all text-muted-foreground">{[f.name === f.file ? "" : `Your file ${f.file}`, f.pages === 1 ? "1 page" : `${f.pages} pages`, size(f.bytes)].filter(Boolean).join(", ")}</p>
        </div>
        <div className="flex flex-wrap">
          <Button look="quiet" className="underline" aria-label={`Open ${f.file}`} onClick={open}>Open</Button>
          <Picker quiet label="Replace" name={`Replace ${f.file}`} onPick={(picked) => act(async () => `${f.file} is now version ${(await core.uploadDocument(f.file, await asBase64(picked))).version}.`)} />
          <Button look="quiet" className="underline" aria-label={`Change who gets ${f.file}`} aria-expanded={changing} onClick={() => setChanging(!changing)}>Change</Button>
          <Confirm title={`Stop sending ${f.file}?`} about="It leaves every application. Its versions are kept, and uploading it again lists it again." confirm="Remove" onConfirm={() => void act(async () => (await core.removeDocument(f.file), `${f.file} is no longer sent.`))}>
            <Button look="quiet" className="underline" aria-label={`Remove ${f.file}`}>Remove</Button>
          </Confirm>
        </div>
      </div>
      {changing ? <PdfForm file={f} act={act} onClose={() => setChanging(false)} /> : null}
      {f.versions.length > 1 ? (
        <Fold title="Earlier versions" aside={`Version ${f.version} is in use`}>
          <Versions file={f} act={act} />
        </Fold>
      ) : null}
    </li>
  )
}

function PdfForm({ file, act, onClose }: { file: DocumentFile; act: Act; onClose: () => void }) {
  const [name, setName] = useState(file.name)
  const [language, setLanguage] = useState<Language>(file.language ?? "any")
  const [roles, setRoles] = useState(file.roleTypes ?? [])
  return (
    <form
      aria-label={`Who gets ${file.file}`}
      className="flex flex-col gap-4 rounded-3xl bg-card p-5 sm:p-7"
      onSubmit={(e) => {
        e.preventDefault()
        void act(async () => (await core.setDocument({ file: file.file, name: name.trim(), language, role_types: roles }), "Saved.")).then((ok) => ok && onClose())
      }}
    >
      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        <TextField name="Name the employer sees" value={name} onChange={setName} />
        <PickField name="Goes with" value={language} options={WHO} onChange={(v) => setLanguage(v as Language)} />
      </div>
      <fieldset>
        <legend className="pb-1 text-[0.875rem] font-medium text-muted-foreground">Only for these kinds of job. With none ticked, every job gets it</legend>
        <div className="grid gap-x-5 sm:grid-cols-3">
          {Object.entries(ROLES).map(([role, label]) => (
            <Check key={role} checked={roles.includes(role)} onChange={(on) => setRoles(on ? [...roles, role] : roles.filter((r) => r !== role))}>{label}</Check>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2.5">
        <Button type="submit" look="primary" disabled={name.trim() === ""}>Save</Button>
        <Button look="quiet" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  )
}

const at = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })

function Versions({ file, act }: { file: DocumentFile; act: Act }) {
  return (
    <ul className="divide-y">
      {file.versions.filter((v) => v.version !== file.version).map((v) => (
        <li key={v.version} className="flex flex-wrap items-center justify-between gap-x-4">
          <span>Version {v.version}, {at(v.at)}</span>
          <Confirm title={`Use version ${v.version} of ${file.file} again?`} about="It becomes a new version. Nothing is removed." confirm="Use it" onConfirm={() => void act(async () => (await core.restoreDocument(file.file, v.version), `Version ${v.version} of ${file.file} is in use again.`))}>
            <Button look="quiet" className="underline" aria-label={`Use version ${v.version} of ${file.file} again`}>Use it again</Button>
          </Confirm>
        </li>
      ))}
    </ul>
  )
}

const plain = (value: PerLanguage, language: "en" | "de") => (typeof value === "string" ? (language === "en" ? value : "") : (value[language] ?? ""))

/** One name for every language when there is no German name. */
const joined = (en: string, de: string): PerLanguage => (de.trim() ? { ...(en.trim() ? { en: en.trim() } : {}), de: de.trim() } : en.trim())

function Names({ data, act }: { data: DocumentList; act: Act }) {
  const [names, setNames] = useState(() => Object.fromEntries(BUILT.map(({ key }) => [key, { en: plain(data[key].name, "en"), de: plain(data[key].name, "de") }])))
  const put = (key: string, changes: { en?: string; de?: string }) => setNames((n) => ({ ...n, [key]: { ...n[key]!, ...changes } }))
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        void act(async () => (await core.setBuiltNames(Object.fromEntries(BUILT.map(({ key }) => [key, joined(names[key]!.en, names[key]!.de)]))), "The names are saved."))
      }}
    >
      {BUILT.map(({ key, label }) => (
        <fieldset key={key} className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
          <legend className="pb-1.5 font-semibold">{label}</legend>
          <TextField name="Name" value={names[key]!.en} onChange={(en) => put(key, { en })} />
          <TextField name="Name in German applications" value={names[key]!.de} onChange={(de) => put(key, { de })} placeholder="The same name" />
        </fieldset>
      ))}
      <Button type="submit" className="self-start" disabled={BUILT.some(({ key }) => !names[key]!.en.trim() && !names[key]!.de.trim())}>Save the names</Button>
    </form>
  )
}

function Order({ data, act }: { data: DocumentList; act: Act }) {
  const label = (id: string) => BUILT.find((b) => b.key === id)?.label ?? id
  const move = (i: number, by: number) => {
    const order = [...data.order]
    order.splice(i + by, 0, ...order.splice(i, 1))
    return act(async () => (await core.setDocumentOrder(order), "The order is saved."))
  }
  return (
    <ol className="max-w-xl divide-y border-y">
      {data.order.map((id, i) => (
        <li key={id} className="flex items-center gap-1 py-1">
          <span className="min-w-0 flex-1 break-all">{label(id)}</span>
          <Button look="quiet" className="min-w-11 px-0" aria-label={`Move ${label(id)} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUpIcon aria-hidden /></Button>
          <Button look="quiet" className="min-w-11 px-0" aria-label={`Move ${label(id)} down`} disabled={i === data.order.length - 1} onClick={() => move(i, 1)}><ArrowDownIcon aria-hidden /></Button>
        </li>
      ))}
    </ol>
  )
}

/** Fills an empty list from a folder an export wrote, or any folder of PDFs. */
function Seed({ act }: { act: Act }) {
  const [folder, setFolder] = useState("")
  return (
    <form
      className="flex max-w-xl flex-wrap items-end gap-2.5"
      onSubmit={(e) => {
        e.preventDefault()
        void act(async () => {
          const { added, skipped } = await core.importDocuments(folder.trim())
          return `${added.length} documents taken in.${skipped.length ? ` Left out: ${skipped.map((s) => s.why).join(" ")}` : ""}`
        })
      }}
    >
      <TextField name="Or take them from a folder of PDFs" value={folder} onChange={setFolder} placeholder="/Users/you/Documents/applications" className="flex-[1_1_18rem]" />
      <Button type="submit" disabled={folder.trim() === ""}>Import</Button>
    </form>
  )
}
