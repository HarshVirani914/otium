// The sky beside the guided setup: the logo's sun, which rises a little with every step and stands
// over the horizon with its reflection once the setup is done.

import { skyAt } from "@/core/setup-words"
import { cn } from "@/lib/utils"

/** How far under the horizon the sun starts, in the drawing's units. */
const DEPTH = 132

export function Sunrise({ sun, className }: { /** From 0, still under the horizon, to 1. */ sun: number; className?: string }) {
  const { sky, low, sea } = skyAt(sun)
  const up = sun >= 1
  return (
    <div className={cn("relative overflow-hidden motion-safe:transition-colors motion-safe:duration-700", className)} style={{ backgroundColor: sky }}>
      <svg role="img" aria-label={up ? "The sun is up" : "The sun rises with every step"} viewBox="-150 -170 556 580" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full [&_*]:motion-safe:transition-[fill,opacity,transform] [&_*]:motion-safe:duration-700 [&_*]:motion-safe:ease-out">
        <rect x="-900" y="60" width="2200" height="100" fill={low} />
        <path d="M12 146A116 116 0 1 1 244 146Z" fill="#ff4d1f" style={{ transform: `translateY(${Math.round(DEPTH * (1 - sun))}px)` }} />
        <rect x="-900" y="146" width="2200" height="700" fill={sea} />
        <path d="M13 161H243A116 116 0 0 1 226 210H30A116 116 0 0 1 13 161Z" fill="#ff4d1f" style={{ opacity: up ? 1 : 0 }} />
      </svg>
    </div>
  )
}
