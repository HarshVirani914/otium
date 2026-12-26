// Settings: only what concerns the app itself, which is which parts of Otium are switched on, this
// Mac, when Otium speaks up and the user's data. Everything else is set where it is used, and the
// page says where. Secrets are written to the Keychain and never shown again.

import { useState, type ReactNode } from "react"

import { LookField } from "@/components/look-field"
import { NoticeAlert, errorText } from "@/components/frame"
import { TimePicker } from "@/components/time-picker"
import { Skeleton } from "@/components/ui/skeleton"
import { core, type Autopilot } from "@/core/api"
import { macApp, useMacApp } from "@/core/mac-app"
import { AGENT, letsOut, partsLine, TIME_ZONE, type Parts } from "@/core/autopilot-words"
import { useSettings } from "@/lib/use-settings"
import { AgentsPage, SchedulePanel } from "@/pages/agents"
import { ModelPage } from "@/pages/model-settings"
import { ChangesPage } from "@/pages/settings-changes"
import { SecretsPage } from "@/pages/settings-secrets"
import { TopicsForm } from "@/pages/settings-topics"
import { Ask } from "@/ui/ask"
import { Button } from "@/ui/button"
import { OnOff } from "@/ui/field"
import { Fold } from "@/ui/fold"
import { Part } from "@/ui/page"
import { Segments } from "@/ui/segments"

type State = { data: Autopilot | null; refresh: () => Promise<void> }
type Values = Map<string, unknown>
type Save = (set: Record<string, unknown>) => Promise<void>

const PARTS: [part: keyof Parts, key: string, name: string, about: string][] = [
  ["search", "pipeline.parts.search", "Find jobs", "Reads the job sites and company pages into your list."],
  ["tailor", "pipeline.parts.tailor", "Write CVs and letters", "From a base CV you approved, for the job you or Autopilot picked."],
  ["apply", "pipeline.parts.apply", "Send applications", "Fills in the forms and keeps track of the answers."],
]

const MOVED: [what: string, where: string, href: string][] = [
  ["Searches and job sites", "Jobs", "#jobs/searches"],
  ["How many a day, and which days", "Autopilot", "#autopilot"],
  ["When to follow up", "Applications", "#applications"],
  ["Which model writes and checks", "CVs", "#cvs/models"],
  ["Accounts, passwords and mail", "Profile", "#profile/accounts"],
]

export function SettingsPage({ state }: { state: State }) {
  const settings = useSettings(state.refresh)
  const { values, error, save } = settings
  return (
    <div className="grid min-w-0 items-start gap-x-14 gap-y-10 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-10">
        <NoticeAlert notice={error ? { tone: "error", title: values ? "The change was not saved" : "Could not load the settings", text: error } : null} />
        <Part title="What Otium does for you">{values ? <Does values={values} save={save} autopilot={state.data} /> : error ? null : <Skeleton className="h-48" />}
          <a className="mt-2 inline-flex min-h-11 items-center font-semibold underline" href="#setup/choose">Go through the setup again</a>
        </Part>
        <Part title="This Mac">
          <div className="flex flex-col gap-4">
            <InTheApp />
            <Newest />
            <Named name="Light or dark"><LookField /></Named>
            <div className="border-b">
              <Fold title="Start Otium by itself"><SchedulePanel /></Fold>
              <Fold title="The agents on this Mac">
                <div className="flex flex-col gap-6">
                  <TopicsForm only={AGENT} />
                  <AgentsPage />
                </div>
              </Fold>
              <Fold title="The model your agent uses"><ModelPage /></Fold>
              <Fold title="Time zone"><TopicsForm only={TIME_ZONE} /></Fold>
            </div>
          </div>
        </Part>
      </div>
      <div className="flex min-w-0 flex-col gap-10">
        <Part title="Tell me when a job needs me" about="Your Mac shows a notification, and a click on it opens the job.">{values ? <Quiet values={values} save={save} /> : error ? null : <Skeleton className="h-24" />}</Part>
        <Part title="Your data" about="It is kept on this Mac. Passwords are locked with its Keychain and are not in a backup."><YourData /></Part>
        <Part title="Looking for something else?">
          <ul className="border-b-2 border-foreground">
            {MOVED.map(([what, where, href]) => (
              <li key={href} className="flex min-h-12 items-center justify-between gap-5 border-t-2 border-foreground">
                <span>{what}</span>
                <a className="inline-flex min-h-11 items-center font-semibold underline" href={href}>{where}</a>
              </li>
            ))}
          </ul>
        </Part>
      </div>
    </div>
  )
}

/** The Mac app's own two switches; a browser has none of them. */
function InTheApp() {
  const state = useMacApp()
  if (!macApp || !state) return null
  const rows = [
    { name: "Start when I log in", about: "Otium runs without a window until you open one.", on: state.openAtLogin, set: (on: boolean) => macApp?.set({ openAtLogin: on }) },
    { name: "Show the sun in the menu bar", about: "How the day stands, and a pause, one click away.", on: state.menuBar, set: (on: boolean) => macApp?.set({ menuBar: on }) },
  ]
  return (
    <ul className="border-b-2 border-foreground">
      {rows.map(({ name, about, on, set }) => (
        <li key={name} className="border-t-2 border-foreground">
          <label className="flex min-h-14 cursor-pointer items-center gap-5 py-3">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{name}</span>
              <span className="block text-sm text-muted-foreground">{about}</span>
            </span>
            <OnOff label={name} checked={on} onChange={(to) => void set(to)} />
          </label>
        </li>
      ))}
    </ul>
  )
}

const SHOWN = 5

/** Whether a newer Otium is out, what it changes, and the update. Only the Mac app can do it: it is there while Otium is down. */
function Newest() {
  const update = useMacApp()?.update
  const [offline, setOffline] = useState(false)
  if (!macApp || !update) return null
  const newer = update.kind === "newer"
  const named = update.version ? `Otium ${update.version}` : newer ? "A new version of Otium" : "Otium"
  const more = update.changes.length - SHOWN
  const look = async () => setOffline(!(await macApp?.look()))
  return (
    <section aria-labelledby="newest" className="flex flex-col items-start gap-3">
      <div role="status">
        <h3 id="newest" className="font-semibold">{newer ? `${named} is out` : update.kind === "current" ? `${named} is up to date` : "Updates"}</h3>
        <p className="text-sm text-muted-foreground">
          {newer ? "Otium stops for a minute or a few, copies your data, updates and starts again." : update.checkedAt ? `Checked ${new Date(update.checkedAt).toLocaleString([], { weekday: "long", hour: "2-digit", minute: "2-digit" })}.` : "Otium has not found out yet whether there is a new version."}
        </p>
      </div>
      {newer && update.changes.length > 0 ? (
        <ul aria-label="What is new" className="list-disc pl-5 text-sm">
          {update.changes.slice(0, SHOWN).map((change) => <li key={change} className="break-words">{change}</li>)}
          {more > 0 ? <li>{more === 1 ? "One more change" : `${more} more changes`}</li> : null}
        </ul>
      ) : null}
      {update.problem || update.blocked ? <p role="alert" className="break-words text-destructive">{update.problem ?? update.blocked}</p> : null}
      {offline ? <p role="alert" className="text-destructive">Otium could not reach GitHub, where new versions come from.</p> : null}
      {newer && !update.blocked
        ? <Button look="primary" onClick={() => macApp?.update()}>Update now</Button>
        : <Button onClick={look}>Look for a new version</Button>}
    </section>
  )
}

const Named = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex flex-col gap-2">
    <span className="font-semibold">{name}</span>
    {children}
  </div>
)

/** The three parts, each with its switch. One whose switching on lets applications out is asked about first. */
function Does({ values, save, autopilot }: { values: Values; save: Save; autopilot: Autopilot | null }) {
  const [asking, setAsking] = useState<(typeof PARTS)[number] | null>(null)
  const on = Object.fromEntries(PARTS.map(([part, key]) => [part, values.get(key) === true])) as Parts
  const flip = (row: (typeof PARTS)[number], to: boolean) => {
    const [part, key] = row
    // Without knowing what Autopilot does, the careful answer is to ask.
    if (to && (autopilot === null || letsOut(part, { ...autopilot, parts: on }))) setAsking(row)
    else {
      setAsking(null)
      void save({ [key]: to })
    }
  }
  return (
    <div>
      <ul className="border-b-2 border-foreground">
        {PARTS.map((row) => (
          <li key={row[0]} className="border-t-2 border-foreground">
            <label className="flex min-h-14 cursor-pointer items-center gap-5 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{row[2]}</span>
                <span className="block text-sm text-muted-foreground">{row[3]}</span>
              </span>
              <OnOff label={row[2]} checked={on[row[0]]} onChange={(to) => flip(row, to)} />
            </label>
            {asking?.[0] === row[0] ? (
              <div className="pb-4">
                <Ask
                  title={`Switch on: ${row[2].toLowerCase()}?`}
                  text={`Real applications can go out again: ${row[0] === "apply" ? "those you asked for and that still wait, and Autopilot's if it is set to send by itself" : "Autopilot is set to send by itself and goes on once this is on"}.`}
                  yes="Yes, switch it on"
                  onYes={async () => {
                    await save({ [row[1]]: true })
                    setAsking(null)
                  }}
                  onNo={() => setAsking(null)}
                />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <p role="status" className="mt-3">{partsLine(on)}</p>
    </div>
  )
}

const SILENT = "pipeline.notifications.silent"
const HOURS = "pipeline.notifications.quiet_hours.enabled"
const FROM = "pipeline.notifications.quiet_hours.start"
const UNTIL = "pipeline.notifications.quiet_hours.end"

function Quiet({ values, save }: { values: Values; save: Save }) {
  const quiet = values.get(SILENT) === true ? "always" : values.get(HOURS) === true ? "hours" : "never"
  const [from, until] = [String(values.get(FROM)), String(values.get(UNTIL))]
  return (
    <div className="flex flex-col gap-3">
      <Named name="Stay quiet">
        <Segments label="Stay quiet" value={quiet} options={[{ value: "never", label: "Never" }, { value: "hours", label: `From ${from} to ${until}` }, { value: "always", label: "Always" }]} onChange={(v) => void save({ [SILENT]: v === "always", ...(v === "always" ? {} : { [HOURS]: v === "hours" }) })} />
      </Named>
      {quiet === "hours" ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <TimePicker id="quiet-from" label="Quiet from" value={from} onChange={(v) => void save({ [FROM]: v })} />
          <span>to</span>
          <TimePicker id="quiet-until" label="Quiet until" value={until} onChange={(v) => void save({ [UNTIL]: v })} />
        </div>
      ) : null}
    </div>
  )
}

function YourData() {
  const [made, setMade] = useState<{ file: string; bytes: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const backUp = async () => {
    try {
      setMade(await core.backUp())
      setError(null)
    } catch (e) {
      setMade(null)
      setError(errorText(e))
    }
  }
  return (
    <div className="flex flex-col items-start gap-3">
      <Button className="min-h-12 px-6" onClick={backUp}>Back up now</Button>
      <p role="status" className={made ? "break-all" : "sr-only"}>{made ? `Backed up to ${made.file} (${Math.max(1, Math.round(made.bytes / 1e6))} MB).` : ""}</p>
      {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
      <div className="w-full border-b">
        <Fold title="Keys and passwords"><SecretsPage /></Fold>
        <Fold title="Every change to a setting"><ChangesPage /></Fold>
      </div>
    </div>
  )
}
