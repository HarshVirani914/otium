// The kit's choices in a form: a group of checkboxes with what each would leave, pills of which
// several can be on, a few answers to one question, and one value picked from a list. Each takes its value and reports the new one; none keeps form state.

import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox"
import { Field, FieldLabel } from "@ui-sdk/react/field"
import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectTrigger, SelectValue } from "@ui-sdk/react/select"
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio"
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle"
import { CheckIcon, ChevronDownIcon } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

const caption = "text-[0.875rem] font-medium text-muted-foreground"

export function Check({ checked, onChange, aside, children }: { checked: boolean; onChange: (checked: boolean) => void; aside?: ReactNode; children: ReactNode }) {
  return (
    <label className="flex min-h-7 cursor-pointer items-center gap-2 text-sm">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} className="grid size-4 shrink-0 place-items-center rounded-[4px] border border-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground">
        <CheckboxIndicator>
          <CheckIcon aria-hidden className="size-3" />
        </CheckboxIndicator>
      </Checkbox>
      <span className="min-w-0 flex-1">{children}</span>
      {aside !== undefined ? <span className="text-[0.875rem] text-muted-foreground tabular-nums">{aside}</span> : null}
    </label>
  )
}

export function Checks({ name, options, chosen, onChange, children }: { name: string; /** Null while they are not known. */ options: { value: string; label: string; n: number }[] | null; chosen: string[]; onChange: (chosen: string[]) => void; children?: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col">
      <legend className={cn(caption, "pb-1")}>{name}</legend>
      {options?.map((o) => (
        <Check key={o.value} checked={chosen.includes(o.value)} aside={o.n.toLocaleString("en")} onChange={(on) => onChange(on ? [...chosen, o.value] : chosen.filter((v) => v !== o.value))}>
          {o.label}
        </Check>
      ))}
      {options?.length === 0 ? <p className="text-[0.875rem] text-muted-foreground">Nothing to choose from</p> : null}
      {children}
    </fieldset>
  )
}

/** Every option in sight, several of which may be on. */
export function Pills({ name, big, hint, options, chosen, onChange, className }: { name: string; /** Its name as large as a slider's. */ big?: boolean; hint?: string; options: { value: string; label: string }[]; chosen: string[]; onChange: (chosen: string[]) => void; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <span className={big ? "font-semibold" : caption}>{name}</span>
      <ToggleGroup multiple aria-label={name} value={chosen} onValueChange={(v) => onChange(options.map((o) => o.value).filter((o) => (v as string[]).includes(o)))} className="flex flex-wrap gap-2">
        {options.map((o) => (
          <Toggle key={o.value} value={o.value} className="min-h-11 cursor-pointer rounded-full border-2 border-foreground px-4 text-sm font-semibold outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background data-pressed:bg-primary data-pressed:text-primary-foreground">
            {o.label}
          </Toggle>
        ))}
      </ToggleGroup>
      {hint ? <p className="text-[0.875rem] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

/** One answer of a few, each with what it means; `big` for the choice a page is about. */
export function OneOf({ name, value, options, big, onChange }: { big?: boolean; name: string; value: string; options: { value: string; label: string; about: string }[]; onChange: (value: string) => void }) {
  return (
    <RadioGroup aria-label={name} value={value} onValueChange={(v) => onChange(String(v))} className={big ? "flex flex-col border-b-2 border-foreground" : "flex flex-col gap-2"}>
      {options.map((o) => (
        <label key={o.value} className={cn("flex min-h-11 cursor-pointer items-start gap-3 py-1", big && "gap-4 border-t-2 border-foreground py-4")}>
          <Radio value={o.value} aria-label={o.label} className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 border-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card", big && "size-6.5")}>
            <RadioIndicator className={cn("size-2.5 rounded-full bg-foreground", big && "size-3.5")} />
          </Radio>
          <span className="min-w-0">
            <span className={cn("block font-semibold", big && "font-heading text-xl font-bold")}>{o.label}</span>
            <span className={cn("block text-[0.875rem] text-muted-foreground", big && "text-base text-foreground")}>{o.about}</span>
          </span>
        </label>
      ))}
    </RadioGroup>
  )
}

export function PickField({ name, value, options, onChange, className }: { name: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; className?: string }) {
  return (
    <Field className={cn("flex min-w-0 flex-col gap-1", className)}>
      <FieldLabel className={caption}>{name}</FieldLabel>
      <Select items={options} value={value} onValueChange={(v) => v !== null && onChange(String(v))}>
        <SelectTrigger className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-input px-3 text-left text-sm outline-none hover:border-foreground/25 focus-visible:ring-2 focus-visible:ring-ring">
          <SelectValue className="truncate" />
          <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </SelectTrigger>
        <SelectContent className="z-50 max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto rounded-[8px] border bg-popover p-1 text-sm text-popover-foreground shadow-lg outline-none">
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value} className="flex h-9 cursor-default items-center justify-between gap-3 rounded-[5px] px-2 outline-none data-highlighted:bg-accent">
              {o.label}
              <SelectItemIndicator>
                <CheckIcon aria-hidden className="size-4" />
              </SelectItemIndicator>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
