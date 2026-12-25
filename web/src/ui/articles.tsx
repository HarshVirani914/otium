// A list of what the user writes at length, such as jobs and projects: every entry open to read and
// change, with its short fields folded under it. The fields are the caller's.

import { PlusIcon } from "lucide-react"
import type { ReactNode } from "react"

import { Button } from "@/ui/button"
import { Removed, useEntryList } from "@/ui/entry-list"
import { Fold } from "@/ui/fold"

type Fields<T> = (item: T, set: (changes: Partial<T>) => void) => ReactNode

export function Articles<T>({ items, onChange, blank, add, title, detail, about, fields, children }: {
  items: T[]
  onChange: (items: T[]) => void
  blank: () => T
  /** The add button's words, such as "Add a job". */
  add: string
  title: (item: T) => string
  detail: (item: T) => string
  /** What the folded fields are, such as "Title, dates and place". */
  about: string
  fields: Fields<T>
  /** What stays open: the entry's own text. */
  children: Fields<T>
}) {
  const list = useEntryList(items, onChange, blank)
  return (
    <div ref={list.box} className="flex flex-col">
      {items.map((item, i) => {
        const key = list.keys[i] ?? String(i)
        const added = list.added.includes(key)
        const set = (changes: Partial<T>) => list.change(i, changes)
        const text = <div key="text" className="flex flex-col gap-3">{children(item, set)}</div>
        const short = (
          <Fold key="short" title={about} open={added}>
            <div data-fields className="grid gap-3 sm:grid-cols-2">
              {fields(item, set)}
              <div className="sm:col-span-2">
                <Button look="quiet" className="-ml-3 underline" onClick={() => list.remove(i)}>Remove {title(item) || "this entry"}</Button>
              </div>
            </div>
          </Fold>
        )
        return (
          <article key={key} data-entry={key} className="flex flex-col gap-3 border-t-2 border-foreground pt-5 pb-7">
            <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
              <h3 className="min-w-0 text-[1.375rem] leading-tight font-bold break-words">{title(item) || "New entry"}</h3>
              <span className="text-muted-foreground">{detail(item)}</span>
            </div>
            {/* A new entry is named first; one that is there is mostly opened for its text. */}
            {added ? [short, text] : [text, short]}
          </article>
        )
      })}
      <Removed list={list} title={title} />
      <Button className="min-h-12 self-start px-6" onClick={list.add}>
        <PlusIcon aria-hidden /> {add}
      </Button>
    </div>
  )
}
