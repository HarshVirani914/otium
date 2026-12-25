// The setup's step for who fills in the forms: the agent on this Mac that Otium starts, and the
// Chrome window it works in. Installing Otium's plugin into the agent is part of choosing it.

import { useEffect, useState } from "react"

import { control } from "@/api"
import { Skeleton } from "@/components/ui/skeleton"
import { AGENTS } from "@/core/agent"
import { core, type HarnessRow } from "@/core/api"
import { TITLES } from "@/core/setup-words"
import { usePoll } from "@/lib/use-poll"
import { useSettings } from "@/lib/use-settings"
import type { StepProps } from "@/setup/setup"
import { Step } from "@/setup/step"
import { OneOf } from "@/ui/choices"

const KEY = "agent.start"

export function Browser({ nav }: StepProps) {
  const list = usePoll(core.harnesses, 0)
  const settings = useSettings()
  const [agent, setAgent] = useState<string | null>(null)
  const rows = list.data?.harnesses
  const { values } = settings
  const agents = AGENTS.filter((a) => a.value !== "none").flatMap((a) => {
    const row = rows?.find((h) => h.harness === a.value)
    return row ? [{ ...a, row }] : []
  })
  useEffect(() => {
    if (agent !== null || !values || !rows) return
    const saved = String(values.get(KEY) ?? "none")
    setAgent(saved !== "none" ? saved : (agents.find((a) => a.row.found)?.value ?? ""))
  })
  if (agent === null) return settings.error ?? list.error ? <p role="alert" className="text-destructive">{settings.error ?? list.error}</p> : <Skeleton className="h-96" />

  const row = agents.find((a) => a.value === agent)?.row
  const adds = row !== undefined && row.installable && !row.installed
  const save = async () => {
    await control.applySettings({ set: { [KEY]: agent }, reset: [] })
    // What it notes is for starting the agent by hand; Otium starts it with all it needs.
    if (adds) await core.installPlugin(agent)
  }
  return (
    <Step nav={nav} title={TITLES.browser} about="An agent on this Mac reads each form and fills it in. It works in a Google Chrome window of its own, with its own sign-ins, so your everyday browser stays yours." stuck={!row?.found} check going={adds ? "Adding Otium to it" : "Looking at this Mac"} go={adds ? "Add Otium to it" : "Next"} onGo={save}>
      <OneOf big name="Agent" value={agent} options={agents.map(({ value, label, row }) => ({ value, label, about: aboutOf(row) }))} onChange={setAgent} />
      {row && !row.found ? <p>Install {row.label} and sign in to it once, then come back here.</p> : null}
      {row && adds ? <p className="max-w-[62ch]">Your Mac may ask once whether {row.label} may use Otium's key in the Keychain. Allow it.</p> : null}
      <p className="max-w-[62ch]">Otium types no password of yours. When a site wants your own login, the job waits for you under Applications.</p>
    </Step>
  )
}

function aboutOf(h: HarnessRow): string {
  if (!h.found) return "Not found on this Mac"
  if (!h.installable) return "Found on this Mac"
  return h.installed ? "Found on this Mac, and Otium is added to it" : "Found on this Mac. Otium adds its skills and tools to it, and changes nothing else."
}
