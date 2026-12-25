// The kit's page: the body under the header, which has the page's title, with the page's actions and
// the links between its views, above it or beside it. Owns the page's width and rhythm; holds no state.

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

type Links = { label: string; items: { href: string; id: string; label: string; count?: number }[]; current: string }

const Count = ({ n }: { n: number }) => <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-notice px-1.5 text-xs text-notice-foreground tabular-nums">{n}</span>

/** Links between a page's views; the address keeps the one open. */
export function SubNav({ label, items, current }: Links) {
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
          {item.count ? <Count n={item.count} /> : null}
        </a>
      ))}
    </nav>
  )
}

/** The same links for a page of many parts: beside it where there is room, wrapped above it where not. */
export function SideNav({ label, items, current }: Links) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1 lg:sticky lg:top-6 lg:flex-col lg:flex-nowrap">
      {items.map((item) => (
        <a
          key={item.id}
          href={item.href}
          aria-current={item.id === current ? "page" : undefined}
          className="flex min-h-11 items-center justify-between gap-3 rounded-[0.875rem] px-4 font-semibold outline-none transition-colors hover:bg-card focus-visible:ring-3 focus-visible:ring-ring aria-[current=page]:bg-secondary lg:min-h-12"
        >
          {item.label}
          {item.count ? <Count n={item.count} /> : null}
        </a>
      ))}
    </nav>
  )
}

/** One heading of a page and what stands under it. */
export function Part({ title, about, children }: { title: string; about?: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div>
        <h2 className="text-[1.875rem] leading-tight font-bold tracking-[-0.01em]">{title}</h2>
        {about ? <p className="mt-1.5 max-w-[62ch]">{about}</p> : null}
      </div>
      {children}
    </section>
  )
}
