// The steps of the guided setup and which part of Otium needs each. Owns the names and their order;
// what a step still lacks is said by the modules, and where the user stands is setup.ts's.

import type { Part } from "../settings/parts.ts";

/** In the order they are gone through: the writer comes before the CV, since it reads the user's own. */
export const SETUP_STEPS = ["look", "writer", "cv", "base", "answers", "mail", "browser"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export const STEPS_OF: Record<Part, readonly SetupStep[]> = {
  search: ["look"],
  tailor: ["writer", "cv", "base"],
  apply: ["answers", "mail", "browser"],
};

/** Something a module lacks, what the user does about it, and the setup step it is done in; null when no step covers it. */
export interface Lack {
  what: string;
  fix: string;
  step: SetupStep | null;
}
