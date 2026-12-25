// The kit's form fields: a labelled line of text, a block of text that grows, a switch, and a
// list typed as tags. Each takes a value and reports the new one; none keeps form state.

import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field"
import { Input } from "@ui-sdk/react/input"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { Textarea } from "@ui-sdk/react/textarea"
import { XIcon } from "lucide-react"
import { useState } from "react"
import { numberTyped } from "@/core/profile-words"
import { cn } from "@/lib/utils"

const control =
  "w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 hover:border-foreground/25 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
const label = "text-[0.875rem] font-medium text-muted-foreground"
const hint = "text-[0.875rem] text-muted-foreground"

type Common = { name: string; hint?: string; className?: string }

export function TextField({ name, value, onChange, placeholder, type, autoComplete, inputMode, field, hint: help, className }: Common & { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; autoComplete?: string; inputMode?: "numeric"; /** Its name in a form that is submitted. */ field?: string }) {
  return (
    <Field className={cn("flex min-w-0 flex-col gap-1", className)}>
      <FieldLabel className={label}>{name}</FieldLabel>
      <Input className={cn(control, "h-10")} type={type} autoComplete={autoComplete} inputMode={inputMode} name={field} value={value} placeholder={placeholder} onValueChange={(v) => onChange(v)} />
      {help ? <FieldDescription className={hint}>{help}</FieldDescription> : null}
    </Field>
  )
}

export function AreaField({ name, value, onChange, placeholder, max, hint: help, className }: Common & { value: string; onChange: (v: string) => void; placeholder?: string; /** The most characters it takes. */ max?: number }) {
  return (
    <Field className={cn("flex min-w-0 flex-col gap-1", className)}>
      <FieldLabel className={label}>{name}</FieldLabel>
      <Textarea autoResize {...(max ? { maxLength: max } : {})} className={cn(control, "max-h-80 min-h-24 resize-none py-2 leading-6")} value={value} placeholder={placeholder} onValueChange={(v) => onChange(v)} />
      {help ? <FieldDescription className={hint}>{help}</FieldDescription> : null}
    </Field>
  )
}

/** The switch by itself, for a row that says in other words what it switches. */
export function OnOff({ label: named, checked, disabled, onChange }: { label?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <Switch {...(named ? { "aria-label": named } : {})} checked={checked} disabled={disabled ?? false} onCheckedChange={(v) => onChange(v)} className="relative flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-input p-0.5 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50 data-checked:bg-primary">
      <SwitchThumb className="size-5 rounded-full bg-background transition-transform data-checked:translate-x-5" />
    </Switch>
  )
}

export function SwitchField({ name, checked, onChange }: { name: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm">
      <OnOff checked={checked} onChange={onChange} />
      {name}
    </label>
  )
}

/** Takes digits only, so what is typed is always a number or empty. */
export function NumberField({ value, onChange, ...field }: { name: string; value: number | null; onChange: (value: number | null) => void; hint?: string; placeholder?: string; className?: string }) {
  return (
    <TextField
      {...field}
      inputMode="numeric"
      value={value === null ? "" : String(value)}
      onChange={(typed) => {
        const n = numberTyped(typed)
        if (n !== undefined) onChange(n)
      }}
    />
  )
}

/** A list of short values: Enter adds what is typed, Backspace in an empty box removes the last. */
export function TagField({ name, values, onChange, placeholder = "Type and press Enter", hint: help, className }: Common & { values: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [typed, setTyped] = useState("")
  const add = () => {
    const value = typed.trim()
    if (value && !values.includes(value)) onChange([...values, value])
    setTyped("")
  }
  return (
    <Field className={cn("flex min-w-0 flex-col gap-1", className)}>
      <FieldLabel className={label}>{name}</FieldLabel>
      {values.length > 0 ? (
        <ul className="flex flex-wrap gap-1 pb-1">
          {values.map((v) => (
            <li key={v} className="flex min-h-6 max-w-full items-center gap-1 rounded-[6px] bg-accent py-0.5 pr-0.5 pl-2 text-[0.875rem]">
              <span className="min-w-0 break-words">{v}</span>
              <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))} className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <XIcon className="size-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Input
        className={cn(control, "h-10")}
        value={typed}
        placeholder={placeholder}
        onValueChange={(v) => setTyped(v)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            add()
          } else if (e.key === "Backspace" && !typed) onChange(values.slice(0, -1))
        }}
      />
      {help ? <FieldDescription className={hint}>{help}</FieldDescription> : null}
    </Field>
  )
}
