// Documents: the PDFs sent with applications, the names the employer sees and the order of the
// merged PDF, as the core keeps them. Owns the page; the commands check every file and setting.

import { useRef, useState, type FormEvent } from "react"
import { ArrowDownIcon, ArrowUpIcon, DownloadIcon, ExternalLinkIcon, PencilIcon, Trash2Icon, UploadIcon } from "lucide-react"

import { Choice } from "@/components/choice"
import { Confirm } from "@/components/confirm"
import { NoticeAlert, PageHeader, clock, errorText, type Notice } from "@/components/frame"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { core, type DocumentFile, type DocumentList, type PerLanguage } from "@/core/api"
import { DocumentForm } from "@/core/document-form"
import { usePoll } from "@/lib/use-poll"

const words = (value: PerLanguage) => (typeof value === "string" ? value : Object.entries(value).map(([l, v]) => `${v} (${l})`).join(", "))

const goesWith = (f: DocumentFile) =>
  [f.language === "en" ? "English applications" : f.language === "de" ? "German applications" : "", f.roleTypes ? f.roleTypes.join(", ") : ""].filter(Boolean).join("; ") || "every job"

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

/** The file's bytes as base64, which is how a command takes them. */
const encoded = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "")
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.readAsDataURL(file)
  })

const LABELS: Record<string, string> = { cv: "Your CV, built for each job", letter: "Your cover letter, built for each job" }

export function UploadsPage() {
  const list = usePoll(core.documents, 10000)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  /** The file whose settings are being edited. */
  const [editing, setEditing] = useState<string | null>(null)
  const data = list.data

  const act = async (work: () => Promise<string | void>): Promise<boolean> => {
    setBusy(true)
    setNotice(null)
    try {
      const said = await work()
      if (said) setNotice({ tone: "info", title: "Done", text: said })
      await list.refresh()
      return true
    } catch (error) {
      setNotice({ tone: "error", title: "That did not work", text: errorText(error) })
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader title="Documents">
          The PDFs that go with your applications: upload them, say what the employer sees them as, and who gets them. Your CV and cover letter are built for each job. Every earlier version of a PDF is kept.
        </PageHeader>
        <div className="flex flex-wrap gap-2">
          {data && data.files.length > 0 ? (
            <Confirm
              title="Write your documents into a folder?"
              about="The PDFs and a documents.json are written into backup/documents in your data folder, to seed another database from. A file that is replaced is kept beside it."
              confirm="Export"
              onConfirm={() =>
                void act(async () => {
                  const { folder, written } = await core.exportDocuments()
                  return `${written.length} files written into ${folder}.`
                })
              }
            >
              <Button variant="outline" disabled={busy}>
                <DownloadIcon data-icon="inline-start" />
                Export a backup
              </Button>
            </Confirm>
          ) : null}
          <Picker label="Upload a PDF" busy={busy} onPick={(f) => void act(async () => `${(await core.uploadDocument(f.name, await encoded(f))).file} is kept.`)} />
        </div>
      </div>
      <NoticeAlert notice={notice ?? (list.error ? { tone: "error", title: "Could not load your documents", text: list.error } : null)} />
      {!data && !list.error ? <Skeleton className="h-96" /> : null}
      {data ? <Built data={data} busy={busy} act={act} /> : null}
      {data ? <Files data={data} busy={busy} act={act} editing={editing} setEditing={setEditing} /> : null}
      {data && data.files.length === 0 ? <Seed busy={busy} act={act} /> : null}
      {data && data.order.length > 1 ? <Order data={data} busy={busy} act={act} /> : null}
    </div>
  )
}

type Act = (work: () => Promise<string | void>) => Promise<boolean>

/** A button that asks the browser for one PDF: the only way a page may be handed a file. */
function Picker({ label, busy, onPick, quiet }: { label: string; busy: boolean; onPick: (file: File) => void; quiet?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button variant={quiet ? "ghost" : "default"} size={quiet ? "sm" : "default"} disabled={busy} onClick={() => input.current?.click()}>
        {busy && !quiet ? <Spinner data-icon="inline-start" /> : <UploadIcon data-icon="inline-start" />}
        {label}
      </Button>
      <Input
        ref={input}
        type="file"
        accept="application/pdf"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) onPick(file)
          e.target.value = ""
        }}
      />
    </>
  )
}

const plain = (value: PerLanguage, language: "en" | "de") => (typeof value === "string" ? (language === "en" ? value : "") : (value[language] ?? ""))

/** One name for every language when there is no German name. */
const joined = (en: string, de: string): PerLanguage => (de.trim() ? { ...(en.trim() ? { en: en.trim() } : {}), de: de.trim() } : en.trim())

/** The names of the CV and cover letter the CV tools build for each job, and of the merged PDF. */
function Built({ data, busy, act }: { data: DocumentList; busy: boolean; act: Act }) {
  const fields = [
    { key: "cv", label: "Your CV, built for each job", value: data.cv.name },
    { key: "letter", label: "Your cover letter, built for each job", value: data.letter.name },
    { key: "merged", label: "All of it in one PDF, for a portal with one upload slot", value: data.merged.name },
  ] as const
  const [names, setNames] = useState<Record<string, { en: string; de: string }>>(() => Object.fromEntries(fields.map((f) => [f.key, { en: plain(f.value, "en"), de: plain(f.value, "de") }])))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void act(async () => {
      await core.setBuiltNames(Object.fromEntries(fields.map((f) => [f.key, joined(names[f.key]?.en ?? "", names[f.key]?.de ?? "")])))
      return "The names are saved."
    })
  }
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label="Built for each job">
      <h2 className="text-sm font-medium">Built for each job</h2>
      <form onSubmit={submit} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
        <FieldGroup className="gap-3">
          {fields.map((f) => (
            <div key={f.key} className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr] sm:items-end">
              <p className="text-sm text-muted-foreground sm:pb-2">{f.label}</p>
              <Field>
                <FieldLabel htmlFor={`name-${f.key}`}>Name the employer sees</FieldLabel>
                <Input id={`name-${f.key}`} required value={names[f.key]?.en ?? ""} onChange={(e) => setNames((n) => ({ ...n, [f.key]: { en: e.target.value, de: n[f.key]?.de ?? "" } }))} />
              </Field>
              <Field>
                <FieldLabel htmlFor={`name-de-${f.key}`}>German name (optional)</FieldLabel>
                <Input id={`name-de-${f.key}`} placeholder="the same name" value={names[f.key]?.de ?? ""} onChange={(e) => setNames((n) => ({ ...n, [f.key]: { en: n[f.key]?.en ?? "", de: e.target.value } }))} />
              </Field>
            </div>
          ))}
        </FieldGroup>
        <div>
          <Button type="submit" variant="outline" disabled={busy}>Save the names</Button>
        </div>
      </form>
    </section>
  )
}

/** Seeds an empty database from a folder an export wrote, or any folder of PDFs. */
function Seed({ busy, act }: { busy: boolean; act: Act }) {
  const [folder, setFolder] = useState("")
  return (
    <form
      className="flex max-w-xl flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void act(async () => {
          const { added, skipped } = await core.importDocuments(folder.trim())
          return `${added.length} documents taken in.${skipped.length ? ` Left out: ${skipped.map((s) => s.why).join(" ")}` : ""}`
        })
      }}
    >
      <Field>
        <FieldLabel htmlFor="seed-folder">Or fill this from a folder of PDFs</FieldLabel>
        <div className="flex gap-2">
          <Input id="seed-folder" placeholder="/Users/you/Documents/applications" value={folder} onChange={(e) => setFolder(e.target.value)} />
          <Button type="submit" variant="outline" disabled={busy || folder.trim() === ""}>Import</Button>
        </div>
      </Field>
    </form>
  )
}

function Files({ data, busy, act, editing, setEditing }: { data: DocumentList; busy: boolean; act: Act; editing: string | null; setEditing: (file: string | null) => void }) {
  const open = (file: string, version: number) =>
    act(async () => {
      const { content } = await core.document(file, version)
      const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0))
      window.open(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), "_blank", "noopener")
    })
  if (data.files.length === 0)
    return (
      <Empty className="flex-none border">
        <EmptyHeader>
          <EmptyTitle>No PDF of yours yet</EmptyTitle>
          <EmptyDescription>Upload a PDF of at most 10 MB, such as a transcript or a certificate. It goes with every application until you say otherwise.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  const being = data.files.find((f) => f.file === editing)
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label="Your documents">
      <h2 className="text-sm font-medium">Your PDFs</h2>
      {being ? (
        <DocumentForm
          key={being.file}
          document={being}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={(input) => void act(async () => void (await core.setDocument(input))).then((ok) => ok && setEditing(null))}
        />
      ) : null}
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">File</TableHead>
              <TableHead>Employer sees</TableHead>
              <TableHead>Sent with</TableHead>
              <TableHead>Version</TableHead>
              <TableHead className="pr-4"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.files.map((f) => (
              <TableRow key={f.file}>
                <TableCell className="pl-4 whitespace-normal">
                  <span className="font-medium">{f.file}</span>
                  <span className="block text-xs text-muted-foreground">{f.pages === 1 ? "1 page" : `${f.pages} pages`}, {size(f.bytes)}</span>
                </TableCell>
                <TableCell className="max-w-56 break-all whitespace-normal">{f.name}</TableCell>
                <TableCell className="whitespace-normal text-muted-foreground">{goesWith(f)}</TableCell>
                <TableCell>
                  <Versions file={f} busy={busy} act={act} />
                </TableCell>
                <TableCell className="pr-4 text-right whitespace-nowrap">
                  <Button size="icon-sm" variant="ghost" aria-label={`Settings of ${f.file}`} disabled={busy} onClick={() => setEditing(f.file)}>
                    <PencilIcon />
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void open(f.file, f.version)}>
                    <ExternalLinkIcon data-icon="inline-start" />
                    Open
                  </Button>
                  <Picker quiet label="Replace" busy={busy} onPick={(picked) => void act(async () => `${f.file} is now version ${(await core.uploadDocument(f.file, await encoded(picked))).version}.`)} />
                  <Confirm title={`Stop sending ${f.file}?`} about="It leaves every application. Its versions are kept, and uploading it again lists it again." confirm="Remove" onConfirm={() => void act(async () => { await core.removeDocument(f.file); return `${f.file} is no longer sent.` })}>
                    <Button size="icon-sm" variant="ghost" aria-label={`Remove ${f.file}`} disabled={busy}>
                      <Trash2Icon />
                    </Button>
                  </Confirm>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  )
}

/** The version in use, with the earlier ones to take up again. */
function Versions({ file, busy, act }: { file: DocumentFile; busy: boolean; act: Act }) {
  const [picked, setPicked] = useState<number | null>(null)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Choice
        label={`Version of ${file.file}`}
        size="sm"
        className="w-52"
        disabled={busy || file.versions.length < 2}
        value={String(picked ?? file.version)}
        onChange={(v) => setPicked(Number(v) === file.version ? null : Number(v))}
        options={file.versions.map((v) => ({ value: String(v.version), label: `${v.version}${v.version === file.version ? " (in use)" : ""}, ${clock(v.at)}` }))}
      />
      {picked !== null ? (
        <Confirm title={`Take version ${picked} of ${file.file} into use?`} about="It becomes a new version. Nothing is removed." confirm="Restore" onConfirm={() => void act(async () => void (await core.restoreDocument(file.file, picked))).then(() => setPicked(null))}>
          <Button size="sm" variant="outline" disabled={busy}>Restore</Button>
        </Confirm>
      ) : null}
    </div>
  )
}

/** The order the documents have in the merged PDF. */
function Order({ data, busy, act }: { data: DocumentList; busy: boolean; act: Act }) {
  const label = (id: string) => LABELS[id] ?? id
  const move = (i: number, by: number) => {
    const order = [...data.order]
    const [id] = order.splice(i, 1)
    order.splice(i + by, 0, id!)
    void act(async () => void (await core.setDocumentOrder(order)))
  }
  return (
    <div className="flex max-w-md flex-col gap-2">
      <h2 className="text-sm font-medium">Order in the merged PDF, {words(data.merged.name)}</h2>
      <ol className="flex flex-col divide-y rounded-lg border">
        {data.order.map((id, i) => (
          <li key={id} className="flex items-center gap-2 py-1 pr-1 pl-3 text-sm">
            <span className="mr-auto">{label(id)}</span>
            <Button size="icon-sm" variant="ghost" aria-label={`Move ${id} up`} disabled={busy || i === 0} onClick={() => move(i, -1)}>
              <ArrowUpIcon />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={`Move ${id} down`} disabled={busy || i === data.order.length - 1} onClick={() => move(i, 1)}>
              <ArrowDownIcon />
            </Button>
          </li>
        ))}
      </ol>
    </div>
  )
}
