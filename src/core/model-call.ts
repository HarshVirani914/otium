// The models Otium asks: one call that sends a prompt to the backend a role's setting names
// (Claude Code run headless, LISA, or a local model server) and returns its text, or fails with a
// reason the user can act on. It owns the command lines, the reading of a failure, the wait and
// retry while a backend is away, and the record of each call; it does not build prompts or judge
// an answer. A role never moves to another backend by itself.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleepFor } from "node:timers/promises";

import { CUSTOM_HARNESS, judgeProblem, MODEL_ROLES, PROVIDER_CHOICES, roleChoice, toolsProblem, type ModelChoice, type ModelRole, type Provider } from "../agents/models.ts";
import { HARNESSES, harnessById, type HarnessDefinition } from "../harnesses/index.ts";
import { cleanEnv, locate } from "../harnesses/locate.ts";
import { isLocalEndpoint } from "../cli/probes.ts";
import { SERVICES, type System } from "../cli/system.ts";
import type { Settings } from "../settings/store.ts";
import { modelScope } from "./model-scope.ts";

export const ROLES = MODEL_ROLES;
export type Role = ModelRole;
export type { ModelChoice };

export type Failure = "not_found" | "not_set_up" | "not_signed_in" | "timeout" | "refused" | "unavailable" | "empty" | "same_model" | "failed";

export class ModelCallError extends Error {
  readonly reason: Failure;
  constructor(reason: Failure, message: string) {
    super(message);
    this.name = "ModelCallError";
    this.reason = reason;
  }
}

type Env = Record<string, string | undefined>;

/** What one call to a model came to, for the usage record. Tokens are null where the backend does not say. */
export type CallRecord = {
  role: Role;
  provider: Provider;
  model: string;
  run: string | null;
  job: string | null;
  ms: number;
  ok: boolean;
  reason: Failure | null;
  attempts: number;
  tokens: { input: number | null; output: number | null };
};

export type CallDeps = {
  settings: Pick<Settings, "get">;
  /** The process environment: where the harness is looked for and what it runs with. */
  env: Env;
  system: Pick<System, "keychain" | "fetch">;
  /** How long one call may take; an endpoint can need minutes to wake. */
  timeoutMs?: number;
  /** Told how each call ended, once, after any retries. A failing sink never fails the call. */
  usage?: (call: CallRecord) => void;
  /** How long to wait before each retry of a backend that is away; none left means the call fails. */
  backoffMs?: number[];
  sleep?: (ms: number) => Promise<void>;
  /** The harnesses that can be chosen; the built-in ones unless a test gives its own. */
  harnesses?: readonly HarnessDefinition[];
};

const TIMEOUT_MS = 600_000;
/** A backend that is away is tried again after these waits, so a restart or a short outage costs no job. */
const BACKOFF_MS = [15_000, 60_000, 240_000];

/** The role's model as the settings say, with what an empty name stands for filled in. Read on every call, so a change applies at once. */
export function modelChoice(settings: CallDeps["settings"], role: Role, known: readonly HarnessDefinition[] = HARNESSES): ModelChoice {
  return roleChoice((key) => settings.get(key), role, known);
}

/** Where a role's model runs, in words: the harness's label, LISA, or the local server, then the model. */
export function describeChoice({ provider, model }: ModelChoice, known: readonly HarnessDefinition[] = HARNESSES): string {
  const where = provider === "lisa" ? "LISA" : provider === "local" ? "The local model server" : provider === CUSTOM_HARNESS ? "The custom harness" : (harnessById(provider, known)?.label ?? provider);
  return `${where}, ${model || "its default model"}`;
}

/**
 * The user's own harness, from the settings: a program run with the arguments given, the prompt on
 * its input or as its last argument. Null until a command is set. What it can do with tools is
 * unknown, and it reports no failure kinds: whatever it prints is the answer.
 */
export function customHarness(settings: CallDeps["settings"]): HarnessDefinition | null {
  const command = String(settings.get("harness.custom.command"));
  if (!command) return null;
  const given = settings.get("harness.custom.args") as string[];
  return {
    id: CUSTOM_HARNESS,
    label: "The custom harness",
    commands: [command],
    prompt: {
      args: (model) => given.map((a) => a.replaceAll("{model}", model)),
      input: settings.get("harness.custom.input") === "arg" ? "arg" : "stdin",
      answer: "stdout",
      tools: "unknown",
      signedOut: /(?!)/,
      refused: /(?!)/,
      signIn: "",
      failureLine: "last",
    },
  };
}

/**
 * Why a role's model cannot be asked at all, or null: a harness that is not installed or not allowed,
 * an endpoint without an address or model. Asks nothing, so whether it answers or is signed in shows only on a call.
 */
export function roleProblem(role: Role, deps: Pick<CallDeps, "settings" | "env" | "harnesses">): string | null {
  const known = deps.harnesses ?? HARNESSES;
  const { provider, model } = modelChoice(deps.settings, role, known);
  if (provider === "lisa" || provider === "local") {
    const local = provider === "local";
    if (!deps.settings.get(local ? "models.local_api" : "model.api")) return `No address is set for ${local ? "the local model server" : "LISA"}.`;
    return model ? null : `No model is named for ${local ? "the local model server" : "LISA"}.`;
  }
  const harness = provider === CUSTOM_HARNESS ? customHarness(deps.settings) : harnessById(provider, known);
  if (!harness?.prompt) return provider === CUSTOM_HARNESS ? "The custom harness has no command yet." : `No harness called ${provider} can answer a prompt.`;
  const unallowed = toolsProblem(provider, (key) => deps.settings.get(key), known);
  if (unallowed) return unallowed;
  const found = locate(harness, deps.env);
  return "missing" in found ? `${harness.label} is not found on this computer (looked for ${found.missing}). Install it, then try again.` : null;
}

/** Sends `prompt` to the role's model and returns its answer; throws a ModelCallError saying why not. */
export async function callModel(role: Role, prompt: string, deps: CallDeps): Promise<string> {
  const choice = modelChoice(deps.settings, role);
  const scope = modelScope();
  const started = Date.now();
  let attempts = 0;
  let tokens: CallRecord["tokens"] = { input: null, output: null };
  let failure: ModelCallError | null = null;
  let text = "";
  const waits = [...(deps.backoffMs ?? BACKOFF_MS)];
  for (;;) {
    attempts++;
    try {
      if (role === "judge") {
        const same = judgeProblem((key) => deps.settings.get(key));
        if (same) throw new ModelCallError("same_model", same);
      }
      const answered = await ask(choice, prompt, deps, deps.timeoutMs ?? TIMEOUT_MS);
      if (!answered.text.trim()) throw new ModelCallError("empty", `${describeChoice(choice)} answered with nothing.`);
      text = answered.text.trim();
      tokens = answered.tokens;
      failure = null;
      break;
    } catch (error) {
      if (!(error instanceof ModelCallError)) throw error;
      failure = error;
      const wait = waits.shift();
      if (error.reason !== "unavailable" || wait === undefined) break;
      await (deps.sleep ?? ((ms) => sleepFor(ms)))(wait);
    }
  }
  try {
    deps.usage?.({ role, provider: choice.provider, model: choice.model, run: scope.run ?? null, job: scope.job ?? null, ms: Date.now() - started, ok: failure === null, reason: failure?.reason ?? null, attempts, tokens });
  } catch (error) {
    console.error(`model usage was not recorded: ${(error as Error).message}`);
  }
  if (failure) throw failure;
  return text;
}

async function ask(choice: ModelChoice, prompt: string, deps: CallDeps, timeoutMs: number): Promise<{ text: string; tokens: CallRecord["tokens"] }> {
  const { provider, model } = choice;
  if (provider === "lisa" || provider === "local") {
    const local = provider === "local";
    const api = String(deps.settings.get(local ? "models.local_api" : "model.api")).replace(/\/+$/, "");
    return callEndpoint(local ? "The local model server" : "LISA", local ? "Settings, Model, Local model server" : "Settings, Model, Endpoint", api, model, prompt, deps, timeoutMs, local);
  }
  const harness = provider === CUSTOM_HARNESS ? customHarness(deps.settings) : harnessById(provider, deps.harnesses ?? HARNESSES);
  if (!harness?.prompt) {
    const known = [...(deps.harnesses ?? HARNESSES).filter((h) => h.prompt).map((h) => h.id), "lisa", "local", CUSTOM_HARNESS];
    throw new ModelCallError("not_set_up", `No harness called ${provider} can answer a prompt. The known ones: ${(known.length > 0 ? known : PROVIDER_CHOICES).join(", ")}.`);
  }
  const unallowed = toolsProblem(provider, (key) => deps.settings.get(key), deps.harnesses ?? HARNESSES);
  if (unallowed) throw new ModelCallError("not_set_up", unallowed);
  return { text: await callHarness(harness, model, prompt, deps.env, timeoutMs), tokens: { input: null, output: null } };
}

const waited = (ms: number): string => `no answer within ${Math.round(ms / 1000)} seconds`;

async function callEndpoint(name: string, where: string, api: string, model: string, prompt: string, deps: CallDeps, timeoutMs: number, local: boolean): Promise<{ text: string; tokens: CallRecord["tokens"] }> {
  if (!api) throw new ModelCallError("not_set_up", `No address is set for ${name}. Set it under ${where}.`);
  if (!model) throw new ModelCallError("not_set_up", `No model is named for ${name}. Name one under Settings, Model.`);
  // A server on this computer needs no key; LISA's is in the Keychain.
  const key = local ? "local" : (await deps.system.keychain.get(SERVICES.model)) ?? (isLocalEndpoint(api) ? "local" : null);
  if (!key) throw new ModelCallError("not_signed_in", `${name}'s key is not in the Keychain. Save it under Settings, Model.`);
  let status: number;
  let body: string;
  try {
    const response = await deps.system.fetch(`${api}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], temperature: 0.3 }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    body = await response.text();
  } catch (error) {
    const e = error as { name?: string; message?: string; cause?: { code?: string } };
    if (e.name === "TimeoutError") throw new ModelCallError("timeout", `${name} gave ${waited(timeoutMs)}.`);
    throw new ModelCallError("unavailable", `${name} could not be reached: ${e.cause?.code ?? e.message}.`);
  }
  // The key must not travel back in an error some server echoes.
  const said = body.replaceAll(key, "***").slice(0, 300);
  if (status === 401 || status === 403) throw new ModelCallError("not_signed_in", `${name} refused the key (HTTP ${status}).`);
  if (status === 429 || status >= 500) throw new ModelCallError("unavailable", `${name} is not answering right now (HTTP ${status}): ${said}`);
  if (status < 200 || status >= 300) throw new ModelCallError("refused", `${name} refused the request (HTTP ${status}): ${said}`);
  try {
    const parsed = JSON.parse(body) as { choices?: { message?: { content?: unknown } }[]; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } };
    const count = (n: unknown): number | null => (typeof n === "number" && Number.isFinite(n) ? n : null);
    const content = parsed.choices?.[0]?.message?.content;
    return { text: typeof content === "string" ? content : "", tokens: { input: count(parsed.usage?.prompt_tokens), output: count(parsed.usage?.completion_tokens) } };
  } catch {
    throw new ModelCallError("failed", `${name}'s answer is not JSON: ${said}`);
  }
}

async function callHarness(harness: HarnessDefinition, model: string, prompt: string, env: Env, timeoutMs: number): Promise<string> {
  const spec = harness.prompt as NonNullable<HarnessDefinition["prompt"]>;
  const label = harness.label;
  // An empty folder of its own, so that no project's files or instructions reach the model.
  const folder = mkdtempSync(join(tmpdir(), "otium-model-"));
  try {
    const found = locate(harness, env);
    if ("missing" in found) throw new ModelCallError("not_found", `${label} is not found on this computer (looked for ${found.missing}). Install it, then try again.`);
    const answerFile = join(folder, "answer.txt");
    // An argument list, never a shell: nothing in the prompt or the model name is read as a command.
    const argv = [...spec.args(model, answerFile), ...(spec.input === "arg" ? [prompt] : [])];
    const run = await runWithInput(found.command, argv, spec.input === "stdin" ? prompt : "", folder, cleanEnv(found.env, harness.keepEnv), timeoutMs);
    if (run.timedOut) throw new ModelCallError("timeout", `${label} gave ${waited(timeoutMs)}.`);
    if (run.code !== 0) {
      const said = `${run.stderr}\n${run.stdout}`;
      const lines = said.split("\n").map((l) => l.trim()).filter(Boolean);
      const line = (spec.failureLine === "first" ? lines.at(0) : lines.at(-1))?.slice(0, 300) ?? `it exited with ${run.code}`;
      if (spec.signedOut.test(said)) throw new ModelCallError("not_signed_in", `${label} is not signed in for Otium's service. Run \`${spec.signIn}\` in a terminal, then restart Otium. It said: ${line}`);
      const refused = spec.refused.test(said);
      throw new ModelCallError(refused ? "refused" : "failed", `${label} ${refused ? "refused the request" : "failed"}: ${line}`);
    }
    if (spec.answer === "stdout") return run.stdout;
    try {
      return readFileSync(answerFile, "utf8");
    } catch {
      return "";
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function runWithInput(command: string, args: string[], input: string, cwd: string, env: Env, timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((done) => {
    // Its own process group, so that a timeout also ends whatever the harness started.
    const child = spawn(command, args, { cwd, env: env as NodeJS.ProcessEnv, detached: true });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-(child.pid as number), "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    // A command that exits without reading the prompt must not take the service down with EPIPE.
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    child.on("error", (error) => {
      clearTimeout(timer);
      done({ code: 127, stdout, stderr: error.message, timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code: code ?? 1, stdout, stderr, timedOut });
    });
  });
}
