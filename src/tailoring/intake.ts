// What tailoring by hand would ask the user first, answered without them:
// the CV language follows the posting, a cover letter goes with every application
// whose form accepts one, the start date comes from the profile's rule, the send date
// is the day it is written, and the contact person comes from the posting or the letter
// opens with a generic greeting.

import { earliestStart, type Logistics } from "../profile/logistics.ts";

export interface Contact {
  name: string;
  last_name: string | null;
  gender: "f" | "m" | null;
}

export interface Intake {
  cvLang: "en" | "de";
  coverLetter: boolean;
  /** ISO date printed on the letter. */
  sendDate: string;
  /** ISO date the user can start, by the profile's earliest-start rule from the send date. */
  startDate: string;
  /** The contact person named in the posting; null means the letter greets generically. */
  contact: Contact | null;
}

const ZONE = "Europe/Berlin";

/** The calendar day in Germany at a moment, as YYYY-MM-DD. */
const dayOf = (at: string): string => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));

export function intakeFor(opts: {
  /** When the letter is written. */
  at: string;
  logistics: Logistics;
  postingLanguage: "en" | "de";
  coverLetter: boolean;
  contact: Contact | null;
}): Intake {
  const sendDate = dayOf(opts.at);
  return {
    cvLang: opts.postingLanguage,
    coverLetter: opts.coverLetter,
    sendDate,
    startDate: isoDate(earliestStart(opts.logistics, new Date(`${sendDate}T00:00:00Z`))),
    contact: opts.contact,
  };
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
