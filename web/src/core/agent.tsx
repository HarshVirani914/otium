// The agent the dashboard starts, and the notice that work waits for one. The pick lives in the
// settings store (agent.start), so the service starts the same agent by itself when work waits;
// the pages only read and write it, and ask the core whether anyone is working.

import { useEffect, useState } from "react"
import { TriangleAlertIcon } from "lucide-react"

import { control } from "@/api"
import { Button } from "@/components/ui/button"
import { core } from "@/core/api"
import { usePoll } from "@/lib/use-poll"

export const AGENTS = [
  { value: "claude", label: "Claude Code" },
  { value: "codex", label: "Codex" },
  { value: "hermes", label: "Hermes" },
  { value: "none", label: "I start the agent myself" },
]
const KEY = "agent.start"
const OLD_KEY = "otium.agent"

/** The agent the Start buttons launch, from the settings. A pick an earlier version kept in this browser is moved there once. */
export function useAgent(): [string, (agent: string) => Promise<void>] {
  const [agent, set] = useState("none")
  useEffect(() => {
    void control
      .settingsAll()
      .then(async ({ topics }) => {
        const stored = String(topics.flatMap((t) => t.settings).find((s) => s.key === KEY)?.value ?? "none")
        const old = typeof localStorage === "undefined" ? null : localStorage.getItem(OLD_KEY)
        if (stored === "none" && old && old !== "none" && AGENTS.some((a) => a.value === old)) {
          await control.applySettings({ set: { [KEY]: old }, reset: [] })
          set(old)
        } else set(stored)
        // Forgotten only once the setting holds the pick, so that a failed save loses nothing.
        if (old !== null) localStorage.removeItem(OLD_KEY)
      })
      .catch(() => undefined)
  }, [])
  return [agent, async (next) => (await control.applySettings({ set: { [KEY]: next }, reset: [] }), set(next))]
}

/** Says the decision just made about `job` waits for an agent, with a button to start the picked one; nothing while one is at work. */
export function WaitingForAgent({ job }: { job?: string }) {
  const state = usePoll(core.autopilot, 5000)
  const [agent] = useAgent()
  const [error, setError] = useState<string | null>(null)
  const [force, setForce] = useState(false)
  const a = state.data
  if (!a || a.agents.length > 0) return null
  const stopped = !a.on && !a.now && a.jobs.some((j) => j.id === job)
  const label = AGENTS.find((x) => x.value === agent)?.label
  const says = stopped
    ? "Autopilot took this job and is off. The job goes on once you switch Autopilot on."
    : agent === "none"
      ? "Waiting for an agent. Pick one under Settings, Applying, Agents on this Mac, or run `otium work` in a terminal."
      : `Waiting for an agent. ${label} starts by itself after a few minutes, or start it now.`
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
      <TriangleAlertIcon className="size-4 shrink-0 text-warning" />
      <span className="min-w-0 flex-1 basis-48">{says}</span>
      {agent !== "none" && !stopped ? (
        <Button size="sm" variant="outline" onClick={() => void core.startAgent(agent, force).then(() => (setError(null), setForce(false)), (e: unknown) => (setError(e instanceof Error ? e.message : String(e)), setForce(true)))}>
          {force ? "Start anyway" : `Start ${label}`}
        </Button>
      ) : null}
      {error ? <span className="w-full text-destructive">{error}</span> : null}
    </div>
  )
}
