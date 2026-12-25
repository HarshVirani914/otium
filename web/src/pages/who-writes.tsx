// CVs, Who writes and checks: the model that writes each CV and letter, the one that checks every
// claim, the programs and the local server they may be, and how long the company is read up on.
// The only place these are chosen. What a choice may be, and why one is refused, is the service's.

import { useState } from "react"

import { control, type SettingItem } from "@/api"
import { errorText } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { ModelTest } from "@/core/model-test"
import { usePoll } from "@/lib/use-poll"
import { Button } from "@/ui/button"
import { PickField } from "@/ui/choices"
import { SwitchField, TextField } from "@/ui/field"
import { Fold } from "@/ui/fold"

const NAMES: Record<string, string> = {
  claude: "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  lisa: "Your model endpoint",
  local: "A model server on this Mac",
  custom: "A program of your own",
}
const TOOLS = "models.allow_tool_harnesses"
const TOOL_USERS = ["codex", "opencode", "custom"]
const WANTED = ["Tailoring", "Model"]

export function WhoWritesPage() {
  const all = usePoll(control.settingsAll, 0)
  if (!all.data) return all.error ? <p role="alert" className="text-destructive">{all.error}</p> : <Skeleton className="h-96" />
  const items = new Map(all.data.topics.filter((t) => WANTED.includes(t.name)).flatMap((t) => t.settings).map((s) => [s.key, s] as const))
  return <Form items={items} refresh={all.refresh} />
}

function Form({ items, refresh }: { items: Map<string, SettingItem>; refresh: () => Promise<void> }) {
  const [typed, setTyped] = useState<Record<string, string | boolean>>({})
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  const text = (key: string): string => String(typed[key] ?? items.get(key)?.value ?? "")
  const on = (key: string): boolean => Boolean(typed[key] ?? items.get(key)?.value)
  const set = (key: string) => (value: string | boolean) => {
    setTyped((t) => ({ ...t, [key]: value }))
    setResult(null)
  }
  const changed = (key: string): boolean => key in typed && String(typed[key]) !== String(items.get(key)?.value ?? "")
  const changes = [...items.keys()].filter(changed)
  // Sent as typed when it is no number, so that the service says what is wrong with it.
  const valueOf = (key: string): unknown => {
    const kind = items.get(key)?.kind.type
    return (kind === "int" || kind === "number") && text(key).trim() !== "" && Number.isFinite(Number(text(key))) ? Number(text(key)) : typed[key]
  }

  const save = async () => {
    try {
      await control.applySettings({ set: Object.fromEntries(changes.map((k) => [k, valueOf(k)])), reset: [] })
      await refresh()
      setTyped({})
      setResult({ ok: true, text: "Saved. The next CV is written and checked this way." })
    } catch (e) {
      // The service names a setting by its key, which nobody sees on this page.
      setResult({ ok: false, text: [...items.values()].reduce((said, i) => said.replaceAll(`${i.key}: `, `${i.label}: `), errorText(e)) })
    }
  }

  const role = (key: "models.writer" | "models.judge", name: string, about: string, test: string) => {
    const kind = items.get(key)?.kind
    const options = kind?.type === "choice" ? kind.options : []
    return (
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="font-heading text-2xl leading-tight font-bold">{name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{about}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <PickField name="Who" value={text(key)} options={options.map((o) => ({ value: o, label: NAMES[o] ?? o }))} onChange={set(key)} />
          <TextField name="Model" value={text(`${key}_model`)} placeholder="Its usual one" onChange={set(`${key}_model`)} />
        </div>
        <ModelTest role={key === "models.writer" ? "writer" : "judge"} name={test} unsaved={changed(key) || changed(`${key}_model`)} />
      </section>
    )
  }

  const chosen = [text("models.writer"), text("models.judge")]
  return (
    <form
      aria-label="Who writes and checks"
      className="flex max-w-3xl flex-col gap-9"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      {role("models.writer", "Writes CVs and letters", "Picks a base CV, chooses its lines for the job and writes the letter.", "the writer")}
      {role("models.judge", "Checks every claim", "Reads what was written against your base CV and profile. It must be another model than the writer; a small one is enough.", "the checker")}
      <p className="text-sm">One CV and letter takes one or two calls of the writer, and as many of the checker.</p>
      <div className="border-b">
        <Fold title="Other programs, and a model server on this Mac" open={on(TOOLS) || chosen.some((c) => c === "local" || TOOL_USERS.includes(c))}>
          <div className="flex flex-col gap-4">
            <div>
              <SwitchField name="Allow programs that can use tools" checked={on(TOOLS)} onChange={set(TOOLS)} />
              <p className="max-w-[70ch] text-[0.875rem] text-muted-foreground">Codex, OpenCode and a program of your own can run commands and change files while they answer, and they read the job posting. Switched on, a posting written to trick them could make them act on this Mac. Claude Code gets no tools and does not need this.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField name="Address of the model server" value={text("models.local_api")} placeholder="http://localhost:11434/v1" onChange={set("models.local_api")} hint="Ollama, LM Studio or another that speaks the OpenAI format. It needs no key." />
              <TextField name="Model it is asked for" value={text("models.local_model")} onChange={set("models.local_model")} />
            </div>
            <p className="text-[0.875rem] text-muted-foreground">Your model endpoint and its key are under <a className="underline" href="#settings/advanced">Settings, Advanced</a>.</p>
          </div>
        </Fold>
        <Fold title="Reading about the company first">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField name="Pages at most" value={text("pipeline.research.pages")} onChange={set("pipeline.research.pages")} />
            <TextField name="Minutes at most" value={text("pipeline.research.minutes")} onChange={set("pipeline.research.minutes")} />
          </div>
          <p className="mt-2 max-w-[70ch] text-[0.875rem] text-muted-foreground">Before an automatic application an agent reads the company's own pages, so that the letter can say something true about it. 0 pages reads none.</p>
        </Fold>
      </div>
      <div className="flex flex-col items-start gap-2 text-sm">
        <Button type="submit" look="main" disabled={changes.length === 0}>Save</Button>
        <div role="status">{result?.ok ? result.text : null}</div>
        {result && !result.ok ? <p role="alert" className="break-words text-destructive">{result.text}</p> : null}
      </div>
    </form>
  )
}
