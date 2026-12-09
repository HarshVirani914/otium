// The employer's confirmation mail for one application: the proof where a portal shows no
// confirmation page its runbook recognises. Only decides which mail it is; records nothing.

import type { Mail, MailSource } from "../accounts/mail.ts";
import { fromSender } from "../applying/runbook.ts";
import { classifyReply } from "./classify.ts";
import { domainNamesCompany, leadingWord, nameCore, senderIsTenant } from "./match.ts";

export interface Expected {
  company: string;
  /** The application's role title: a mail the reader already attached to another application proves this one only if it names the role. */
  role: string;
  /** The application's apply URL; its host's first label is the company's tenant on the system. */
  applyUrl: string;
  /** The application system's confirmation senders. */
  senders: string[];
}

export interface Window {
  /** The first must be readable; the others may not be allowed yet. */
  addresses: string[];
  since: Date;
  until: Date;
  /** Mails that already prove an application, which are never opened again. */
  skip: (id: string) => boolean;
  /** Mails the reader attached to another application of the same employer; they count only when they name this role. */
  elsewhere?: (id: string) => boolean;
}

/**
 * Mail since the Submit click from the application system's sender or a domain carrying the
 * company's name, that reads as a confirmation and, from a system sender, names the company.
 * Null when none came; throws when the first mailbox cannot be read.
 */
export async function confirmationMail(source: MailSource, app: Expected, window: Window): Promise<Mail | null> {
  const core = nameCore(app.company);
  const fits = (address: string): boolean => fromSender(app.senders, address) || domainNamesCompany(address, app.company);
  for (const [i, to] of window.addresses.entries()) {
    let mails: Mail[];
    try {
      mails = await source.find({ to, since: window.since, until: window.until, from: fits, skip: window.skip });
    } catch (error) {
      if (i === 0) throw error;
      continue;
    }
    for (const mail of mails) {
      const text = nameCore(`${mail.subject} ${mail.text}`);
      const lead = leadingWord(app.company);
      const named =
        domainNamesCompany(mail.from, app.company) ||
        (core.length >= 3 && text.includes(core)) ||
        (lead !== null && text.includes(lead)) ||
        senderIsTenant(mail.from, app.applyUrl);
      const mine = !window.elsewhere?.(mail.id) || namesRole(text, app.role);
      if (named && mine && classifyReply(mail.subject, mail.text).class === "confirmation") return mail;
    }
  }
  return null;
}

/** Whether a mail's text (as nameCore leaves it) names a role: its whole title, or at least two of the title's longer words. */
function namesRole(text: string, role: string): boolean {
  const whole = nameCore(role);
  if (whole.length >= 4 && text.includes(whole)) return true;
  const words = [...new Set(role.split(/[^\p{L}\d]+/u).map(nameCore).filter((w) => w.length >= 6))];
  return words.length >= 2 && words.filter((w) => text.includes(w)).length >= Math.min(2, words.length);
}
