// What is read once from a posting for the job list's filters. A fact the posting does not state is
// null, never a guess. Pure.

import assert from "node:assert/strict";
import { test } from "node:test";

import { factsOf, salaryIn } from "../src/search/facts.ts";

const facts = (over: Partial<{ title: string; location: string; description: string }>) => factsOf({ title: "AI Engineer", location: "Berlin", description: "", ...over });

test("a posting that says nothing leaves every fact open but its kind", () => {
  assert.deepEqual(facts({}), { kind: "full-time", level: null, workMode: null, language: null, german: null, salary: null });
});

test("kind, level and work mode are read where they are stated", () => {
  assert.equal(facts({ title: "Werkstudent KI (m/w/d)" }).kind, "working-student");
  assert.equal(facts({ title: "Senior AI Engineer" }).level, "senior");
  assert.equal(facts({ location: "Berlin (Hybrid)" }).workMode, "hybrid");
  assert.equal(facts({ title: "AI Engineer, Remote" }).workMode, "remote");
  assert.equal(facts({ location: "Hof, vor Ort" }).workMode, "onsite");
});

test("the language is told from the text, not from the title", () => {
  const german = "Wir suchen dich für unser Team. Du entwickelst mit uns die Plattform und bist für die Daten verantwortlich.";
  const english = "We are looking for an engineer to join our team. You will build the platform and own the data with us.";
  assert.equal(facts({ description: german }).language, "de");
  assert.equal(facts({ title: "KI-Entwickler", description: english }).language, "en");
  assert.equal(facts({ title: "KI-Entwickler" }).language, null);
});

test("the German level counts only when it is required and clearly named", () => {
  assert.equal(facts({ description: "German C1 required" }).german, "C1");
  assert.equal(facts({ description: "Deutsch B2 von Vorteil" }).german, null);
});

test("a stated salary is read with its period, in both ways of writing numbers", () => {
  const cases: [string, ReturnType<typeof salaryIn>][] = [
    ["Gehalt: 60.000 € bis 75.000 € brutto im Jahr", { from: 60000, to: 75000, period: "year", currency: "EUR" }],
    ["Salary range: €60,000 - €80,000 per year", { from: 60000, to: 80000, period: "year", currency: "EUR" }],
    ["compensation of 55k–70k EUR annually", { from: 55000, to: 70000, period: "year", currency: "EUR" }],
    ["Vergütung ab 52.000 EUR jährlich", { from: 52000, to: null, period: "year", currency: "EUR" }],
    ["16,50 € pro Stunde", { from: 16.5, to: null, period: "hour", currency: "EUR" }],
    ["Stundenlohn: 15 - 18 €/h", { from: 15, to: 18, period: "hour", currency: "EUR" }],
    ["eine Vergütung von 2.100 € brutto pro Monat", { from: 2100, to: null, period: "month", currency: "EUR" }],
    ["Annual salary $120,000 to $150,000", { from: 120000, to: 150000, period: "year", currency: "USD" }],
  ];
  for (const [text, expected] of cases) assert.deepEqual(salaryIn(text), expected, text);
});

test("money that is no salary is not read as one", () => {
  for (const text of ["We raised €60 million in 2025", "über 80.000 € Budget für dein Projekt", "500 € Weiterbildungsbudget pro Jahr", "Umsatz von 100.000 € pro Jahr", "seit 1998 mit 60.000 Kunden", "49 € Deutschlandticket pro Monat", "Prämie von 1.000 € pro Jahr", "Pay range: $101,000 - $125,000 CAD base salary per year", "Salary: C$90,000 per year"]) assert.equal(salaryIn(text), null, text);
});

test("a text made to be slow to read is read quickly", () => {
  const gap = " ".repeat(20_000);
  const began = performance.now();
  for (const text of [`Salary 60000${gap}-${gap}70000`, `Gehalt €${gap}60000${gap}k${gap}€`, `salary € ${"1.000".repeat(8_000)}`, `salary € ${"9 ".repeat(20_000)}`]) salaryIn(text);
  assert.ok(performance.now() - began < 200, `took ${Math.round(performance.now() - began)} ms`);
});
