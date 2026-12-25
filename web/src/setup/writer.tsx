// The setup's step for who writes and who checks. It offers what works without further consent; the
// other programs, and everything else about the models, are on the CVs page.

import { useEffect, useState } from "react"

import { control } from "@/api"
import { Skeleton } from "@/components/ui/skeleton"
import { core } from "@/core/api"
import { modelsAtFirst, modelsOf, TITLES, type Models } from "@/core/setup-words"
import { usePoll } from "@/lib/use-poll"
import { useSettings } from "@/lib/use-settings"
import { Step } from "@/setup/step"
import type { StepProps } from "@/setup/setup"
import { OneOf, PickField } from "@/ui/choices"
import { TextField } from "@/ui/field"

const CLAUDE_MODELS = [{ value: "haiku", label: "Claude Haiku" }, { value: "sonnet", label: "Claude Sonnet" }, { value: "opus", label: "Claude Opus" }]
const LOCAL = "models.local_api"
/** With the one in use, when it goes by another name. */
const claudeModels = (used: string) => (CLAUDE_MODELS.some((m) => m.value === used) ? CLAUDE_MODELS : [{ value: used, label: used }, ...CLAUDE_MODELS])

type Chosen = Models & Record<typeof LOCAL, string>

export function Writer({ nav }: StepProps) {
  const settings = useSettings()
  const harnesses = usePoll(core.harnesses, 0)
  const [typed, setTyped] = useState<Chosen | null>(null)
  const { values } = settings
  useEffect(() => {
    if (values && !typed) setTyped({ ...modelsAtFirst(values), [LOCAL]: String(values.get(LOCAL) ?? "") })
  }, [values, typed])
  if (!typed || !values || (!harnesses.data && !harnesses.error)) return settings.error ? <p role="alert" className="text-destructive">{settings.error}</p> : <Skeleton className="h-96" />

  const found = harnesses.data?.harnesses.find((h) => h.harness === "claude")?.found ?? false
  const writer = typed["models.writer"]
  const set = (to: Partial<Chosen>) => setTyped({ ...typed, ...to })
  // A choice made elsewhere is shown and kept; only these two are offered here.
  const before = modelsAtFirst(values)
  const chosen = before["models.writer"]
  const options = [
    { value: "claude", label: "Claude Code", about: found ? "Found on this Mac. It uses your Claude plan." : "Not found on this Mac. Install it, sign in to it once, then come back here." },
    { value: "local", label: "A model server on this Mac", about: "Ollama, LM Studio or another. Free and private, but a small model writes less well." },
    ...(chosen !== "claude" && chosen !== "local" ? [{ value: chosen, label: "What you chose before", about: "It stays as it is. You can change it on the CVs page." }] : []),
  ]
  // The models of one program mean nothing to the other.
  const choose = (to: string) => to !== writer && set(to === "claude" || to === "local" ? modelsOf(to) : before)
  const save = async () => {
    // One small task among many, so the model server is asked with the model that is named already.
    const all = { ...typed, "models.mail_model": typed["models.mail"] === "local" && !typed["models.mail_model"] ? typed["models.writer_model"] : typed["models.mail_model"] }
    const changed = Object.fromEntries(Object.entries(all).filter(([k, v]) => v !== String(values.get(k) ?? "")))
    if (Object.keys(changed).length > 0) await control.applySettings({ set: changed, reset: [] })
  }
  return (
    <Step nav={nav} title={TITLES.writer} about="One model writes. A second one checks every sentence against your profile, so that nothing made up gets through." check going="Looking for it" onGo={save}>
      <OneOf big name="Who writes" value={writer} options={options} onChange={choose} />
      {writer === "claude" ? (
        <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
          <PickField name="Writes" value={typed["models.writer_model"]} options={claudeModels(typed["models.writer_model"])} onChange={(v) => set({ "models.writer_model": v })} />
          {typed["models.judge"] === "claude" ? <PickField name="Checks every sentence" value={typed["models.judge_model"]} options={claudeModels(typed["models.judge_model"])} onChange={(v) => set({ "models.judge_model": v })} /> : null}
        </div>
      ) : null}
      {writer === "local" ? (
        <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
          <TextField name="Address of the server" value={typed[LOCAL]} placeholder="http://localhost:11434/v1" onChange={(v) => set({ [LOCAL]: v })} className="sm:col-span-2" />
          <TextField name="Model that writes" value={typed["models.writer_model"]} onChange={(v) => set({ "models.writer_model": v })} />
          {typed["models.judge"] === "local" ? <TextField name="Model that checks" value={typed["models.judge_model"]} onChange={(v) => set({ "models.judge_model": v })} hint="Another one than the writer" /> : null}
        </div>
      ) : null}
      <p className="max-w-[62ch] text-[0.875rem] text-muted-foreground">Codex, OpenCode and others can be chosen on the CVs page, under Who writes and checks.</p>
    </Step>
  )
}
