// A list the user edits entry by entry, such as jobs or projects: one row each, which opens to
// its fields. Owns adding, removing and which rows are open; the fields are the caller's.

import { Accordion, AccordionHeader, AccordionItem, AccordionPanel, AccordionTrigger } from "@ui-sdk/react/accordion"
import { ChevronRightIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Button } from "@/ui/button"

export function Entries<T>({
  items,
  onChange,
  blank,
  add,
  title,
  detail,
  children,
}: {
  items: T[]
  onChange: (items: T[]) => void
  blank: () => T
  /** The add button's words, such as "Add a job". */
  add: string
  title: (item: T) => string
  detail: (item: T) => string
  children: (item: T, set: (changes: Partial<T>) => void) => ReactNode
}) {
  const [open, setOpen] = useState<string[]>([])
  return (
    <div className="flex flex-col gap-2">
      {items.length > 0 ? (
        <Accordion multiple value={open} onValueChange={(v) => setOpen(v as string[])} className="divide-y overflow-hidden rounded-[10px] border">
          {items.map((item, i) => (
            // By position: an entry has no id of its own, and its text changes as it is typed.
            <AccordionItem key={i} value={String(i)}>
              <AccordionHeader>
                <AccordionTrigger className="flex min-h-10 w-full items-center gap-2 px-3 py-2 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&[data-open]>svg]:rotate-90">
                  <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{title(item) || "Untitled"}</span>
                  <span className="hidden max-w-[45%] shrink-0 truncate text-[0.875rem] text-muted-foreground sm:block">{detail(item)}</span>
                </AccordionTrigger>
              </AccordionHeader>
              <AccordionPanel>
                <div className="grid gap-3 border-t bg-card/40 p-3 sm:grid-cols-2">
                  {children(item, (changes) => onChange(items.map((x, at) => (at === i ? { ...x, ...changes } : x))))}
                  <div className="flex justify-end sm:col-span-2">
                    <Button
                      look="quiet"
                      onClick={() => {
                        onChange(items.filter((_, at) => at !== i))
                        setOpen([])
                      }}
                    >
                      <Trash2Icon aria-hidden="true" /> Remove
                    </Button>
                  </div>
                </div>
              </AccordionPanel>
            </AccordionItem>
          ))}
        </Accordion>
      ) : null}
      <Button
        look="quiet"
        className="self-start"
        onClick={() => {
          onChange([...items, blank()])
          setOpen([...open, String(items.length)])
        }}
      >
        <PlusIcon aria-hidden="true" /> {add}
      </Button>
    </div>
  )
}
