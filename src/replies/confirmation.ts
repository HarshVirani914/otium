// The mail that came for one application since its Submit click, for the agent to judge: the
// proof where a portal shows no confirmation page its runbook recognises. Only reads the
// mailbox; it decides nothing and records nothing.

import type { Mail, MailSource } from "../accounts/mail.ts";

export interface Window {
  /** The first must be readable; the others may not be allowed yet. */
  addresses: string[];
  since: Date;
  until: Date;
  /** Mails that already prove an application, which are never opened again. */
  skip: (id: string) => boolean;
}

/** Every mail to the application addresses since the Submit click, oldest first; throws when the first mailbox cannot be read. */
export async function mailsSinceSubmit(source: MailSource, window: Window): Promise<Mail[]> {
  const found = new Map<string, Mail>();
  for (const [i, to] of window.addresses.entries()) {
    try {
      for (const mail of await source.find({ to, since: window.since, until: window.until, from: () => true, skip: window.skip })) found.set(mail.id, mail);
    } catch (error) {
      if (i === 0) throw error;
    }
  }
  return [...found.values()].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
}
