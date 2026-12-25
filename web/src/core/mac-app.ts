// What the Mac app gives the pages it shows (app/src/preload.cjs). In a browser there is none of it,
// and the dashboard is the same without.

import { useEffect, useState } from "react"

export interface MacAppState {
  phase: "starting" | "running" | "stopping" | "stopped" | "failed"
  openAtLogin: boolean
  menuBar: boolean
}

interface MacApp {
  state: () => Promise<MacAppState>
  onState: (told: (state: MacAppState) => void) => () => void
  set: (change: Partial<Pick<MacAppState, "openAtLogin" | "menuBar">>) => Promise<MacAppState>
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
