// Resolves a value written into a form against what its source says: bank, profile and
// diversity-rule values are looked up again, so a record names the real entry. Story,
// document and written values carry the agent's own reference. Records nothing itself.

import {
  AnswersError,
  CONFIDENCE,
  DIVERSITY_RULE,
  isDiversityQuestion,
  lookupAnswer,
  PREFER_NOT_TO_SAY,
  type AnswerEntry,
  type AnswerMatch,
} from "./bank.ts";
import { personalField, type FormLang, type RoleType } from "./personal.ts";
import type { PersonalField } from "../profile/personal-fields.ts";

/** Where a written value came from; written means the agent wrote it for a question the bank lacks. */
export const VALUE_SOURCES = ["answers", "profile", "rule", "story", "document", "written"] as const;
export type ValueSource = (typeof VALUE_SOURCES)[number];

/** What provenance reads: the answer bank and the profile. */
export interface AnswersConfig {
  /** the user's approved screening answers. */
  answers: AnswerEntry[];
  /** the details the user's profile gives for forms (profile/facts.ts). */
  details: Record<string, unknown>;
}

/** What the agent reports about one value it wrote into a form. */
export interface WrittenValue {
  /** The form field's label or question as the form shows it. */
  field: string;
  value: string;
  required: boolean;
  source: ValueSource;
  profileField?: PersonalField | undefined;
  lang?: FormLang | undefined;
  roleType?: RoleType | undefined;
  ref?: string | undefined;
  confidence?: number | undefined;
}

export interface Resolved {
  ref: string;
  match: AnswerMatch | null;
  confidence: number;
  resolved: string | null;
}

/** What the value's source says; throws AnswersError when the source does not back the value. */
export function resolveValue(config: AnswersConfig, w: Omit<WrittenValue, "jobId">): Resolved {
  switch (w.source) {
    case "rule": {
      if (w.required || !isDiversityQuestion(w.field)) {
        throw new AnswersError(`"${w.field}" is not an optional diversity or disability question; look it up in the answer bank.`);
      }
      const found = lookupAnswer(config.answers, w.field, w.required);
      if (found.source === "answers") {
        throw new AnswersError(`"${w.field}" has the user's answer in the answer bank (${found.ref}); record it with source answers.`);
      }
      return { ref: DIVERSITY_RULE, match: null, confidence: CONFIDENCE.rule, resolved: PREFER_NOT_TO_SAY };
    }
    case "answers": {
      const found = lookupAnswer(config.answers, w.field, w.required);
      if (found.status === "unknown") throw new AnswersError(`"${w.field}": ${found.reason}`);
      if (found.source !== "answers") {
        throw new AnswersError(`"${w.field}" has no answer in the answer bank; as an optional diversity question record it with source rule.`);
      }
      return { ref: found.ref, match: found.match, confidence: found.confidence, resolved: found.answer };
    }
    case "profile": {
      if (w.profileField === undefined) throw new AnswersError("A value from source profile needs profile_field.");
      const found = personalField(config.details, {
        field: w.profileField,
        required: w.required,
        lang: w.lang,
        roleType: w.roleType,
      });
      if (found.status !== "answered" || found.value === null || found.confidence === null) {
        throw new AnswersError(`"${w.field}": ${found.reason ?? "not answered"}`);
      }
      return { ref: found.ref, match: null, confidence: found.confidence, resolved: found.value };
    }
    case "written": {
      const found = lookupAnswer(config.answers, w.field, w.required);
      if (found.status === "answered") {
        throw new AnswersError(
          found.source === "answers"
            ? `"${w.field}" has the user's answer in the answer bank (${found.ref}); record it with source answers.`
            : `"${w.field}" is answered by rule; record it with source rule.`,
        );
      }
      if (w.ref === undefined || w.confidence === undefined) {
        throw new AnswersError("A value from source written needs ref (what it rests on) and confidence.");
      }
      return { ref: w.ref, match: null, confidence: w.confidence, resolved: null };
    }
    case "story":
    case "document":
      if (w.ref === undefined || w.confidence === undefined) {
        throw new AnswersError(`A value from source ${w.source} needs ref and confidence.`);
      }
      return { ref: w.ref, match: null, confidence: w.confidence, resolved: null };
  }
}
