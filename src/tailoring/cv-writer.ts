// The shape of a written CV and the facts each sentence rests on, as an application keeps it.
// Holds types only; the CV itself is written from a base CV (from-base.ts).

/** A sentence of the CV and the facts it rests on, each as `story/fact`. */
export interface Line {
  text: string;
  facts: string[];
}

export interface WrittenCv {
  summary: Line;
  sections: { story: string; bullets: Line[] }[];
}

/** A part of the CV that takes bullets: the story they come from, what its heading says, and how many fit. */
export interface Section {
  story: string;
  heading: string;
  bullets: number;
}
