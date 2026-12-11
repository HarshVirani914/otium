// The kit's page: one title, one line under it and the page's actions, with the tabs of a page
// that has more than one view. Owns the page's width and rhythm; holds no state.

import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export function Page({ title, about, actions, children, wide }: { title: string; about?: ReactNode; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cn("mx-auto flex w-full min-w-0 flex-col gap-6", wide ? "max-w-5xl" : "max-w-3xl")}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-medium">{title}</h1>
          {about ? <p className="mt-1 text-sm text-muted-foreground">{about}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      {children}
    </div>
  )
}

/** Links between a page's views; the address keeps the one open. */
export function SubNav({ label, items, current }: { label: string; items: { href: string; id: string; label: string }[]; current: string }) {
  return (
    <nav aria-label={label} className="flex gap-4 overflow-x-auto border-b">
      {items.map((item) => (
        <a
          key={item.id}
          href={item.href}
          aria-current={item.id === current ? "page" : undefined}
          className="-mb-px shrink-0 border-b-2 border-transparent pb-2 text-[13px] whitespace-nowrap text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground aria-[current=page]:border-foreground aria-[current=page]:text-foreground"
        >
          {item.label}
        </a>
      ))}
    </nav>
  )
}
