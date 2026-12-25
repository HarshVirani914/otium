// A job's picture: its place in flat colours in front of the sun. Which drawing and which colours
// are scenes.ts's. The wide one goes on past the drawing's edges, however wide its box is.

import { cn } from "@/lib/utils"
import type { FoundJob } from "@/core/api"
import { pictureOf } from "@/sky/scenes"

export function Scene({ job, wide, className }: { job: FoundJob; wide?: boolean; className?: string }) {
  const { drawing, colours } = pictureOf(job)
  const [x, y, cut] = drawing.disc
  const [left, right] = drawing.edges
  return (
    <svg
      {...(wide ? { role: "img", "aria-label": drawing.words } : { "aria-hidden": true })}
      viewBox={wide ? "-150 -10 700 250" : "0 0 400 240"}
      preserveAspectRatio="xMidYMax slice"
      className={cn("block", className)}
    >
      <rect x="-800" y="-400" width="2000" height="640" fill={colours.sky} />
      <circle cx={x} cy={y} r={wide ? 84 : 76} fill={colours.disc} />
      <rect x="-800" y={cut} width="2000" height={wide ? 6 : 8} fill={colours.sky} />
      {/* The far line is mirrored at both edges, where it meets itself. */}
      {wide ? <path d={drawing.far} transform="translate(1 0) scale(-1 1)" fill={colours.far} /> : null}
      {wide ? <path d={drawing.far} transform="translate(799 0) scale(-1 1)" fill={colours.far} /> : null}
      <path d={drawing.far} fill={colours.far} />
      <path d={drawing.near} fill={colours.near} />
      {wide ? <rect x="-800" y={left} width="801" height="100" fill={colours.near} /> : null}
      {wide ? <rect x="399" y={right} width="801" height="100" fill={colours.near} /> : null}
    </svg>
  )
}
