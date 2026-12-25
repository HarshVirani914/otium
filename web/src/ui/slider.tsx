// The kit's number on a scale: a name, the value in words and a thumb to drag. Keeps no state.

import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack, SliderValue } from "@ui-sdk/react/slider"

export function SliderField({ name, value, min, max, step = 1, big, says, onChange, onDone }: { name: string; value: number; min: number; max: number; /** A value in words, such as "12 of 15"; also what a screen reader says. */ says: (value: number) => string; step?: number; /** Its value written large, where the number is what matters. */ big?: boolean; onChange: (value: number) => void; /** Told once, when the thumb is let go: for saving. */ onDone?: (value: number) => void }) {
  return (
    <Slider value={value} min={min} max={max} step={step} onValueCommit={(v) => onDone?.(Array.isArray(v) ? (v[0] as number) : (v as number))} format={says} onValueChange={(v) => onChange(Array.isArray(v) ? (v[0] as number) : (v as number))} className="flex flex-col gap-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="font-semibold">{name}</span>
        <SliderValue className={big ? "font-heading text-[2.5rem] leading-none font-extrabold tabular-nums" : "tabular-nums"} />
      </div>
      <SliderControl className="flex h-11 cursor-pointer touch-none items-center px-3">
        <SliderTrack className="relative h-2 w-full rounded-full bg-input">
          <SliderIndicator className="h-full rounded-full bg-primary" />
          <SliderThumb aria-label={name} className="size-6 rounded-full border-3 border-background bg-primary outline-none has-focus-visible:ring-3 has-focus-visible:ring-ring" />
        </SliderTrack>
      </SliderControl>
    </Slider>
  )
}
