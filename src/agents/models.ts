// Model and reasoning effort choices per agent. Each agent offers its own documented values; a model
// can also be typed (a full id, an Ollama name). The choice goes on the night's command line as flags,
// so the agent's own defaults stay as the user set them. Hermes is not here: its model comes from the
// endpoint's list (init model) and its effort is mapped by the model proxy.

export type ModelAgent = "claude" | "codex";

/** Where a model role runs: Claude Code on this computer, LISA (the endpoint under Model), or a local model server. */
export const PROVIDERS = ["claude", "lisa", "local"] as const;
export type Provider = (typeof PROVIDERS)[number];

/** The jobs a model does for Otium: writing the CV and letter, checking the claims, reading a confirmation mail. */
export const MODEL_ROLES = ["writer", "judge", "mail"] as const;
export type ModelRole = (typeof MODEL_ROLES)[number];

/** Where each role runs until the settings say otherwise: the writer on the user's subscription, the rest on the free endpoint. */
export const ROLE_DEFAULTS: Record<ModelRole, Provider> = { writer: "claude", judge: "lisa", mail: "lisa" };

/** What Claude Code is asked for when a role on `claude` names no model. */
export const CLAUDE_DEFAULTS: Record<ModelRole, string> = { writer: "sonnet", judge: "haiku", mail: "haiku" };

/** The model a role uses. An empty `model` is the backend's own default. */
export type ModelChoice = { provider: Provider; model: string };

type Get = (key: string) => unknown;

/** The role's model as the settings say, with what an empty name stands for filled in. */
export function roleChoice(get: Get, role: ModelRole): ModelChoice {
  const provider = get(`models.${role}`) as Provider;
  const named = String(get(`models.${role}_model`));
  if (named) return { provider, model: named };
  if (provider === "claude") return { provider, model: CLAUDE_DEFAULTS[role] };
  if (provider === "lisa") return { provider, model: (get("model.models") as string[])[0] ?? "" };
  return { provider, model: String(get("models.local_model")) };
}

/** A problem when the judge would check the writer with the very same model; null when they differ. */
export function judgeProblem(get: Get): string | null {
  const writer = roleChoice(get, "writer");
  const judge = roleChoice(get, "judge");
  if (writer.provider !== judge.provider || writer.model !== judge.model) return null;
  return `The judge must be a different model than the writer, and both would use ${writer.model || "the same default"} on ${writer.provider}. Change Settings, Model, Judge.`;
}

export interface ModelOptions {
  /** Documented aliases offered first; any other value is typed. */
  models: string[];
  efforts: string[];
}

/** The values offered per agent; Codex has no model aliases, so its model is always typed. */
export const MODEL_OPTIONS: Record<ModelAgent, ModelOptions> = {
  claude: { models: ["opus", "sonnet", "haiku", "fable", "best", "opusplan"], efforts: ["low", "medium", "high", "xhigh", "max"] },
  codex: { models: [], efforts: ["minimal", "low", "medium", "high", "xhigh"] },
};

/** Whether this agent kind takes a model and effort choice (Hermes does not). */
export function hasModelChoice(kind: string): kind is ModelAgent {
  return kind === "claude" || kind === "codex";
}

/** A model name an agent's CLI could take: letters, digits and . _ : / - [ ] (the `[1m]` suffix), no spaces. */
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/\-[\]]*$/;

/** Empty means the agent's own default. Returns the problem, or null. */
export function modelProblem(kind: ModelAgent, model: string, effort: string): string | null {
  if (model !== "" && !MODEL.test(model)) return `"${model}" is not a model name (letters, digits and . _ : / - [ ] only).`;
  if (effort !== "" && !MODEL_OPTIONS[kind].efforts.includes(effort)) return `effort for ${kind} is one of ${MODEL_OPTIONS[kind].efforts.join(", ")}.`;
  return null;
}
