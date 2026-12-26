// What the Mac app gives the pages it shows (app/src/preload.cjs). In a browser there is none of it,
// and the dashboard is the same without.

import { useEffect, useState } from "react"

export interface MacAppState {
  phase: "starting" | "updating" | "running" | "stopping" | "stopped" | "failed"
  openAtLogin: boolean
  menuBar: boolean
  /** Missing in an app that was built before it could update Otium. */
  update?: {
    kind: "newer" | "current" | "unknown"
    /** The newer version when there is one, else the one here. Missing in an app built before updates had one. */
    version?: string | null
    /** What the newer version changes, newest first. */
    changes: string[]
    /** Why an update would not go through. */
    blocked: string | null
    checkedAt: number | null
    problem: string | null
  }
}

interface MacApp {
  state: () => Promise<MacAppState>
  onState: (told: (state: MacAppState) => void) => () => void
  set: (change: Partial<Pick<MacAppState, "openAtLogin" | "menuBar">>) => Promise<MacAppState>
  /** Looks for a newer version; false when that could not be found out. */
  look: () => Promise<boolean>
  update: () => Promise<void>
  open: (hash?: string) => Promise<void>
  showPdf: (name: string, content: string) => Promise<void>
  fit: (height: number) => Promise<void>
}

export const macApp = (window as { otiumApp?: MacApp }).otiumApp ?? null

/** The app's state as it changes; null in a browser and until it is known. */
export function useMacApp(): MacAppState | null {
  const [state, setState] = useState<MacAppState | null>(null)
  useEffect(() => {
    if (!macApp) return
    void macApp.state().then(setState)
    return macApp.onState(setState)
  }, [])
  return state
}
