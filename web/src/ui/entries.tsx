// A list of short entries, such as languages or certificates: one row each, which opens to its
// fields. Owns which rows are open; the fields are the caller's.

import { Accordion, AccordionHeader, AccordionItem, AccordionPanel, AccordionTrigger } from "@ui-sdk/react/accordion"
import { ChevronRightIcon, PlusIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Button } from "@/ui/button"
import { Removed, useEntryList } from "@/ui/entry-list"

export function Entries<T>({ items, onChange, blank, add, title, detail, children }: {
  items: T[]
  onChange: (items: T[]) => void
  blank: () => T
  /** The add button's words, such as "Add a language". */
  add: string
  title: (item: T) => string
  detail: (item: T) => string
  children: (item: T, set: (changes: Partial<T>) => void) => ReactNode
}) {
  const list = useEntryList(items, onChange, blank)
  const [open, setOpen] = useState<string[]>([])
  return (
    <div ref={list.box} className="flex flex-col gap-2">
      {items.length > 0 ? (
        <Accordion multiple value={open} onValueChange={(v) => setOpen(v as string[])} className="divide-y border-y">
          {items.map((item, i) => {
            const key = list.keys[i] ?? String(i)
            return (
              <AccordionItem key={key} value={key} data-entry={key}>
                <AccordionHeader>
                  <AccordionTrigger className="flex min-h-12 w-full cursor-pointer items-center gap-2 py-2 text-left outline-none hover:bg-card focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset [&[data-open]>svg]:rotate-90">
                    <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform" />
                    <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 pr-1">
                      <span className="min-w-0 font-semibold break-words">{title(item) || "New entry"}</span>
                      <span className="min-w-0 break-words text-muted-foreground">{detail(item)}</span>
                    </span>
                  </AccordionTrigger>
                </AccordionHeader>
                <AccordionPanel>
                  <div data-fields className="grid gap-3 pt-1 pb-5 sm:grid-cols-2 sm:pl-6">
                    {children(item, (changes) => list.change(i, changes))}
                    <div className="sm:col-span-2">
                      <Button look="quiet" className="-ml-3 underline" onClick={() => list.remove(i)}>Remove {title(item) || "this entry"}</Button>
                    </div>
                  </div>
                </AccordionPanel>
              </AccordionItem>
            )
          })}
        </Accordion>
      ) : null}
      <Removed list={list} title={title} />
      <Button look="quiet" className="-ml-3 self-start" onClick={() => setOpen([...open, list.add()])}>
        <PlusIcon aria-hidden /> {add}
      </Button>
    </div>
  )
}
