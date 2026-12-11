// The core's names (stages, states, causes) as the dashboard writes them.

/** Names that are not written as their words are. */
const NAMES: Record<string, string> = { linkedin: "LinkedIn", xing: "XING", stepstone: "StepStone", checked_open: "Checked it is still open", tailored: "Documents written", gated: "Checked", staged: "Ready to send" }

export const stageWords = (stage: string): string => {
  const name = NAMES[stage]
  if (name) return name
  const words = stage.replaceAll("_", " ")
  return words.charAt(0).toUpperCase() + words.slice(1)
}
