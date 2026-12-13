// The mail about one application since its Submit click, for the agent to judge: the proof
// where a portal shows no confirmation page its runbook recognises. Owns what counts as about
// it, so that unrelated mail never reaches the agent; records nothing.

import type { Mail, MailSource } from "../accounts/mail.ts";
import { domainNamesCompany, leadingWord, nameCore, senderIsTenant } from "./match.ts";

export interface About {
  company: string;
  /** The application's apply URL; its host's first label is the company's tenant on the system. */
  applyUrl: string;
  /** The agent's own words, looked for in the sender and subject only, so no common word opens the mailbox's text. */
  search?: string | undefined;
}

function related(mail: Mail, about: About): boolean {
  const text = nameCore(`${mail.subject} ${mail.text}`);
  const names = [nameCore(about.company), leadingWord(about.company)].filter((n): n is string => n !== null && n.length >= 3);
  return (
    names.some((n) => text.includes(n)) ||
    domainNamesCompany(mail.from, about.company) ||
    senderIsTenant(mail.from, about.applyUrl) ||
    (about.search !== undefined && `${mail.from} ${mail.subject}`.toLowerCase().includes(about.search.toLowerCase()))
  );
}

export interface Window {
  /** The first must be readable; the others may not be allowed yet. */
  addresses: string[];
  since: Date;
  until: Date;
  /** Mails that already prove an application, which are never opened again. */
  skip: (id: string) => boolean;
}

/** The related mail to the application addresses since the Submit click, oldest first; throws when the first mailbox cannot be read. */
export async function relatedMails(source: MailSource, about: About, window: Window): Promise<Mail[]> {
  const found = new Map<string, Mail>();
  for (const [i, to] of window.addresses.entries()) {
    try {
      for (const mail of await source.find({ to, since: window.since, until: window.until, from: () => true, skip: window.skip })) if (related(mail, about)) found.set(mail.id, mail);
    } catch (error) {
      if (i === 0) throw error;
    }
  }
  return [...found.values()].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
}
