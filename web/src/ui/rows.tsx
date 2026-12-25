// The kit's list: one thing per row, opened with a click or Enter, arrow keys moving between
// rows. A row says where its thing stands in a dot and a few words. Detail belongs in a panel.

import type { KeyboardEvent, ReactNode } from "react"
import { cn } from "@/lib/utils"

export type Tone = "waiting" | "sent" | "failed" | "working" | "quiet"

const dots: Record<Tone, string> = {
  waiting: "bg-warning",
  sent: "bg-success",
  failed: "bg-destructive",
  working: "bg-sun animate-pulse motion-reduce:animate-none",
  quiet: "bg-muted-foreground/50",
}

export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2 text-[0.875rem] text-muted-foreground">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", dots[tone])} />
      <span className="truncate">{children}</span>
    </span>
  )
}

/** Moves between a list's rows (`data-row`) with the arrow keys. */
export function moveRows(e: KeyboardEvent<HTMLUListElement>) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
  const rows = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[data-row]")]
  const at = rows.indexOf(document.activeElement as HTMLButtonElement)
  if (at < 0) return
  e.preventDefault()
  rows[at + (e.key === "ArrowDown" ? 1 : -1)]?.focus()
}

export function Rows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} onKeyDown={moveRows} className="divide-y border-y">
      {children}
    </ul>
  )
}

export function Row({ id, title, detail, status, onOpen }: { id?: string; title: string; detail: string; status: ReactNode; onOpen: () => void }) {
  return (
    <li id={id}>
      <button
        type="button"
        data-row
        onClick={onOpen}
        className="grid min-h-10 w-full grid-cols-1 items-center gap-x-4 gap-y-1 px-2 py-2 text-left text-sm outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_minmax(0,14rem)]"
      >
        <span className="truncate font-medium">{title}</span>
        <span className="truncate text-muted-foreground">{detail}</span>
        <span className="flex min-w-0 overflow-hidden sm:justify-end">{status}</span>
      </button>
    </li>
  )
}

export function Nothing({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-y py-12 text-center">
      <p className="text-sm font-medium">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{children}</p>
    </div>
  )
}
