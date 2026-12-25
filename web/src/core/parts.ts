// Which of the things Otium does are switched on, for whatever draws a button of one of them.

import { createContext, useContext } from "react"

import type { Parts } from "@/core/autopilot-words"

/** All on until the service has said otherwise, so that nothing flashes away on loading. */
export const ALL_ON: Parts = { search: true, tailor: true, apply: true }
export const PartsContext = createContext<Parts>(ALL_ON)
export const useParts = (): Parts => useContext(PartsContext)
