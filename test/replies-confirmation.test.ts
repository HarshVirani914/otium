// Which mail proves one application: a confirmation the reader already attached to another
// application of the same employer proves this one only when it names this role.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Mail, MailSource } from "../src/accounts/mail.ts";
import { confirmationMail } from "../src/replies/confirmation.ts";

const mail = (text: string): Mail => ({ id: "m1", from: "noreply@recruiting.acme.example", receivedAt: "2026-12-08T22:48:48.000Z", subject: "Bewerbung", text });
const source = (m: Mail): MailSource => ({ find: async (q) => (q.skip?.(m.id) ? [] : [m]) });
const app = (role: string) => ({ company: "Acme AG", role, applyUrl: "https://acme.taleo.example/x", senders: [] });
const window = (elsewhere: boolean) => ({ addresses: ["me@x.test"], since: new Date("2026-12-08T22:00:00Z"), until: new Date("2026-12-09T01:00:00Z"), skip: () => false, elsewhere: () => elsewhere });

test("a confirmation read for another application proves this one only if it names the role", async () => {
  const text = "Vielen Dank für die Bewerbung bei Acme AG als Praktikant Agentische Automatisierung (AC0004B7D).";
  assert.ok(await confirmationMail(source(mail(text)), app("Praktikant*in Agentische Automatisierung in CAD und CAE"), window(true)), "names the role words it has");
  assert.equal(await confirmationMail(source(mail("Vielen Dank für die Bewerbung bei Acme AG.")), app("Praktikant Business Analytics"), window(true)), null);
  assert.ok(await confirmationMail(source(mail("Vielen Dank für die Bewerbung bei Acme AG.")), app("Praktikant Business Analytics"), window(false)), "not attached elsewhere: no role needed");
});
