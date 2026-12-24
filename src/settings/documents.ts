// The two settings documents Search reads: how it searches and scores, and the companies added by
// hand. Owns their shape and the checks across a whole document, so that the settings can refuse a
// value without knowing the module that uses it; what the values mean is Search's.

import { z } from "zod";

import { BOARD_SYSTEMS, type BoardRef, canonicalBoard } from "../jobs/boards.ts";
import { SOURCES } from "../jobs/posting.ts";
import { GERMAN_LEVELS } from "../jobs/terms.ts";
import { SITES } from "../pacing/config.ts";

export class SettingsDocumentError extends Error {}

const unit = z.number().min(0).max(1);
const terms = z.array(z.string().min(1));

const percent = z.number().int().min(0).max(100);

const searchSchema = z.object({
  german: z.object({ max_level: z.enum(GERMAN_LEVELS) }),
  sources: z.array(z.object({ system: z.enum(SOURCES), board: z.string().min(1), company: z.string().min(1).optional() })),
  bundesagentur: z
    .object({
      on: z.boolean().default(true),
      radius_km: z.number().int().min(0).max(200).optional(),
      max_pages: z.number().int().min(1).default(2),
    })
    .prefault({}),
  reading: z
    .object({
      on: z.boolean().default(true),
      agency_hours: z.number().int().min(1).default(2),
      board_hours: z.number().int().min(1).default(24),
      portal_hours: z.number().int().min(1).default(12),
      most_found: z.number().int().min(0).default(200),
    })
    .prefault({}),
  list: z.object({ keep_days: z.number().int().min(1).default(15) }).prefault({}),
  job_boards: z.object({ sites: z.array(z.enum(SITES)).default([]) }).prefault({}),
  dealbreakers: z
    .object({
      work_permit: z.boolean().default(true),
      location: z.boolean().default(true),
      german: z.boolean().default(true),
      max_hours: z.number().int().min(1).optional(),
    })
    .prefault({}),
  match: z
    .object({ apply_from: percent.default(80), ask_from: percent.default(60), gap_tolerance: z.number().int().min(0).default(2) })
    .prefault({})
    .refine((m) => m.ask_from <= m.apply_from, { message: "must not be above apply_from", path: ["ask_from"] }),
  scoring: z.object({
    weights: z
      .object({ must_haves: unit, role_type: unit, freshness: unit, angle: unit })
      .refine((w) => Math.abs(w.must_haves + w.role_type + w.freshness + w.angle - 1) < 1e-6, "must sum to 1"),
    // A role of a kind a saved search asks for scores `match`, any other `other`.
    role_type: z.object({ match: unit.default(1), other: unit.default(0.6) }).prefault({}),
    must_haves: z.object({ also_covered: terms, known_terms: terms }),
    angles: z.object({ full_at: z.number().positive(), keywords: z.record(z.string(), terms) }),
  }),
  dedupe: z.object({ title_similarity: unit }),
  registry: z
    .object({ prune_after: z.number().int().min(1).default(3) })
    .optional(),
  rate_limit: z
    .object({
      concurrency: z.number().int().min(1),
      requests_per_second: z.number().positive(),
      max_attempts: z.number().int().min(1),
      base_delay_ms: z.number().int().min(0),
      max_delay_ms: z.number().int().min(0),
      timeout_ms: z.number().int().min(1),
      parallel_boards: z.number().int().min(1),
      details_max_age_days: z.number().min(0),
    })
    .partial()
    .optional(),
});

export type SearchDocument = z.infer<typeof searchSchema>;

const companiesSchema = z.object({
  companies: z
    .array(
      z.object({
        system: z.enum(BOARD_SYSTEMS),
        board: z.string().min(1),
        company: z.string().min(1).optional(),
        note: z.string().optional(),
      }),
    )
    .nullable()
    .default([]),
});

function parsed<T>(schema: z.ZodType<T>, doc: unknown, where: string): T {
  const result = schema.safeParse(doc);
  if (result.success) return result.data;
  throw new SettingsDocumentError(`The ${where} is invalid: ${result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`);
}

/** The search document with every default filled in; throws SettingsDocumentError naming `where` and every problem. */
export const searchDocument = (doc: unknown, where: string): SearchDocument => parsed(searchSchema, doc, where);

/** The boards of the companies added by hand; throws SettingsDocumentError naming `where` and what is wrong, a board its system cannot have included. */
export function companiesDocument(doc: unknown, where: string): BoardRef[] {
  return (parsed(companiesSchema, doc ?? {}, where).companies ?? []).map((entry, i) => {
    const board = canonicalBoard(entry.system, entry.board);
    if (board === null) throw new SettingsDocumentError(`The ${where} is invalid: companies.${i}.board: "${entry.board}" is no ${entry.system} board`);
    return { system: entry.system, board, company: entry.company ?? null };
  });
}
