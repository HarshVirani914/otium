// Applications: the ledger's applications. Every application, made by the user or by
// Otium, searched, filtered and sorted, with those that are due marked; open a row to record
// what happened since. Applications are archived, restored or deleted here, and exported.

import { DatePicker } from "@/components/date-picker"
import { Fragment, useState } from "react"
import { ArchiveIcon, ArchiveRestoreIcon, ArrowDownUpIcon, DownloadIcon, PlusIcon, Trash2Icon } from "lucide-react"

import { core, type Application, type Removal } from "@/core/api"
import { label, Milestones, sortApplications, SORTS, Timeline, weekOf, type Sort } from "@/core/application-timeline"
import { PostingLink } from "@/core/posting-link"
import { Replies } from "@/core/replies"
import { Confirm } from "@/components/confirm"
import { NoticeAlert, PageHeader, errorText, type Notice } from "@/components/frame"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { usePoll } from "@/lib/use-poll"

const STATUSES = ["Applied", "Replied", "Interviewing", "Offer", "Rejected", "Ghosted", "Withdrawn"]
const ALL = "all"

const isDue = (a: Application) => (a.due?.length ?? 0) > 0

/** The dates kept on an application, and why it is due; the service decides what is due. */
function dates(a: Application): string {
  const due = new Set(a.due)
  return [
    a.deadline ? `Deadline ${a.deadline}${due.has("deadline") ? " (due)" : ""}` : "",
    a.followUp ? `Follow up ${a.followUp}${due.has("follow_up") ? " (due)" : ""}` : "",
    due.has("no_reply") ? "No reply, follow up" : "",
  ].filter(Boolean).join("\n")
}

const bothLists = async () => {
  const [current, archived] = await Promise.all([core.applications(), core.applications(true)])
  return { current: current.applications, archived: archived.applications }
}

const many = (n: number) => (n === 1 ? "1 application" : `${n} applications`)

const DONE = { archive_applications: "Archived", restore_applications: "Restored", delete_applications: "Deleted" } as const

export function ApplicationsPage() {
  const list = usePoll(bothLists, 10000)
  const [view, setView] = useState<"current" | "archived">("current")
  const [sort, setSort] = useState<Sort>("added")
  const [reversed, setReversed] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState(ALL)
  const [by, setBy] = useState(ALL)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const rows = list.data?.[view] ?? []
  const archivedCount = list.data?.archived.length ?? 0
  const archived = view === "archived"
  const open = rows.find((a) => a.id === openId) ?? null
  const words = search.trim().toLowerCase()
  const shown = sortApplications(
    rows.filter(
      (a) =>
        (words === "" || `${a.company} ${a.role} ${a.notes} ${a.contacts}`.toLowerCase().includes(words)) &&
        (status === ALL || (status === "due" ? isDue(a) : a.status === status)) &&
        (by === ALL || a.channel === by),
    ),
    sort,
    reversed,
  )
  // A row filtered out of sight is never acted on.
  const chosen = shown.filter((a) => selected.has(a.id))
  const choose = (ids: string[], on: boolean) =>
    setSelected((before) => {
      const next = new Set(before)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })

  const run = async (work: () => Promise<unknown>, said: string): Promise<boolean> => {
    setBusy(true)
    try {
      await work()
      setNotice({ tone: "info", title: said, text: "" })
      await list.refresh()
      return true
    } catch (error) {
      setNotice({ tone: "error", title: "That did not work", text: errorText(error) })
      return false
    } finally {
      setBusy(false)
    }
  }

  const remove = async (command: keyof typeof DONE, targets: Application[]) => {
    setBusy(true)
    try {
      const done: Removal = await core.removal(command, targets.map((a) => a.id))
      choose(done.jobs, false)
      if (done.jobs.includes(openId ?? "")) setOpenId(null)
      const name = (id: string) => targets.find((a) => a.id === id)?.company ?? id
      setNotice(
        done.errors.length > 0
          ? { tone: "error", title: `${DONE[command]} ${done.jobs.length} of ${targets.length}`, text: done.errors.map((e) => `${name(e.job_id)}: ${e.message}`).join("\n") }
          : { tone: "info", title: `${DONE[command]} ${many(done.jobs.length)}`, text: "" },
      )
      await list.refresh()
    } catch (error) {
      setNotice({ tone: "error", title: "That did not work", text: errorText(error) })
    } finally {
      setBusy(false)
    }
  }

  /** The buttons that act on `targets`: one row's icons, or the selection's labelled ones. */
  const actions = (targets: Application[], icon: boolean) => {
    const what = targets.length === 1 && targets[0] ? `${targets[0].company}, ${targets[0].role}` : many(targets.length)
    const button = (text: string, Icon: typeof ArchiveIcon) => (
      <Button variant={icon ? "ghost" : "outline"} size={icon ? "icon-sm" : "sm"} disabled={busy} aria-label={icon ? `${text} ${what}` : undefined} title={icon ? text : undefined}>
        <Icon data-icon={icon ? undefined : "inline-start"} />
        {icon ? null : text}
      </Button>
    )
    if (!archived) {
      return (
        <Confirm title={`Archive ${what}?`} about="It leaves the list and its folder moves to applications/_archive. You can restore it under Archived." confirm="Archive" onConfirm={() => void remove("archive_applications", targets)}>
          {button("Archive", ArchiveIcon)}
        </Confirm>
      )
    }
    return (
      <>
        <Button variant={icon ? "ghost" : "outline"} size={icon ? "icon-sm" : "sm"} disabled={busy} aria-label={icon ? `Restore ${what}` : undefined} title={icon ? "Restore" : undefined} onClick={() => void remove("restore_applications", targets)}>
          <ArchiveRestoreIcon data-icon={icon ? undefined : "inline-start"} />
          {icon ? null : "Restore"}
        </Button>
        <Confirm title={`Delete ${what} for good?`} about="The folder with its documents, the contacts, notes and dates are deleted. This cannot be undone. Otium still remembers the role and will not apply to it again." confirm="Delete for good" onConfirm={() => void remove("delete_applications", targets)}>
          {button("Delete for good", Trash2Icon)}
        </Confirm>
      </>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader title="Applications">Every application, yours and Otium's. Change the status right in the row as things happen; open one for contacts, notes and dates.</PageHeader>
        <div className="flex gap-2">
          <Button variant="outline" disabled={busy} aria-expanded={exporting} onClick={() => setExporting((e) => !e)}>
            <DownloadIcon data-icon="inline-start" />
            Export
          </Button>
          <Button disabled={busy} aria-expanded={adding} onClick={() => setAdding((a) => !a)}>
            <PlusIcon data-icon="inline-start" />
            Add application
          </Button>
        </div>
      </div>
      <NoticeAlert notice={notice ?? (list.error ? { tone: "error", title: "Could not load the applications", text: list.error } : null)} />
      {exporting ? <ExportForm busy={busy} onExport={async (folder) => { if (await run(() => core.exportData(folder), `Exported to ${folder}`)) setExporting(false) }} /> : null}
      {adding ? <AddForm busy={busy} onAdd={async (a) => { if (await run(() => core.add(a), "Added")) setAdding(false) }} /> : null}
      <Replies onChanged={list.refresh} />
      {!list.data && !list.error ? <Skeleton className="h-48" /> : null}
      {list.data && (archivedCount > 0 || archived) ? (
        <ToggleGroup variant="outline" value={[view]} onValueChange={(v: string[]) => { if (v[0]) { setView(v[0] as typeof view); setSelected(new Set()); setStatus(ALL) } }} aria-label="Which applications">
          <ToggleGroupItem value="current">Current ({list.data.current.length})</ToggleGroupItem>
          <ToggleGroupItem value="archived">Archived ({archivedCount})</ToggleGroupItem>
        </ToggleGroup>
      ) : null}
      {list.data && rows.length === 0 ? (
        <Empty className="flex-none border">
          <EmptyHeader>
            <EmptyTitle>{archived ? "Nothing archived" : "No application yet"}</EmptyTitle>
            <EmptyDescription>{archived ? "Applications you archive wait here until you restore or delete them." : "Add one you made yourself. Otium's appear here once a run applies."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      {rows.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <Input type="search" aria-label="Search the applications" placeholder="Search company, role, notes" className="max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={status} onValueChange={(v) => v && setStatus(v)}>
            <SelectTrigger aria-label="Filter by status">
              <SelectValue>{status === ALL ? "Every status" : status === "due" ? "Due now" : label(status)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Every status</SelectItem>
              <SelectItem value="due">Due now ({rows.filter(isDue).length})</SelectItem>
              {[...new Set([...STATUSES, ...rows.map((a) => a.status)])].map((s) => (
                <SelectItem key={s} value={s}>{label(s)} ({rows.filter((a) => a.status === s).length})</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ToggleGroup variant="outline" value={[by]} onValueChange={(v: string[]) => v[0] && setBy(v[0])} aria-label="Who applied">
            <ToggleGroupItem value={ALL}>Everyone</ToggleGroupItem>
            <ToggleGroupItem value="autopilot">Otium</ToggleGroupItem>
            <ToggleGroupItem value="manual">You</ToggleGroupItem>
          </ToggleGroup>
          <Select value={sort} onValueChange={(v) => { if (v) { setSort(v as Sort); setReversed(false) } }}>
            <SelectTrigger aria-label="Sort by">
              <SelectValue>Sort: {SORTS[sort]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(SORTS).map(([key, name]) => (
                <SelectItem key={key} value={key}>{name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="icon" aria-label="Reverse the order" title="Reverse the order" aria-pressed={reversed} onClick={() => setReversed((r) => !r)}>
            <ArrowDownUpIcon />
          </Button>
          <span className="text-sm text-muted-foreground" role="status">{shown.length} of {rows.length}</span>
        </div>
      ) : null}
      {rows.length > 0 && shown.length === 0 ? <p className="text-sm text-muted-foreground">No application matches these filters.</p> : null}
      {chosen.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Selected applications">
          <span className="text-sm">{chosen.length} selected</span>
          {actions(chosen, false)}
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear selection</Button>
        </div>
      ) : null}
      {shown.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 pl-4">
                  <Checkbox aria-label="Select all shown" checked={chosen.length === shown.length} indeterminate={chosen.length > 0 && chosen.length < shown.length} onCheckedChange={(on) => choose(shown.map((a) => a.id), on)} />
                </TableHead>
                <TableHead>Company</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Applied by</TableHead>
                <TableHead>Timeline</TableHead>
                <TableHead className="text-right">Due</TableHead>
                <TableHead className="pr-4"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((a, i) => {
                const week = weekOf(a, sort)
                const previous = shown[i - 1]
                return (
                <Fragment key={a.id}>
                {week !== null && (!previous || weekOf(previous, sort) !== week) ? (
                  <TableRow className="hover:bg-transparent">
                    <TableHead colSpan={8} scope="colgroup" className="bg-muted/40 pl-4 text-xs text-muted-foreground">{week}</TableHead>
                  </TableRow>
                ) : null}
                <TableRow className="cursor-pointer" data-state={selected.has(a.id) ? "selected" : undefined} onClick={() => setOpenId(a.id)}>
                  <TableCell className="pl-4" onClick={(e) => e.stopPropagation()}>
                    <Checkbox aria-label={`Select ${a.company}, ${a.role}`} checked={selected.has(a.id)} onCheckedChange={(on) => choose([a.id], on)} />
                  </TableCell>
                  <TableCell className="font-medium">
                    <Button type="button" variant="link" className="h-auto p-0 text-foreground" onClick={() => setOpenId(a.id)}>{a.company}</Button>
                  </TableCell>
                  <TableCell className="max-w-72 truncate text-muted-foreground">{a.role}</TableCell>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Select value={a.status} disabled={busy || archived} onValueChange={(v) => v && v !== a.status && void run(() => core.update(a.id, { status: v }), `${a.company}: ${label(v)}`)}>
                      <SelectTrigger size="sm" className="w-36" aria-label={`Status of ${a.company}, ${a.role}`}>
                        <SelectValue>{label(a.status)}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {[...new Set([a.status, ...STATUSES])].map((s) => (
                          <SelectItem key={s} value={s}>{label(s)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{a.channel === "autopilot" ? "Otium" : "You"}</TableCell>
                  <TableCell><Milestones application={a} /></TableCell>
                  <TableCell className={`whitespace-pre-line text-right font-mono text-xs ${isDue(a) ? "font-semibold text-warning" : "text-muted-foreground"}`}>
                    {dates(a)}
                  </TableCell>
                  <TableCell className="pr-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>{actions([a], true)}</TableCell>
                </TableRow>
                </Fragment>
                )
              })}
            </TableBody>
          </Table>
        </div>
      ) : null}
      <Sheet open={open !== null} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent className="w-full gap-0 sm:max-w-lg">
          {open ? (
            <>
              <SheetHeader>
                <SheetTitle>{open.company}</SheetTitle>
                <SheetDescription>{open.role}</SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-5 overflow-y-auto px-4 pb-6">
                <Timeline application={open} />
                {archived ? null : <EditForm key={open.id} application={open} busy={busy} onSave={(changes) => void run(() => core.update(open.id, changes), "Saved")} notice={notice} />}
                <div className="flex flex-wrap gap-2">{actions([open], false)}</div>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  )
}

function EditForm({ application, busy, onSave, notice }: { application: Application; busy: boolean; onSave: (changes: Parameters<typeof core.update>[1]) => void; notice: Notice }) {
  const [status, setStatus] = useState(application.status)
  const [contacts, setContacts] = useState(application.contacts)
  const [notes, setNotes] = useState(application.notes)
  const [followUp, setFollowUp] = useState(application.followUp ?? "")
  const [deadline, setDeadline] = useState(application.deadline ?? "")
  // Only what was changed here is sent, so a change made meanwhile elsewhere is not undone.
  const changes = {
    ...(status !== application.status ? { status } : {}),
    ...(contacts !== application.contacts ? { contacts } : {}),
    ...(notes !== application.notes ? { notes } : {}),
    ...(followUp !== (application.followUp ?? "") ? { follow_up: followUp } : {}),
    ...(deadline !== (application.deadline ?? "") ? { deadline } : {}),
  }
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        onSave(changes)
      }}
    >
      <PostingLink url={application.url} className="text-sm" />
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="status">Status</FieldLabel>
          <Select value={status} onValueChange={(v) => v && setStatus(v)}>
            <SelectTrigger id="status">
              <SelectValue>{label(status)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>{label(s)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="follow-up">Follow up on</FieldLabel>
          <DatePicker id="follow-up" value={followUp} onChange={setFollowUp} />
        </Field>
        <Field>
          <FieldLabel htmlFor="deadline">Deadline</FieldLabel>
          <DatePicker id="deadline" value={deadline} onChange={setDeadline} />
        </Field>
        <Field>
          <FieldLabel htmlFor="contacts">Contacts</FieldLabel>
          <Textarea id="contacts" maxLength={2000} value={contacts} onChange={(e) => setContacts(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="notes">Notes</FieldLabel>
          <Textarea id="notes" maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </FieldGroup>
      <NoticeAlert notice={notice?.tone === "error" ? notice : null} />
      <Button type="submit" className="self-start" disabled={busy || Object.keys(changes).length === 0}>
        {busy ? <Spinner data-icon="inline-start" /> : null}
        Save
      </Button>
    </form>
  )
}

function ExportForm({ busy, onExport }: { busy: boolean; onExport: (folder: string) => Promise<void> }) {
  const [folder, setFolder] = useState("")
  return (
    <form
      className="flex max-w-xl flex-col gap-3 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault()
        void onExport(folder.trim())
      }}
    >
      <Field>
        <FieldLabel htmlFor="folder">Folder to export into (a new or empty one, given from the root)</FieldLabel>
        <Input id="folder" required placeholder="/Users/you/otium-export" value={folder} onChange={(e) => setFolder(e.target.value)} />
      </Field>
      <Button type="submit" className="self-start" disabled={busy || !folder.trim()}>Write the files</Button>
    </form>
  )
}

function AddForm({ busy, onAdd }: { busy: boolean; onAdd: (a: { company: string; role: string; url: string }) => Promise<void> }) {
  const [company, setCompany] = useState("")
  const [role, setRole] = useState("")
  const [url, setUrl] = useState("")
  return (
    <form
      className="flex max-w-xl flex-col gap-4 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault()
        void onAdd({ company, role, url })
      }}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="company">Company</FieldLabel>
          <Input id="company" required maxLength={200} value={company} onChange={(e) => setCompany(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="role">Role</FieldLabel>
          <Input id="role" required maxLength={200} value={role} onChange={(e) => setRole(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="url">Posting address (optional)</FieldLabel>
          <Input id="url" type="url" maxLength={2000} value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
      </FieldGroup>
      <Button type="submit" className="self-start" disabled={busy || !company.trim() || !role.trim()}>Add</Button>
    </form>
  )
}
