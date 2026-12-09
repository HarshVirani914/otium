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

/** True while a run is open and working, and no agent holds a task: what a decision just queued waits for one. */
export function useWaitingForAgent(): { waiting: boolean; dryRun: boolean } {
  const board = usePoll(core.board, 5000)
  const run = board.data?.run
  return { waiting: run?.status === "running" && !run.paused && board.data !== null && board.data.agents.length === 0, dryRun: run?.dryRun ?? true }
}

/** Says the decision just made waits for an agent, with a button to start the picked one; nothing when someone holds a task or no run is open. */
export function WaitingForAgent() {
  const { waiting, dryRun } = useWaitingForAgent()
  const [agent] = useAgent()
  const [error, setError] = useState<string | null>(null)
  const [force, setForce] = useState(false)
  if (!waiting) return null
  const label = AGENTS.find((a) => a.value === agent)?.label
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
      <TriangleAlertIcon className="size-4 shrink-0 text-warning" />
      <span className="mr-auto min-w-0">Waiting for an agent. {agent === "none" ? "Pick one on the Run page, or run `otium run` in a terminal." : `${label} starts by itself after a few minutes, or start it now.`}</span>
      {agent !== "none" ? (
        <Button size="sm" variant="outline" onClick={() => void core.startAgent(agent, dryRun, force).then(() => (setError(null), setForce(false)), (e: unknown) => (setError(e instanceof Error ? e.message : String(e)), setForce(true)))}>
          {force ? "Start anyway" : `Start ${label}`}
        </Button>
      ) : null}
      {error ? <span className="w-full text-destructive">{error}</span> : null}
    </div>
  )
}
