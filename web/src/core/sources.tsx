// Where Otium looks: the job sites, the Bundesagentur and the companies' own boards, each with its
// state and a switch, reading them all now, and adding a company. Owns no list of its own; a job
// site is read only after the user has agreed to what that risks.

import { useState, type ReactNode } from "react"
import { TrashIcon } from "lucide-react"

import { control } from "@/api"
import { Confirm } from "@/components/confirm"
import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { clock } from "@/lib/clock"
import { Skeleton } from "@/components/ui/skeleton"
import { AddBoard } from "@/core/add-board"
import { core, PORTALS, type SourceState } from "@/core/api"
import { PORTAL_CAPS, SOURCE_TOPICS, sourceLine, type Hours } from "@/core/search-words"
import { stageWords } from "@/core/words"
import { usePoll } from "@/lib/use-poll"
import { TopicsForm } from "@/pages/settings-topics"
import { Button } from "@/ui/button"
import { OnOff, SwitchField, TextField } from "@/ui/field"
import { Fold } from "@/ui/fold"

const SITES = "search.job_boards.sites"
const AGENCY = "search.bundesagentur.on"
const BY_ITSELF = "search.reading.on"
/** A list this long is searched rather than read. */
const LONG = 12

export function Sources() {
  const list = usePoll(core.sources, 5000)
  const settings = usePoll(control.settingsAll, 0)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const error = list.error ?? settings.error
  if (!list.data || !settings.data) return error ? <NoticeAlert notice={{ tone: "error", title: "Could not list where Otium looks", text: error }} /> : <Skeleton className="h-64" />

  const values = new Map(settings.data.topics.flatMap((t) => t.settings.map((s) => [s.key, s.value] as const)))
  const every = (kind: string) => Number(values.get(`search.reading.${kind}_hours`))
  const hours: Hours = { portal: every("portal"), agency_search: every("agency"), company_board: every("board") }
  const byItself = values.get(BY_ITSELF) === true
  const all = list.data.sources
  const agency = all.filter((s) => s.kind === "agency_search")
  const boards = all.filter((s) => s.kind === "company_board")
  const line = (sources: SourceState[]) => sourceLine(sources, hours, byItself)

  /** Does the work, then shows what it has to say or why it failed. */
  const act = async (key: string, failed: string, work: () => Promise<Notice | void>) => {
    setBusy(key)
    try {
      setNotice((await work()) ?? null)
      await Promise.all([list.refresh(), settings.refresh()])
    } catch (e) {
      setNotice({ tone: "error", title: failed, text: errorText(e) })
    } finally {
      setBusy(null)
    }
  }
  const put = (key: string, value: unknown) =>
    act(key, "That was not saved", async () => {
      await control.applySettings({ set: { [key]: value }, reset: [] })
    })
  const flip = (s: SourceState, on: boolean) =>
    act(s.key, "That was not switched", async () => {
      await core.setSource(s.key, on)
    })
  const addPortal = (site: string) =>
    act(site, "The site was not switched on", async () => {
      await control.applySettings({ set: { [SITES]: [...((values.get(SITES) as string[] | undefined) ?? []), site] }, reset: [] })
      // It may have been switched off before it was taken off the list.
      await core.setSource(site, true)
    })
  const remove = (s: SourceState) =>
    act(s.key, "The company was not removed", async () => {
      await core.removeBoard(s.key)
    })
  const searchNow = () =>
    act("now", "Otium did not start looking", async () => {
      const { reading, leftOut } = await core.searchNow()
      const held = leftOut.filter((l) => !l.why.startsWith("read less than")).map((l) => `${stageWords(l.source)}: ${l.why}.`)
      return reading.length === 0
        ? { tone: "info", title: "Nothing to read now", text: held.join(" ") || "Everything was read less than 10 minutes ago." }
        : { tone: "info", title: `Looking in ${reading.length} ${reading.length === 1 ? "place" : "places"}`, text: ["New jobs show up under Jobs.", ...held].join(" ") }
    })

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <SwitchField name="Look by itself while Otium runs" checked={byItself} onChange={(on) => void put(BY_ITSELF, on)} />
        <Button disabled={busy === "now"} onClick={searchNow}>Search now</Button>
      </div>
      <NoticeAlert notice={notice} />
      <ul aria-label="Where Otium looks" className="divide-y border-y">
        {PORTALS.map((site) => {
          const s = all.find((x) => x.key === site)
          const name = stageWords(site)
          return (
            <Row key={site} name={name} says={line(s ? [s] : [])} last={s}>
              {s ? (
                <OnOff label={`Read ${name}`} checked={s.state === "on"} disabled={busy === site} onChange={(on) => void flip(s, on)} />
              ) : (
                <Confirm title={`Let Otium read ${name}?`} about={`An agent reads ${name} in the browser you are signed in with, a few pages a day. ${name} may not allow automated reading and could close your account there.`} confirm={`Read ${name}`} onConfirm={() => void addPortal(site)}>
                  <Button look="quiet" className="-mr-3 underline" aria-label={`Switch on ${name}`} disabled={busy === site}>Switch on</Button>
                </Confirm>
              )}
            </Row>
          )
        })}
        <Row name="Bundesagentur für Arbeit" says={line(agency)} under={agency.length > 1 ? <Each sources={agency} busy={busy} onFlip={flip} onRemove={remove} /> : null} last={agency[0]}>
          <OnOff label="Read the Bundesagentur für Arbeit" checked={values.get(AGENCY) === true} disabled={busy === AGENCY} onChange={(on) => void put(AGENCY, on)} />
        </Row>
        <Row name="Companies' own pages" says={boards.length === 0 ? "None yet" : line(boards)} under={boards.length > 0 ? <Each sources={boards} busy={busy} onFlip={flip} onRemove={remove} /> : null} />
      </ul>
      <AddBoard onAdded={list.refresh} />
      <p className="text-[0.875rem] text-muted-foreground">
        {Number(values.get("search.reading.most_found")) > 0 ? "Otium also adds companies by itself when their jobs fit you. " : ""}The same job on several sites shows up once, with every link.
      </p>
      <Fold title="How often and how much Otium reads">
        <div className="flex flex-col gap-6">
          <TopicsForm topics={SOURCE_TOPICS} skip={[SITES, AGENCY, BY_ITSELF]} />
          <TopicsForm topics={["Caps and pacing"]} only={PORTAL_CAPS} />
        </div>
      </Fold>
    </div>
  )
}

/** A reason may bring its own full stop. */
const ended = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`)

function Row({ name, says, last, under, children }: { name: string; says: string; last?: SourceState | undefined; under?: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex flex-col py-2.5">
      <div className="flex min-h-11 items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{name}</p>
          <p className="text-[0.875rem] break-words text-muted-foreground">
            {last?.lastReadAt ? `${ended(says)} Last read ${clock(last.lastReadAt)}` : says}
          </p>
        </div>
        {children}
      </div>
      {under}
    </li>
  )
}

const inTrouble = (s: SourceState): boolean => s.state === "paused" || (s.state === "on" && s.error !== null)

/** Every source of a row, the ones that need a look first. */
function Each({ sources, busy, onFlip, onRemove }: { sources: SourceState[]; busy: string | null; onFlip: (s: SourceState, on: boolean) => void; onRemove: (s: SourceState) => void }) {
  const [typed, setTyped] = useState("")
  const wanted = typed.trim().toLowerCase()
  const shown = sources.filter((s) => s.board.toLowerCase().includes(wanted)).sort((a, b) => Number(inTrouble(b)) - Number(inTrouble(a)) || a.board.localeCompare(b.board))
  return (
    <Fold title="Show each one" plain>
      <div className="flex flex-col gap-3">
        {sources.length > LONG ? <TextField name="Find one" value={typed} onChange={setTyped} /> : null}
        <ul className="max-h-96 divide-y overflow-y-auto">
          {shown.map((s) => {
            const note = s.why ?? s.error ?? s.foundBy
            return (
              <li key={s.key} className="flex min-h-12 items-center gap-3 py-1.5 pr-1">
                <div className="min-w-0 flex-1">
                  <p className="break-words">{s.board}</p>
                  <p className="text-[0.875rem] break-words text-muted-foreground">
                    {s.postings === null ? "Not read yet" : `${s.postings.toLocaleString("en")} ${s.postings === 1 ? "job" : "jobs"}`}
                    {note ? `. ${note}` : ""}
                  </p>
                </div>
                {s.removable ? (
                  <Confirm title={`Remove ${s.board}?`} about="Otium will no longer read its jobs." confirm="Remove" onConfirm={() => onRemove(s)}>
                    <Button look="quiet" aria-label={`Remove ${s.board}`} disabled={busy === s.key}>
                      <TrashIcon aria-hidden />
                    </Button>
                  </Confirm>
                ) : null}
                <OnOff label={`Read ${s.board}`} checked={s.state === "on"} disabled={busy === s.key} onChange={(on) => onFlip(s, on)} />
              </li>
            )
          })}
        </ul>
        {shown.length === 0 ? <p className="text-muted-foreground">None is called that.</p> : null}
      </div>
    </Fold>
  )
}
