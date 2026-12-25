// What every list the user edits entry by entry does alike: adding one with the caret in its first
// field, and removing one with a way back. Owns the entries' keys, since an entry has no id of its
// own and its text changes as it is typed; how a list looks is entries.tsx's and articles.tsx's.

import { useEffect, useRef, useState, type RefObject } from "react"

import { Button } from "@/ui/button"

let last = 0
const newKey = () => String(++last)

export interface EntryList<T> {
  box: RefObject<HTMLDivElement | null>
  keys: string[]
  /** The keys of the entries added here. */
  added: string[]
  change: (at: number, changes: Partial<T>) => void
  add: () => string
  remove: (at: number) => void
  removed: { item: T; at: number } | null
  putBack: () => void
}

export function useEntryList<T>(items: T[], onChange: (items: T[]) => void, blank: () => T): EntryList<T> {
  const box = useRef<HTMLDivElement>(null)
  const [keys, setKeys] = useState(() => items.map(newKey))
  const [added, setAdded] = useState<string[]>([])
  const [focus, setFocus] = useState<string | null>(null)
  const [removed, setRemoved] = useState<{ item: T; at: number } | null>(null)

  // Another number of entries than keys: the list was replaced from outside, by an undo or a load.
  if (keys.length !== items.length) {
    setKeys(items.map(newKey))
    setRemoved(null)
  }

  useEffect(() => {
    if (focus === null) return
    box.current?.querySelector<HTMLElement>(`[data-entry="${focus}"] [data-fields] input`)?.focus()
    setFocus(null)
  }, [focus])

  return {
    box,
    keys,
    added,
    removed,
    change: (at, changes) => onChange(items.map((x, i) => (i === at ? { ...x, ...changes } : x))),
    add: () => {
      const key = newKey()
      onChange([...items, blank()])
      setKeys([...keys, key])
      setAdded([...added, key])
      setRemoved(null)
      setFocus(key)
      return key
    },
    remove: (at) => {
      setRemoved({ item: items[at] as T, at })
      onChange(items.filter((_, i) => i !== at))
      setKeys(keys.filter((_, i) => i !== at))
    },
    putBack: () => {
      if (!removed) return
      onChange(items.toSpliced(removed.at, 0, removed.item))
      setKeys(keys.toSpliced(removed.at, 0, newKey()))
      setRemoved(null)
    },
  }
}

export function Removed<T>({ list, title }: { list: EntryList<T>; title: (item: T) => string }) {
  if (!list.removed) return null
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-2 py-1">
      <span className="min-w-0 break-words">Removed {title(list.removed.item) || "the entry"}.</span>
      <Button autoFocus look="quiet" className="underline" onClick={list.putBack}>Put it back</Button>
    </div>
  )
}
