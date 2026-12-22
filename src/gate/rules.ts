// The overnight submit rules: a tailored application may be applied to unattended only when
// its fit verdict is apply with no must-have missing, its ATS check passed, and what the writer
// model wrote passed its checks and the judge. Pure rules over what tailoring recorded; the callers decide what happens to a job that fails them.

import type { LetterCheck } from "../tailoring/checks.ts";
import type { FitRecord } from "../tailoring/fit.ts";

/** What the rules read of a tailored application. */
export interface Gated {
  fit: FitRecord | null;
  /** The CV command runs, oldest first. */
  commands: { command: string; exitCode: number }[];
  /** What the checks found in the CV and cover letter the writer model wrote. */
  written?: { by: string; checks?: LetterCheck[] } | null;
}

/** The overnight rule for one tailored application: the reasons it fails, none when it passes. */
export function ruleReasons(draft: Gated): string[] {
  const reasons: string[] = [];
  const fit = draft.fit;
  if (!fit) {
    reasons.push("no fit verdict recorded");
  } else {
    if (fit.verdict !== "apply") {
      reasons.push(`fit verdict ${fit.verdict}: ${fit.reason}${fit.fixFirst ? ` (fix first: ${fit.fixFirst})` : ""}`);
    }
    if (fit.missing.length > 0) reasons.push(`missing must-haves: ${fit.missing.join("; ")}`);
  }

  return [...reasons, ...checkReasons(draft)];
}

/** The reasons what was built may not go out unattended, whatever the fit. */
export function checkReasons(draft: Gated): string[] {
  const reasons: string[] = [];
  // Tailoring already demands the check passed; the gate does not trust that alone.
  const ats = new Map(draft.commands.map((c) => [c.command, c])).get("ats-check");
  if (!ats || ats.exitCode !== 0) reasons.push("ATS check did not pass");
  // No result is no pass: documents recorded without their checks are read by the user.
  if (!draft.written?.checks) reasons.push("CV and cover letter not checked against the facts");
  for (const failure of draft.written?.checks?.flatMap((c) => c.failures) ?? []) reasons.push(`cover letter: ${failure}`);
  return reasons;
}
