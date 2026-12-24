// The session plain `otium` opens on a terminal: what Autopilot does on one screen, the jobs that wait for
// the user, and the words that act on them. Owns what is shown and what a typed line does; the
// terminal itself is session-terminal.ts, and every change goes through the core's commands.

import { runCoreCli } from "../core/cli.ts";
import { Refusal, type Core } from "../core/core.ts";
import { nearest } from "./readable.ts";
import type { StackState } from "./stack.ts";

export interface SessionDeps {
  version: string;
  core: Core;
  services(): StackState;
  /** Runs `otium <args>` on this terminal, for what the session does not do itself. */
  launch(args: string[]): Promise<number>;
  openUrl(url: string): Promise<void>;
  color: boolean;
}

export interface Answer {
  text: string;
  quit?: boolean;
}

export interface Session {
  /** The whole screen. The numbers it lists are the ones the keys act on until the next one. */
  screen(): Promise<string>;
  /** Carries out a typed line. A refusal or a mistake is said in the answer, never thrown. */
  line(input: string): Promise<Answer>;
  /** What changed since the user was last told, or null. */
  news(): Promise<string | null>;
  /** The slash commands a partly typed line can become, in readline's form. */
  complete(partial: string): [string[], string];
}

const DASHBOARD = "http://127.0.0.1:6090";

const HELP = `Keys, with a number from the screen or a job id
  s 1 [why]          skip
  h 1 [note]         hand back, once you did your part
  o 1                open the posting

Commands (Tab completes)
  /status            the screen again (or just press Enter)
  /autopilot on|practice|off   apply by itself, practise first, or stop
  /start             start the services
  /down              stop the services
  /dashboard         open the dashboard
  /doctor            check the setup
  /login             sign in to the job boards
  /init [step]       guided setup
  /quit              leave (Ctrl-D too); the services keep running
  /<command>         any command of \`otium commands\`, for example /list_applications
`;

/** Words the session handles by running the same words as \`otium ...\` on this terminal. */
const HANDED_ON: Record<string, string> = { start: "start", down: "stop", doctor: "doctor", login: "login", init: "init" };

const ON_JOB = {
  skip: { key: "s", command: "skip_job", done: "skipped" },
  back: { key: "h", command: "hand_back_job", done: "handed back" },
  open: { key: "o", command: null, done: "opened" },
} as const;
type Act = keyof typeof ON_JOB;

const OWN = ["status", "autopilot", "dashboard", "help", "quit", ...Object.keys(HANDED_ON), ...Object.keys(ON_JOB)];

interface Job {
  id: string;
  company: string;
  role: string;
  url: string;
}
interface Waiting {
  job: Job;
  why: string;
}
interface Seen {
  on: boolean;
  practice: boolean;
  /** Why nothing new is started now. */
  waits: string | null;
  today: { used: number; of: number };
  agents: { agent: string; doing: string; job: string | null; about: string }[];
  jobs: { id: string; company: string; state: string }[];
  waiting: Waiting[];
}

/** What set_autopilot is told for each word. */
const AUTOPILOT = { on: { on: true, practice: false }, practice: { on: true, practice: true }, off: { on: false } } as const;

/** The words of a line, with quoted text kept as one word. */
const words = (text: string): string[] => [...text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => (m[1] ?? m[2] ?? m[3]) as string);

/** A session over an open core. */
export function createSession(deps: SessionDeps): Session {
  const paint = (s: string, code: string) => (deps.color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const bold = (s: string) => paint(s, "1");
  const dim = (s: string) => paint(s, "2");
  const accent = (s: string) => paint(s, "38;2;255;77;31");
  const give = (command: string, input: Record<string, unknown> = {}) => deps.core.give(command, input, "cli") as Promise<Record<string, any>>;
  const commandNames = () => deps.core.commands("cli").map((c) => c.name);

  let listed: Waiting[] = [];
  let told: Seen | null = null;

  async function look(): Promise<Seen> {
    const a = await give("get_autopilot");
    const waiting = (await give("list_needs_you"))["jobs"] as Waiting[];
    return { on: a["on"], practice: a["practice"], waits: a["waits"], today: { used: a["daily"].used, of: a["daily"].limit }, agents: a["agents"], jobs: a["jobs"], waiting };
  }

  function servicesLine(): string {
    const { running, awake } = deps.services();
    if (running.length === 0) return `${dim("○")} services stopped   ${accent("/start")}`;
    return `${accent("●")} running: ${running.join(", ")}${awake ? ", Mac kept awake" : ""}`;
  }

  function autopilotLines(seen: Seen): string[] {
    const { on, practice, waits, today, agents } = seen;
    const head = on ? `${bold(practice ? "Autopilot practises" : "Autopilot is on")}: ${today.used} of ${today.of} in the last 24 hours` : `Autopilot is off. ${accent("/autopilot practice")} does everything except send.`;
    return [head, ...(on && waits ? [`  ${waits}`] : []), ...agents.map((a) => `  ${a.agent} is ${a.job === null ? `reading ${a.about}` : `working on ${a.job} ${a.about}`}${dim(a.job === null ? "" : ` (${a.doing})`)}`)];
  }

  function waitingLines(waiting: Waiting[]): string[] {
    if (waiting.length === 0) return [dim("Nothing needs you.")];
    return [
      bold(`Needs you (${waiting.length})`),
      ...waiting.map((w, i) => `  ${accent(String(i + 1))}  ${w.job.company}, ${w.job.role} ${dim(w.job.id)}\n     ${w.why}`),
      dim("  s skip · h hand back · o open, then the number"),
    ];
  }

  async function screen(): Promise<string> {
    const seen = await look();
    told = seen;
    listed = seen.waiting;
    return [`${bold(accent("Otium"))} ${dim(`v${deps.version}`)}`, servicesLine(), "", ...autopilotLines(seen), "", ...waitingLines(seen.waiting), "", dim("/help lists what you can type")].join("\n");
  }

  async function news(): Promise<string | null> {
    const before = told;
    const now = await look();
    told = now;
    if (!before) return null;
    const out: string[] = [];
    if (now.on !== before.on) out.push(`Autopilot is ${now.on ? "on" : "off"}`);
    if (now.on && now.waits && now.waits !== before.waits) out.push(now.waits);
    const known = new Set(before.waiting.map((w) => w.job.id));
    const fresh = now.waiting.filter((w) => !known.has(w.job.id));
    if (fresh.length > 0) out.push(`${fresh.length === 1 ? "1 job needs you" : `${fresh.length} jobs need you`}: ${fresh.map((w) => `${w.job.company} (${w.why})`).join(", ")}. Press Enter to see.`);
    const applied = (seen: Seen) => seen.jobs.filter((j) => j.state === "applied");
    const had = new Set(applied(before).map((j) => j.id));
    const sent = applied(now).filter((j) => !had.has(j.id));
    if (sent.length > 0) out.push(`applied: ${sent.map((j) => j.company).join(", ")}`);
    return out.length > 0 ? out.join("\n") : null;
  }

  async function onJob(act: Act, [which, ...rest]: string[]): Promise<string> {
    const { key, command, done } = ON_JOB[act];
    if (which === undefined) return `Which job? ${key} 1, with a number from the screen or a job id.`;
    let job: Job | undefined;
    if (/^\d+$/.test(which)) {
      job = listed[Number(which) - 1]?.job;
      if (!job) return `There is no job ${which} on the screen. Press Enter to see it again.`;
    } else {
      job = listed.find((w) => w.job.id === which)?.job ?? ((await give("list_ledger", { job_id: which }))["jobs"][0] as Job);
    }
    if (command === null) {
      // A posting address comes from a job board: only a web address is handed to the system to open.
      if (!/^https?:\/\//i.test(job.url)) return `${job.id} has no posting address.`;
      await deps.openUrl(job.url);
      return `${done} ${job.url}`;
    }
    const reason = rest.join(" ");
    await give(command, { job_id: job.id, ...(reason ? { reason } : {}) });
    return `${job.company}, ${job.role}: ${done}.`;
  }

  async function autopilot(word: string | undefined): Promise<string> {
    if (word === undefined || !(word in AUTOPILOT)) return "Say /autopilot on, /autopilot practice or /autopilot off.";
    await give("set_autopilot", AUTOPILOT[word as keyof typeof AUTOPILOT]);
    return word === "off" ? "Autopilot is off." : word === "practice" ? "Autopilot practises: it does everything except send." : "Autopilot is on: it sends applications by itself.";
  }

  async function carryOut(input: string): Promise<Answer> {
    const text = input.trim();
    if (text === "") return { text: await screen() };
    const [first = "", ...rest] = words(text);
    const slash = first.startsWith("/");
    const name = slash ? first.slice(1) : (Object.keys(ON_JOB) as Act[]).find((act) => ON_JOB[act].key === first);
    if (name === undefined) return { text: `Type /help to see what you can type.` };
    if (name === "" || name === "help") return { text: HELP };
    if (name === "quit" || name === "exit") return { text: "", quit: true };
    if (name === "status" || name === "needs") return { text: await screen() };
    if (name === "dashboard" || (name === "open" && rest.length === 0)) {
      await deps.openUrl(DASHBOARD);
      return { text: `opened ${DASHBOARD}` };
    }
    if (name in ON_JOB) return { text: await onJob(name as Act, rest) };
    if (name === "autopilot") return { text: await autopilot(rest[0]) };
    const handedOn = HANDED_ON[name];
    if (handedOn !== undefined) {
      // It says its own failures on the terminal it is lent.
      await deps.launch([handedOn, ...rest]);
      return { text: "" };
    }
    if (commandNames().includes(name)) {
      const out: string[] = [];
      await runCoreCli([name, ...rest], deps.core, (l) => out.push(l), (l) => out.push(l), { tty: true });
      return { text: out.join("\n") };
    }
    const meant = nearest(name, [...OWN, ...commandNames()]);
    return { text: `There is no command /${name}.${meant ? ` Did you mean /${meant}?` : " /help lists them."}` };
  }

  return {
    screen,
    news,
    async line(input) {
      try {
        const answer = await carryOut(input);
        // What the user just did is no news to them.
        if (input.trim() !== "") told = await look();
        return answer;
      } catch (error) {
        if (error instanceof Refusal) return { text: error.message };
        throw error;
      }
    },
    complete(partial) {
      if (!partial.startsWith("/") || partial.includes(" ")) return [[], partial];
      const all = [...new Set([...OWN, ...commandNames()])].map((n) => `/${n}`).sort();
      return [all.filter((n) => n.startsWith(partial)), partial];
    },
  };
}
