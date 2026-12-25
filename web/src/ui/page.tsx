// The kit's page: the body under the header, which has the page's title, with the page's actions and
// the links between its views. Owns the page's width and rhythm; holds no state.

import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export function Page({ actions, children, wide }: { actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cn("flex w-full min-w-0 flex-col gap-6", wide ? "max-w-6xl" : "max-w-3xl")}>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      {children}
    </div>
  )
}

/** Links between a page's views; the address keeps the one open. */
export function SubNav({ label, items, current }: { label: string; items: { href: string; id: string; label: string; count?: number }[]; current: string }) {
  return (
    <nav aria-label={label} className="flex gap-x-6 overflow-x-auto">
      {items.map((item) => (
        <a
          key={item.id}
          href={item.href}
          aria-current={item.id === current ? "page" : undefined}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 border-b-3 border-transparent font-semibold whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground aria-[current=page]:border-foreground aria-[current=page]:text-foreground"
        >
          {item.label}
          {item.count ? <span className="grid h-6 min-w-6 place-items-center rounded-full bg-notice px-1.5 text-xs text-notice-foreground tabular-nums">{item.count}</span> : null}
        </a>
      ))}
    </nav>
  )
}
