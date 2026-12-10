// The writer and judge models of tailoring: one call that sends a prompt to the model the
// settings name (an installed harness run headless, or the OpenAI-compatible endpoint) and
// returns its text, or fails with a reason the user can act on. It owns the command lines and
// the reading of a failure; it does not build prompts, retry or judge the answer.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { JudgeProvider } from "../agents/models.ts";
import { isLocalEndpoint } from "../cli/probes.ts";
import { SERVICES, type System } from "../cli/system.ts";
import type { Settings } from "../settings/store.ts";
import { HARNESS_LABELS, targetOf, type HeadlessHarness } from "./plugins.ts";

export const ROLES = ["writer", "judge"] as const;
export type Role = (typeof ROLES)[number];

/** What Claude Code is asked for when the settings name no model: the writer that stayed within the facts, and a small one to check it claim by claim. */
const CLAUDE_MODEL: Record<Role, string> = { writer: "sonnet", judge: "haiku" };

/** The model a role uses. An empty `model` is the harness's own default. Only the judge can be `off`: a caller looks before it calls. */
export type ModelChoice = { provider: JudgeProvider; model: string };

export type Failure = "off" | "not_found" | "not_set_up" | "not_signed_in" | "timeout" | "refused" | "empty" | "failed";

export class ModelCallError extends Error {
  readonly reason: Failure;
  constructor(reason: Failure, message: string) {
    super(message);
    this.name = "ModelCallError";
    this.reason = reason;
  }
}

type Env = Record<string, string | undefined>;

export type CallDeps = {
  settings: Pick<Settings, "get">;
  /** The process environment: where the harness is looked for and what it runs with. */
  env: Env;
  system: Pick<System, "keychain" | "fetch">;
  /** How long one call may take; an endpoint can need minutes to wake. */
  timeoutMs?: number;
};

const TIMEOUT_MS = 600_000;

/** The role's model as the settings say, with what an empty name stands for filled in. Read on every call, so a change applies at once. */
export function modelChoice(settings: CallDeps["settings"], role: Role): ModelChoice {
  const provider = settings.get(`tailoring.${role}`) as JudgeProvider;
  if (provider === "off") return { provider, model: "" };
  const named = String(settings.get(`tailoring.${role}_model`));
  if (named) return { provider, model: named };
  if (provider === "claude") return { provider, model: CLAUDE_MODEL[role] };
  if (provider === "endpoint") return { provider, model: (settings.get("model.models") as string[])[0] ?? "" };
  return { provider, model: "" };
}

export function describeChoice({ provider, model }: ModelChoice): string {
  if (provider === "off") return "Off";
  const where = provider === "endpoint" ? "The endpoint" : HARNESS_LABELS[provider];
  return `${where}, ${model || "its default model"}`;
}

/** A note when the judge is the writer's own model, which is allowed but catches less; else null. */
export function sameModelNote(settings: CallDeps["settings"]): string | null {
  const writer = modelChoice(settings, "writer");
  const judge = modelChoice(settings, "judge");
  if (writer.provider !== judge.provider || writer.model !== judge.model) return null;
  return "The judge is the same model as the writer. It still checks each claim in a fresh context, but another model catches more.";
}

/** Sends `prompt` to the role's model and returns its answer; throws a ModelCallError saying why not. */
export async function callModel(role: Role, prompt: string, deps: CallDeps): Promise<string> {
  const choice = modelChoice(deps.settings, role);
  const { provider, model } = choice;
  if (provider === "off") throw new ModelCallError("off", "The judge is off: the code checks alone decide.");
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_MS;
  const text = provider === "endpoint" ? await callEndpoint(model, prompt, deps, timeoutMs) : await callHarness(provider, model, prompt, deps.env, timeoutMs);
  if (!text.trim()) throw new ModelCallError("empty", `${describeChoice(choice)} answered with nothing.`);
  return text.trim();
}

const waited = (ms: number): string => `no answer within ${Math.round(ms / 1000)} seconds`;

async function callEndpoint(model: string, prompt: string, deps: CallDeps, timeoutMs: number): Promise<string> {
  const api = String(deps.settings.get("model.api")).replace(/\/+$/, "");
  if (!api) throw new ModelCallError("not_set_up", "No endpoint is set. Set it under Settings, Model.");
  if (!model) throw new ModelCallError("not_set_up", "No model is named for the endpoint.");
  const key = (await deps.system.keychain.get(SERVICES.model)) ?? (isLocalEndpoint(api) ? "local" : null);
  if (!key) throw new ModelCallError("not_signed_in", "The endpoint's key is not in the Keychain. Save it under Settings, Model.");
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
    if (e.name === "TimeoutError") throw new ModelCallError("timeout", `The endpoint gave ${waited(timeoutMs)}.`);
    throw new ModelCallError("failed", `The endpoint could not be reached: ${e.cause?.code ?? e.message}.`);
  }
  // The key must not travel back in an error some server echoes.
  const said = body.replaceAll(key, "***").slice(0, 300);
  if (status === 401 || status === 403) throw new ModelCallError("not_signed_in", `The endpoint refused the key (HTTP ${status}).`);
  if (status < 200 || status >= 300) throw new ModelCallError("refused", `The endpoint refused the request (HTTP ${status}): ${said}`);
  try {
    const content = (JSON.parse(body) as { choices?: { message?: { content?: unknown } }[] }).choices?.[0]?.message?.content;
    return typeof content === "string" ? content : "";
  } catch {
    throw new ModelCallError("failed", `The endpoint's answer is not JSON: ${said}`);
  }
}

/**
 * The harness's headless command line, prompt on stdin: no tools, no saved session, and none of
 * the user's hooks, plugins, instructions or MCP servers, which would change what is written.
 */
function harnessArgs(harness: HeadlessHarness, model: string, answerFile: string): string[] {
  if (harness === "claude") {
    return ["-p", "--safe-mode", "--tools", "", "--strict-mcp-config", "--no-session-persistence", ...(model ? ["--model", model] : [])];
  }
  // Codex cannot be run without tools; the read-only sandbox in an empty folder is the closest.
  return ["exec", "--skip-git-repo-check", "--sandbox", "read-only", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--output-last-message", answerFile, ...(model ? ["--model", model] : []), "-"];
}

const SIGNED_OUT = /not logged in|please run \/login|codex login|invalid api key|authentication_error|401 unauthorized|oauth token (has )?expired/i;
const REFUSED = /usage limit|rate limit|quota|overloaded|not supported|issue with the selected model|model[^\n]*not (found|exist)|\b(400|403|429|529)\b/i;

async function callHarness(harness: HeadlessHarness, model: string, prompt: string, env: Env, timeoutMs: number): Promise<string> {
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
    const answerFile = join(folder, "answer.txt");
    const run = await runWithInput(command, harnessArgs(harness, model, answerFile), prompt, folder, full, timeoutMs);
    if (run.timedOut) throw new ModelCallError("timeout", `${label} gave ${waited(timeoutMs)}.`);
    if (run.code !== 0) {
      // Claude Code prints its failures on stdout, Codex on stderr.
      const said = `${run.stderr}\n${run.stdout}`;
      const line = said.split("\n").map((l) => l.trim()).filter(Boolean).at(harness === "claude" ? 0 : -1)?.slice(0, 300) ?? `it exited with ${run.code}`;
      if (SIGNED_OUT.test(said)) throw new ModelCallError("not_signed_in", `${label} is not signed in for Otium's service. Run \`${harness === "claude" ? "claude /login" : "codex login"}\` in a terminal, then restart Otium. It said: ${line}`);
      throw new ModelCallError(REFUSED.test(said) ? "refused" : "failed", `${label} ${REFUSED.test(said) ? "refused the request" : "failed"}: ${line}`);
    }
    if (harness === "claude") return run.stdout;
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
