// The models Otium asks: one call that sends a prompt to the backend a role's setting names
// (Claude Code run headless, LISA, or a local model server) and returns its text, or fails with a
// reason the user can act on. It owns the command lines, the reading of a failure, the wait and
// retry while a backend is away, and the record of each call; it does not build prompts or judge
// an answer. A role never moves to another backend by itself.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleepFor } from "node:timers/promises";

import { judgeProblem, MODEL_ROLES, roleChoice, type ModelChoice, type ModelRole, type Provider } from "../agents/models.ts";
import { isLocalEndpoint } from "../cli/probes.ts";
import { SERVICES, type System } from "../cli/system.ts";
import type { Settings } from "../settings/store.ts";
import { modelScope } from "./model-scope.ts";
import { HARNESS_LABELS, targetOf } from "./plugins.ts";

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
};

const TIMEOUT_MS = 600_000;
/** A backend that is away is tried again after these waits, so a restart or a short outage costs no job. */
const BACKOFF_MS = [15_000, 60_000, 240_000];

/** The role's model as the settings say, with what an empty name stands for filled in. Read on every call, so a change applies at once. */
export function modelChoice(settings: CallDeps["settings"], role: Role): ModelChoice {
  return roleChoice((key) => settings.get(key), role);
}

export function describeChoice({ provider, model }: ModelChoice): string {
  const where = provider === "claude" ? HARNESS_LABELS.claude : provider === "lisa" ? "LISA" : "The local model server";
  return `${where}, ${model || "its default model"}`;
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
  if (provider === "claude") return { text: await callHarness("claude", model, prompt, deps.env, timeoutMs), tokens: { input: null, output: null } };
  const local = provider === "local";
  const api = String(deps.settings.get(local ? "models.local_api" : "model.api")).replace(/\/+$/, "");
  return callEndpoint(local ? "The local model server" : "LISA", local ? "Settings, Model, Local model server" : "Settings, Model, Endpoint", api, model, prompt, deps, timeoutMs, local);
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

/**
 * Claude Code's headless command line, prompt on stdin: no tools, no saved session, and none of
 * the user's hooks, plugins, instructions or MCP servers, which would change what is written.
 */
function harnessArgs(model: string): string[] {
  return ["-p", "--safe-mode", "--tools", "", "--strict-mcp-config", "--no-session-persistence", ...(model ? ["--model", model] : [])];
}

const SIGNED_OUT = /not logged in|please run \/login|invalid api key|authentication_error|401 unauthorized|oauth token (has )?expired/i;
const REFUSED = /usage limit|rate limit|quota|overloaded|not supported|issue with the selected model|model[^\n]*not (found|exist)|\b(400|403|429|529)\b/i;

async function callHarness(harness: "claude", model: string, prompt: string, env: Env, timeoutMs: number): Promise<string> {
  const label = HARNESS_LABELS[harness];
  // An empty folder of its own, so that no project's files or instructions reach the model.
  const folder = mkdtempSync(join(tmpdir(), "otium-model-"));
  try {
    let command: string;
    let full: Env;
    try {
      ({ command, env: full } = targetOf(harness, folder, env));
    } catch (error) {
      throw new ModelCallError("not_found", (error as Error).message);
    }
    const run = await runWithInput(command, harnessArgs(model), prompt, folder, full, timeoutMs);
    if (run.timedOut) throw new ModelCallError("timeout", `${label} gave ${waited(timeoutMs)}.`);
    if (run.code !== 0) {
      // Claude Code prints its failures on stdout.
      const said = `${run.stderr}\n${run.stdout}`;
      const line = said.split("\n").map((l) => l.trim()).filter(Boolean).at(0)?.slice(0, 300) ?? `it exited with ${run.code}`;
      if (SIGNED_OUT.test(said)) throw new ModelCallError("not_signed_in", `${label} is not signed in for Otium's service. Run \`claude /login\` in a terminal, then restart Otium. It said: ${line}`);
      throw new ModelCallError(REFUSED.test(said) ? "refused" : "failed", `${label} ${REFUSED.test(said) ? "refused the request" : "failed"}: ${line}`);
    }
    return run.stdout;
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
