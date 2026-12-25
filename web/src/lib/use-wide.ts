// Whether the window has room for a list and what is open in it side by side.

import { useSyncExternalStore } from "react"

const ROOM = "(min-width: 64rem)"
const watch = (changed: () => void) => {
  const query = window.matchMedia(ROOM)
  query.addEventListener("change", changed)
  return () => query.removeEventListener("change", changed)
}

export const useWide = (): boolean => useSyncExternalStore(watch, () => window.matchMedia(ROOM).matches)
