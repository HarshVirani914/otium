// What a command may use besides the core's tables: the user data directory, the state database,
// the environment, and, in the one service process, the browser, the vault, the mailbox, the
// model and the agents. Owns these shapes only, so that no module needs another one for them;
// each is implemented by the module whose work it is and handed in where the core is opened.

import type { MailSource } from "../accounts/mail.ts";
import type { Vault } from "../accounts/vault.ts";
import type { HarnessDefinition } from "../harnesses/types.ts";

/** The browser as the proof of a submission needs it. */
export interface PageBrowser {
  callTool(name: string, args: Record<string, unknown>, options?: { redact?: boolean }): Promise<{ isError: boolean; text: string; images: string[] }>;
  scrub(text: string): Promise<string>;
  /** The page the agent's browser showed last, or null when none is known; read at once, from what the proxy last saw. */
  currentTab?(): { url: string; title: string } | null;
  /** The agent session the page is read in; null when none is open. */
  currentSession?(): string | null;
}

/** The mailbox of the process that reads it, and sender addresses that override a runbook's. */
export interface Mailbox {
  source: MailSource | null;
  senders: Partial<Record<string, string[]>>;
  /** Reads mail as proof of a submission; absent, the model of the settings does. */
  judge?: (prompt: string) => Promise<string>;
}

/** What the core needs of the model: whether it answers, and a way to ask it now. */
export interface ModelWatch {
  state(): "unknown" | "up" | "down";
  /** Why it is down, or null. */
  error(): string | null;
  /** Asks the model once; what it answers shows in `state`. */
  check(): Promise<void>;
}

/** Starts a harness headless with the environment the settings give. It rejects when the start fails; what it returns names the log. */
export type LaunchAgent = (harness: string, env: Record<string, string | undefined>) => void | { log: string } | Promise<void | { log: string }>;

/** What the core knows of its agents: when one last gave a command, and when this process began, which is when a restarted service starts counting a quiet agent. */
export interface AgentActivity {
  lastCall: Date | null;
  since: Date;
}

export interface Places {
  /** The user data directory. */
  dataDir: string;
  /** The state database, with the pacing's counts. */
  stateDb: string;
  env: Record<string, string | undefined>;
  /** Where `otium login` stores the portals' sessions. */
  sessionsPath: string;
  /** The agents: when one last called, and how one is started. */
  agent?: { activity: AgentActivity; launch: LaunchAgent } | undefined;
  /** The agent's browser. */
  browser?: PageBrowser | undefined;
  /** The portals' passwords and the mailbox their verification mail comes to; only the service has them. */
  accounts?: { vault: Vault; mail: Mailbox | undefined } | undefined;
  /** The mailbox employer mail is read from, where the process has one. */
  mail?: Mailbox | undefined;
  /** The agent's model as the service watches it, where the process has one. */
  model?: ModelWatch | undefined;
  /** The harnesses commands may name; the built-in ones unless a test gives its own. */
  harnesses?: readonly HarnessDefinition[] | undefined;
}
