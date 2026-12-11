// The kit's one-of-a-few choice: every option visible, one click to change it.

import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control"

export function Segments({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <SegmentedControl aria-label={label} value={value} onValueChange={(v) => onChange(String(v))} className="flex flex-wrap gap-1">
      {options.map((o) => (
        <SegmentedControlItem key={o.value} value={o.value} className="h-8 min-w-10 rounded-[6px] border border-input px-3 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-checked:border-foreground data-checked:text-foreground">
          {o.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}
