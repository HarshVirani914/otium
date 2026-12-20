// What the models were asked and what it cost: one `model_call` event per call, and the sums per
// run and per job that the `model_usage` command reads back. It owns that record; it does not
// decide which model is used (model-call.ts) or what the numbers mean for the weekly limit.

import { DatabaseSync, type StatementSync } from "node:sqlite";
import { join } from "node:path";
import { z } from "zod";

import type { CallRecord } from "./model-call.ts";
import { appendEvent } from "./events.ts";

const callShape = z.strictObject({
  role: z.string(),
  provider: z.string(),
  model: z.string(),
  run: z.string().nullable(),
  job: z.string().nullable(),
  ms: z.number(),
  ok: z.boolean(),
  reason: z.string().nullable(),
  attempts: z.number(),
  tokens: z.strictObject({ input: z.number().nullable(), output: z.number().nullable() }),
});

/** Sums of the calls of one run or one job, per role. A token count is null when no backend of that group said one. */
export const usageShape = z.strictObject({
  id: z.string(),
  calls: z.number(),
  failed: z.number(),
  seconds: z.number(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
  byRole: z.record(z.string(), z.strictObject({ calls: z.number(), failed: z.number(), seconds: z.number(), models: z.array(z.string()) })),
});
export type Usage = z.infer<typeof usageShape>;

/**
 * A function that records a call as an event in the data directory's otium.db. It opens the
 * file for each call, which is nothing against a call that takes seconds, and keeps no
 * connection that could outlive the service.
 */
export function usageSink(dataDir: string, now: () => Date = () => new Date()): (call: CallRecord) => void {
  return (call) => {
    const db = new DatabaseSync(join(dataDir, "otium.db"));
    try {
      db.exec("PRAGMA busy_timeout = 10000;");
      const where = call.job ? { kind: "job" as const, id: call.job } : call.run ? { kind: "run" as const, id: call.run } : { kind: "system" as const, id: call.role };
      appendEvent(db, {
        subject: where,
        kind: "model_call",
        who: "pipeline",
        reason: `${call.role} on ${call.provider}${call.model ? ` ${call.model}` : ""}: ${call.ok ? "answered" : `failed (${call.reason})`} in ${(call.ms / 1000).toFixed(1)} s${call.attempts > 1 ? `, after ${call.attempts} tries` : ""}`,
        change: { from: null, to: JSON.stringify(call) },
        at: now().toISOString(),
      });
    } finally {
      db.close();
    }
  };
}

type Row = { change: string };

function sums(rows: Row[], by: (call: z.infer<typeof callShape>) => string | null): Usage[] {
  const groups = new Map<string, Usage>();
  for (const row of rows) {
    const call = callShape.parse(JSON.parse((JSON.parse(row.change) as { to: string }).to));
    const id = by(call);
    if (id === null) continue;
    const g = groups.get(id) ?? { id, calls: 0, failed: 0, seconds: 0, inputTokens: null, outputTokens: null, byRole: {} };
    g.calls++;
    if (!call.ok) g.failed++;
    g.seconds = Math.round((g.seconds + call.ms / 1000) * 10) / 10;
    if (call.tokens.input !== null) g.inputTokens = (g.inputTokens ?? 0) + call.tokens.input;
    if (call.tokens.output !== null) g.outputTokens = (g.outputTokens ?? 0) + call.tokens.output;
    const r = g.byRole[call.role] ?? { calls: 0, failed: 0, seconds: 0, models: [] };
    r.calls++;
    if (!call.ok) r.failed++;
    r.seconds = Math.round((r.seconds + call.ms / 1000) * 10) / 10;
    const named = `${call.provider} ${call.model}`.trim();
    if (!r.models.includes(named)) r.models.push(named);
    g.byRole[call.role] = r;
    groups.set(id, g);
  }
  return [...groups.values()];
}

/** The model calls summed per run and per job, optionally only those of one run. */
export function modelUsage(db: { prepare(sql: string): StatementSync }, run?: string): { runs: Usage[]; jobs: Usage[] } {
  const rows = db.prepare("SELECT change FROM core_events WHERE kind = 'model_call' ORDER BY id").all() as Row[];
  const all = rows.filter((r) => run === undefined || (JSON.parse((JSON.parse(r.change) as { to: string }).to) as { run: string | null }).run === run);
  return { runs: sums(all, (c) => c.run), jobs: sums(all, (c) => c.job) };
}
