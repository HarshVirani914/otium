// The core's names (stages, states, causes) as the dashboard writes them.

import type { Tone } from "@/ui/rows"

/** Names that are not written as their words are. */
const NAMES: Record<string, string> = { linkedin: "LinkedIn", xing: "XING", stepstone: "StepStone", checked_open: "Checked it is still open", tailored: "Documents written", gated: "Checked", staged: "Ready to send" }

export const stageWords = (stage: string): string => {
  const name = NAMES[stage]
  if (name) return name
  const words = stage.replaceAll("_", " ")
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Where a job stands, in the user's words, in the order the list shows them. */
export const STANDS: [stage: string, words: string, tone: Tone][] = [
  ["needs_you", "Needs you", "waiting"],
  ["unconfirmed", "Sent, waiting for confirmation", "quiet"],
  ["applying", "Applying", "quiet"],
  ["staged", "Ready to send", "quiet"],
  ["gated", "Ready to apply", "quiet"],
  ["tailored", "Checking the documents", "quiet"],
  ["checked_open", "Writing the documents", "quiet"],
  ["selected", "Up next", "quiet"],
  ["retrying", "Will try again", "quiet"],
  ["applied", "Applied", "sent"],
  ["skipped", "Skipped", "quiet"],
  ["closed", "Posting closed", "quiet"],
]

/** Where one job stands, in words and a dot's colour. */
export const standOf = (state: string): [words: string, tone: Tone] => {
  const known = STANDS.find(([stage]) => stage === state)
  return known ? [known[1], known[2]] : [stageWords(state), "quiet"]
}
