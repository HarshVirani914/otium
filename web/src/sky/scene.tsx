// A job's picture: its place in flat colours in front of the sun. Which drawing and which colours
// are scenes.ts's. The wide one goes on past the drawing's edges, however wide its box is; the
// view fills the lower part of a page and moves from one job to the next.

import type { CSSProperties } from "react"

import { cn } from "@/lib/utils"
import type { FoundJob } from "@/core/api"
import { pictureOf, viewColoursOf } from "@/sky/scenes"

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

/**
 * A job's place along the bottom of a page, with the sun at `height`, 0 for low and 1 for where the
 * drawing has it. The land comes up with each new job, where motion is welcome.
 */
export function View({ job, height, dark, className }: { job: FoundJob; height: number; dark: boolean; className?: string }) {
  const { drawing } = pictureOf(job)
  const colours = viewColoursOf(job, dark)
  const [x, y, cut] = drawing.disc
  const [left, right] = drawing.edges
  const moves = "motion-safe:transition-[transform,fill] motion-safe:duration-700 motion-safe:ease-[cubic-bezier(.2,.8,.2,1)]"
  return (
    <svg role="img" aria-label={drawing.words} viewBox="-400 0 800 240" preserveAspectRatio="xMaxYMax meet" className={cn("block overflow-visible", className)}>
      <circle r="92" fill={colours.disc} className={moves} style={{ transform: `translate(${x}px, ${y + (1 - height) * 110}px)` } as CSSProperties} />
      <rect x="-1600" y={cut} width="3200" height="7" fill={colours.sky} />
      <g key={job.id} className="land">
        <g className="land-far">
          <path d={drawing.far} fill={colours.far} />
          <path d={drawing.far} transform="translate(1 0) scale(-1 1)" fill={colours.far} />
          <path d={drawing.far} transform="translate(-799 0)" fill={colours.far} />
        </g>
        <path d={drawing.near} fill={colours.near} />
        <rect x="-1600" y={left} width="1601" height="60" fill={colours.near} />
        <rect x="399" y={right} width="1200" height="60" fill={colours.near} />
      </g>
    </svg>
  )
}
