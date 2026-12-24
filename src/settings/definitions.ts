// Every setting Otium keeps in its settings store: its key, where it sits in the document the
// loaders read, its kind (what the dashboard shows and what is accepted), default, topic and
// whether changing it needs a restart. Owns the list and the value checks of one setting; the
// checks across a whole document stay in the loaders (search.ts, pacing/config.ts, registry.ts).

import { HARNESSES } from "../harnesses/index.ts";
import { CUSTOM_HARNESS, judgeProblem, MODEL_OPTIONS, modelProblem, PROVIDER_CHOICES, ROLE_DEFAULTS, toolsProblem, type ModelAgent, type ModelRole } from "../agents/models.ts";
import { fieldNamed, PERSONAL_FIELDS } from "../profile/personal-fields.ts";
import { SITES } from "../boards/sites.ts";
import { DEFAULT_LIMITS } from "./host-limits.ts";
import { GERMAN_LEVELS } from "../jobs/terms.ts";
import { DEFAULT_PIPELINE_CONFIG, WEEKDAYS } from "../pacing/config.ts";
import { AGENT_KINDS } from "../review/agents.ts";
import type { DocumentName } from "./source.ts";

export type Kind =
  | { type: "terms" }
  | { type: "int"; min?: number; max?: number; nullable?: boolean }
  | { type: "number"; min?: number; max?: number; nullable?: boolean }
  | { type: "bool" }
  | { type: "text"; placeholder?: string }
  | { type: "email"; nullable?: boolean }
  | { type: "choice"; options: readonly string[] }
  | { type: "clock" }
  | { type: "json" };

/** The topics the dashboard groups settings by, in the order it shows them. */
export const TOPICS = [
  "Places and language",
  "Job boards",
  "Company boards",
  "Scoring and selection",
  "Dealbreakers and match",
  "Discovery limits",
  "Autopilot",
  "A run",
  "Caps and pacing",
  "Notifications",
  "Portal accounts",
  "Agent",
  "Model",
  "Tailoring",
  "Mailbox",
] as const;
export type Topic = (typeof TOPICS)[number];

export interface SettingDef {
  /** `search.titles.en`, `pipeline.caps.linkedin.views`, `model.api`: unique, what the CLI and the agent tools say. */
  key: string;
  /** The document of the YAML shape the loaders read, or `env` for a value the launcher gives the services as an environment variable. */
  document: DocumentName | "env";
  /** Where the value sits in its document. Empty for `env`. */
  path: string[];
  /** The environment variable a value of the `env` document is exported as. */
  env?: string;
  kind: Kind;
  default: unknown;
  topic: Topic;
  label: string;
  help: string;
  /** Changing it only reaches what is already running after the stack is restarted. */
  restart?: boolean;
  /** A null value means the key is left out of the document (the loader's own absence), not "no cap". */
  absentWhenNull?: boolean;
  /** Only the terminal changes it: the dashboard's generic routes refuse it (it names a program to run). */
  cliOnly?: boolean;
  /** Reads a value kept or given in an earlier form of this setting as one of today's. */
  upgrade?: (value: unknown) => unknown;
  /** The Keychain secret bound to this value: a new value means the secret was saved for another server and is forgotten. */
  secretOf?: "model-key" | "imap-password" | "mailflare-key";
  /** A problem with the value, given what is set around it; null when fine. Runs after the kind's own check. */
  check?: (value: unknown, get: (key: string) => unknown) => string | null;
}

const doc = (document: DocumentName, path: string, kind: Kind, topic: Topic, label: string, help: string, def: unknown, more: Partial<SettingDef> = {}): SettingDef => ({
  key: `${document}.${path}`,
  document,
  path: path.split("."),
  kind,
  default: def,
  topic,
  label,
  help,
  ...more,
});

const env = (key: string, envName: string, kind: Kind, topic: Topic, label: string, help: string, def: unknown, more: Partial<SettingDef> = {}): SettingDef => ({
  key,
  document: "env",
  path: [],
  env: envName,
  kind,
  default: def,
  topic,
  label,
  help,
  restart: true,
  ...more,
});

const modelRole = (role: ModelRole, label: string, what: string): SettingDef[] => [
  env(`models.${role}`, `AUTOPILOT_ROLE_${role.toUpperCase()}`, { type: "choice", options: PROVIDER_CHOICES }, "Model", label, `${what} A harness (claude, codex, opencode) runs on this computer, on your own subscription. lisa: the endpoint above. local: the local model server below. custom: the program set from the terminal under harness.custom.`, ROLE_DEFAULTS[role], {
    restart: false,
    check: (value, get) => (value === CUSTOM_HARNESS && !String(get("harness.custom.command")) ? "The custom harness has no command yet. Set it from the terminal: otium settings set harness.custom.command <program>." : (toolsProblem(String(value), get) ?? (role === "mail" ? null : judgeProblem(get)))),
  }),
  env(`models.${role}_model`, `AUTOPILOT_ROLE_${role.toUpperCase()}_MODEL`, { type: "text" }, "Model", `${label} model`, "Empty means the harness's own default (sonnet or haiku on claude), the first model of Models on lisa, and the local model on local.", "", {
    restart: false,
    // Letters, digits and . _ : / - [ ] only, so a name can never reach a shell or a program as more than a name.
    check: (value, get) => modelProblem("claude", String(value), "") ?? (role === "mail" ? null : judgeProblem(get)),
  }),
];

const argsProblem = (value: unknown): string | null => (Array.isArray(value) && value.every((a) => typeof a === "string") ? null : "is a list of arguments, each a piece of text.");

const capHelp = (what: string, site: string): string => `The most ${what} on ${site} in any 24 hours. Empty means no cap.`;
const capLabels = { views: ["job pages", "Job pages"], searches: ["search pages", "Search pages"], applications: ["applications", "Applications"] } as const;

const caps: SettingDef[] = SITES.flatMap((site) =>
  (["views", "searches", "applications"] as const).map((what) =>
    doc("pipeline", `caps.${site}.${what}`, { type: "int", min: 0, max: 1000, nullable: true }, "Caps and pacing", `${site}: ${capLabels[what][1].toLowerCase()}`, capHelp(capLabels[what][0], site), DEFAULT_PIPELINE_CONFIG.caps[site][what === "views" ? "view" : what === "searches" ? "search" : "apply"]),
  ),
);

const limits = DEFAULT_LIMITS;
const rate = (field: string, label: string, help: string, kind: Kind, def: unknown): SettingDef => doc("search", `rate_limit.${field}`, kind, "Discovery limits", label, help, def);

export const DEFINITIONS: readonly SettingDef[] = [

  doc("search", "german.max_level", { type: "choice", options: GERMAN_LEVELS }, "Places and language", "Highest German level a posting may ask for", "A posting asking for more is dropped (only when the requirement was read with confidence of at least 0.7).", "native"),

  doc("search", "reading.on", { type: "bool" }, "Job boards", "Search by itself", "While Otium runs, read the Bundesagentur and the company boards into the job list whenever they are due. Off, they are read only by a run and by Search now.", true),
  doc("search", "reading.agency_hours", { type: "int", min: 1, max: 168 }, "Job boards", "Hours between reads of the Bundesagentur", "How long after a read the Bundesagentur is asked again.", 2),
  doc("search", "reading.board_hours", { type: "int", min: 1, max: 720 }, "Job boards", "Hours between reads of a company board", "How long after a read a company board is read again.", 24),
  doc("search", "reading.most_found", { type: "int", min: 0, max: 2000 }, "Company boards", "Companies added by themselves", "An employer whose job fits a saved search has its own board read from then on, up to this many. 0 adds none.", 200),
  doc("search", "list.keep_days", { type: "int", min: 1, max: 90 }, "Job boards", "Days a job stays in the list", "How long a job stays in the job list after a source last had it.", 15),
  doc("search", "job_boards.sites", { type: "terms" }, "Job boards", "Portals the browser reads", `Which of ${SITES.join(", ")} an agent reads in your logged-in browser, under each portal's caps. Automated reading can break a portal's terms and cost you the account there, so none is read until you name it.`, []),
  doc("search", "route_board_jobs", { type: "bool" }, "Job boards", "Follow board jobs to the employer", "Selection follows each top board job to its application form first, so only jobs that can be applied to are tailored.", false),

  doc("search", "sources", { type: "json" }, "Company boards", "Company boards", "The boards read when discovery is not given any: a list of { system, board, company? }.", []),
  doc("search", "bundesagentur.on", { type: "bool" }, "Company boards", "Ask the Bundesagentur", "Ask the Federal Employment Agency's job search for the queries of every saved search in Germany.", true),
  doc("search", "bundesagentur.radius_km", { type: "int", min: 0, max: 200, nullable: true }, "Company boards", "Bundesagentur radius (km)", "How far around each place. Empty uses the service's own.", null, { absentWhenNull: true }),
  doc("search", "bundesagentur.max_pages", { type: "int", min: 1, max: 1000 }, "Company boards", "Bundesagentur pages per search", "Result pages read per search at most.", 2),
  doc("search", "registry.prune_after", { type: "int", min: 1, max: 3650 }, "Company boards", "Give up a board after (days)", "A board not found on this many separate days in a row is no longer read, until you switch it on again.", 3),
  doc("search", "registry.validate_limit", { type: "int", min: 1, max: 100000 }, "Company boards", "Boards validated per call", "Kept so that an older search.yml loads; nothing reads it.", 50),
  doc("companies", "companies", { type: "json" }, "Company boards", "Companies added by hand", "A list of { system, board, company?, note? } read like any registry board.", []),

  ...(
    [
      ["work_permit", "work permit", "Reject a posting tied to a country outside the search area."],
      ["location", "place or relocation", "Reject a posting your profile's work mode or willingness to relocate rules out."],
      ["german", "German level", "Reject a posting that clearly asks for more German than your highest level."],
    ] as const
  ).map(([name, label, help]) => doc("search", `dealbreakers.${name}`, { type: "bool" }, "Dealbreakers and match", `Dealbreaker: ${label}`, help, true)),
  doc("search", "dealbreakers.max_hours", { type: "int", min: 1, max: 80, nullable: true }, "Dealbreakers and match", "Dealbreaker: most weekly hours", "Reject a posting that asks for more hours a week than this. Empty rejects none for its hours.", null, { absentWhenNull: true }),
  doc("search", "match.apply_from", { type: "int", min: 0, max: 100 }, "Dealbreakers and match", "Apply from this match (%)", "The apply band starts here. The band is shown on the job; a weaker match goes on too unless it is skipped.", 80),
  doc("search", "match.ask_from", { type: "int", min: 0, max: 100 }, "Dealbreakers and match", "Ask from this match (%)", "Below this, a job missing more must-haves than you tolerate is skipped at the gate.", 60),
  doc("search", "match.gap_tolerance", { type: "int", min: 0, max: 100 }, "Dealbreakers and match", "Must-haves a job may miss", "A job below the ask band missing more must-haves than this is skipped at the gate.", 2),

  doc("search", "batch_size", { type: "int", min: 1, max: 1000 }, "A run", "Jobs a run", "How many jobs a run selects, tailors and applies to.", 15),
  doc("search", "early_select_score", { type: "number", min: 0, max: 1, nullable: true }, "Scoring and selection", "Choose early at score", "A job scoring at least this is selected as soon as it is scored, while discovery still reads. Empty selects only at the end.", null, { absentWhenNull: true }),
  ...(
    [
      ["portals", "Job portals", 70],
      ["agency", "Agentur für Arbeit", 20],
      ["company_boards", "Company boards", 10],
    ] as const
  ).flatMap(([kind, label, share]) => [
    doc("search", `shares.${kind}`, { type: "int", min: 0, max: 100 }, "Scoring and selection", `Share of the batch: ${label}`, "Each kind of source fills its share of the batch with its best jobs first; slots it cannot fill go to the next best jobs. Only the kinds a run reads count.", share),
    doc("search", `budgets.${kind}`, { type: "int", min: 1, max: 100000, nullable: true }, "Scoring and selection", `Budget a run: ${label}`, "The most fresh postings a run takes from this kind. Empty has no limit.", null, { absentWhenNull: true }),
  ]),
  doc("search", "scoring.weights.must_haves", { type: "number", min: 0, max: 1 }, "Scoring and selection", "Weight: must-haves", "The four weights must add up to 1.", 0.5),
  doc("search", "scoring.weights.role_type", { type: "number", min: 0, max: 1 }, "Scoring and selection", "Weight: kind of role", "The four weights must add up to 1.", 0.25),
  doc("search", "scoring.weights.freshness", { type: "number", min: 0, max: 1 }, "Scoring and selection", "Weight: freshness", "The four weights must add up to 1.", 0.15),
  doc("search", "scoring.weights.angle", { type: "number", min: 0, max: 1 }, "Scoring and selection", "Weight: angle", "The four weights must add up to 1.", 0.1),
  doc("search", "scoring.role_type.match", { type: "number", min: 0, max: 1 }, "Scoring and selection", "Score of a kind of role a search asks for", "What a posting scores as the kind of role when its job type is one a saved search asks for.", 1),
  doc("search", "scoring.role_type.other", { type: "number", min: 0, max: 1 }, "Scoring and selection", "Score of any other kind of role", "What a posting scores when no saved search asks for its job type.", 0.6),
  doc("search", "scoring.must_haves.also_covered", { type: "terms" }, "Scoring and selection", "Skills your CV covers", "Requirements a posting may name that your CV covers beyond the obvious.", []),
  doc("search", "scoring.must_haves.known_terms", { type: "terms" }, "Scoring and selection", "Skills you do not have", "Requirements that count against a posting when it names them.", []),
  doc("search", "scoring.angles.full_at", { type: "number", min: 0.0001 }, "Scoring and selection", "Angle matches for a full score", "", 6),
  doc("search", "scoring.angles.keywords", { type: "json" }, "Scoring and selection", "Angles", "A map from an angle's name to the words that show it.", {}),
  doc("search", "dedupe.title_similarity", { type: "number", min: 0, max: 1 }, "Scoring and selection", "Title similarity for duplicates", "Two postings of one company with titles at least this alike are one job.", 0.75),

  doc("search", "discovery_budget_minutes", { type: "number", min: 0.001, max: 10080 }, "Discovery limits", "Reading time (minutes)", "How long a discovery read may take; sources not read by then carry over to the next run. While portals are still being read and fewer postings than the jobs a run wants pass, they get up to three times this.", 75),
  rate("concurrency", "Requests at once per host", "", { type: "int", min: 1, max: 1000 }, limits.concurrency),
  rate("requests_per_second", "Requests a second per host", "", { type: "number", min: 0.001, max: 1000 }, limits.requestsPerSecond),
  rate("max_attempts", "Attempts per request", "", { type: "int", min: 1, max: 100 }, limits.maxAttempts),
  rate("base_delay_ms", "First retry delay (ms)", "", { type: "int", min: 0, max: 3600000 }, limits.baseDelayMs),
  rate("max_delay_ms", "Longest retry delay (ms)", "", { type: "int", min: 0, max: 3600000 }, limits.maxDelayMs),
  rate("timeout_ms", "Request timeout (ms)", "", { type: "int", min: 1, max: 3600000 }, limits.timeoutMs),
  rate("parallel_boards", "Boards read at once", "Boards on different hosts are read at once; boards sharing a host are read in turn.", { type: "int", min: 1, max: 1000 }, 4),
  rate("details_max_age_days", "Reuse a detail for (days)", "How long a SmartRecruiters or Workday detail is reused before it is read again.", { type: "number", min: 0, max: 3650 }, 7),

  doc("pipeline", "max_rounds", { type: "int", min: 1, max: 1000 }, "A run", "Search rounds", "Discovery rounds a run may have: once applying drains a round, the next reads the boards again.", DEFAULT_PIPELINE_CONFIG.maxRounds),
  doc("pipeline", "timezone", { type: "text", placeholder: "Europe/Berlin" }, "A run", "Time zone", "The time zone clock times (a daily start, quiet hours) are read in.", DEFAULT_PIPELINE_CONFIG.timezone),

  doc("pipeline", "autopilot.daily", { type: "int", min: 1, max: 100 }, "Autopilot", "Applications a day", "The most applications Autopilot sends in any 24 hours. What you ask for by hand does not count.", DEFAULT_PIPELINE_CONFIG.autopilot.daily),
  doc("pipeline", "autopilot.at_a_time", { type: "int", min: 1, max: 10 }, "Autopilot", "Jobs worked on side by side", "How many jobs are written for and applied to at the same time; the next best is taken when one is done.", DEFAULT_PIPELINE_CONFIG.autopilot.atATime),
  doc("pipeline", "autopilot.min_score", { type: "number", min: 0, max: 1 }, "Autopilot", "Lowest score", "Jobs that score below this, from 0 to 1, are never applied to by themselves.", DEFAULT_PIPELINE_CONFIG.autopilot.minScore),
  doc("pipeline", "autopilot.days", { type: "terms" }, "Autopilot", "Days", `The days applications go out on: ${WEEKDAYS.join(", ")}. Jobs are found every day.`, DEFAULT_PIPELINE_CONFIG.autopilot.days, {
    check: (value) => {
      const unknown = (value as string[]).filter((day) => !(WEEKDAYS as readonly string[]).includes(day));
      return unknown.length === 0 ? null : `${unknown.join(", ")}: not a day. Use ${WEEKDAYS.join(", ")}.`;
    },
  }),
  doc("pipeline", "autopilot.evening_hour", { type: "int", min: 0, max: 23 }, "Autopilot", "Hand over unused shares at (hour)", "From this hour in your time zone, what a saved search's daily share has not used goes to the other searches.", DEFAULT_PIPELINE_CONFIG.autopilot.eveningHour),

  doc("pipeline", "unconfirmed.recheck_minutes", { type: "int", min: 5, max: 30 }, "A run", "Look for an unconfirmed job's mail every (minutes)", "A job whose Submit was clicked but nothing proves yet: how often the mailbox is read for its confirmation, at most every 30 minutes as for all mail.", DEFAULT_PIPELINE_CONFIG.unconfirmed.recheckMinutes),
  doc("pipeline", "unconfirmed.window_hours", { type: "int", min: 1, max: 336 }, "A run", "Wait for a confirmation (hours)", "How long an unconfirmed job waits for its confirmation mail before it goes to you.", DEFAULT_PIPELINE_CONFIG.unconfirmed.windowHours),
  doc("pipeline", "tracker.follow_up_days", { type: "int", min: 1, max: 365 }, "A run", "Follow up after (days)", "An application with no reply and no follow-up date asks for one after this many days.", DEFAULT_PIPELINE_CONFIG.followUpDays),
  env("health.mail_quiet_hours", "AUTOPILOT_HEALTH_MAIL_QUIET_HOURS", { type: "int", min: 1, max: 2160 }, "A run", "Quiet mailbox warning (hours)", "The health check warns when no mail reached the portal account address, or the reserve, for this long. Mail is only listed, never opened.", 168, { restart: false }),
  env("health.stuck_hours", "AUTOPILOT_HEALTH_STUCK_HOURS", { type: "int", min: 1, max: 720 }, "A run", "Stopped run warning (hours)", "The health check warns when a run has been stopped this long with jobs left between open check and Submit.", 12, { restart: false }),

  ...caps,
  doc("pipeline", "pacing.min_gap_seconds", { type: "int", min: 0, max: 3600 }, "Caps and pacing", "Shortest pause (seconds)", "After an action on a site the next waits a random gap between the shortest and the longest.", DEFAULT_PIPELINE_CONFIG.minGapSeconds),
  doc("pipeline", "pacing.max_gap_seconds", { type: "int", min: 0, max: 3600 }, "Caps and pacing", "Longest pause (seconds)", "Not less than the shortest.", DEFAULT_PIPELINE_CONFIG.maxGapSeconds),

  doc("pipeline", "notifications.silent", { type: "bool" }, "Notifications", "Silent", "Nothing notifies you until you turn this off; what happened is told once afterwards.", false),
  doc("pipeline", "notifications.quiet_hours.enabled", { type: "bool" }, "Notifications", "Quiet hours", "Stay silent between two clock times every day.", false),
  doc("pipeline", "notifications.quiet_hours.start", { type: "clock" }, "Notifications", "Quiet hours from", "HH:MM in your time zone; the hours may wrap past midnight.", "23:00"),
  doc("pipeline", "notifications.quiet_hours.end", { type: "clock" }, "Notifications", "Quiet hours until", "HH:MM; must differ from the start.", "08:00"),

  doc("pipeline", "accounts.address", { type: "email" }, "Portal accounts", "Address for portal accounts", "In the mailbox the pipeline reads, for example you+jobs@gmail.com. Empty makes no accounts.", ""),
  doc("pipeline", "research.pages", { type: "int", min: 0, max: 100 }, "Agent", "Pages read for a company brief", "Pages the agent may open while tailoring one job. When they are used up the letter is written from what was recorded.", 8),
  doc("pipeline", "research.minutes", { type: "number", min: 0, max: 120 }, "Agent", "Minutes spent on a company brief", "Minutes from the first page opened while tailoring one job; after them no further page is opened.", 5),
  doc("pipeline", "personal.withheld", { type: "terms" }, "Agent", "Personal fields kept for you", "Personal fields (for example date_of_birth) the agent never gets, even when a form requires them: the job waits for you instead. Empty gives every field the profile holds.", [], {
    check: (value) => {
      const unknown = (value as string[]).filter((entry) => !fieldNamed(entry));
      return unknown.length === 0 ? null : `${unknown.join(", ")}: not a personal field. Use one of ${PERSONAL_FIELDS.join(", ")}.`;
    },
  }),
  doc("pipeline", "accounts.reserve", { type: "email", nullable: true }, "Portal accounts", "Reserve address", "For a portal that blocks the first. Empty has none.", null),

  env("agent.kind", "AUTOPILOT_AGENT", { type: "choice", options: AGENT_KINDS }, "Agent", "Agent", "The agent `otium init` set up and `otium doctor` checks.", "hermes", { restart: false }),
  env("agent.model", "AUTOPILOT_AGENT_MODEL", { type: "text" }, "Agent", "Agent model", "For Claude Code or Codex; empty is the agent's own default.", "", {
    restart: false,
    check: (value, get) => (isModelAgent(get("agent.kind")) ? modelProblem(get("agent.kind") as ModelAgent, String(value), "") : null),
  }),
  env("agent.effort", "AUTOPILOT_AGENT_EFFORT", { type: "text" }, "Agent", "Agent effort", "For Claude Code or Codex; empty is the agent's own default.", "", {
    restart: false,
    check: (value, get) => (isModelAgent(get("agent.kind")) ? modelProblem(get("agent.kind") as ModelAgent, "", String(value)) : value === "" ? null : `${String(get("agent.kind"))} takes its effort from its own settings.`),
  }),
  env("agent.command", "AUTOPILOT_AGENT_COMMAND", { type: "text" }, "Agent", "Agent command", "The command the agent starts with, when not on the usual path.", "", { restart: false, cliOnly: true }),

  env("agent.start", "AUTOPILOT_AGENT_START", { type: "choice", options: ["none", ...HARNESSES.filter((h) => h.run).map((h) => h.id), "hermes"] }, "Agent", "Agent the dashboard starts", "Started by the Start buttons, and by the service when work waits and no agent asks for it. None means you start the agent yourself.", "none", { restart: false }),
  env("agent.wake_minutes", "AUTOPILOT_AGENT_WAKE_MINUTES", { type: "int", min: 0, max: 1440 }, "Agent", "Start the agent after (minutes)", "While a run is open or Autopilot works and a task waits, the service starts the agent above once no agent has asked for work for this long. 0 never starts one.", 3, { restart: false }),
  env("agent.cooldown_minutes", "AUTOPILOT_AGENT_COOLDOWN_MINUTES", { type: "int", min: 1, max: 1440 }, "Agent", "Wait between starts (minutes)", "After the agent is started, the service waits this long before it starts one again.", 10, { restart: false }),

  env("model.api", "AUTOPILOT_MODEL_API", { type: "text", placeholder: "https://openrouter.ai/api/v1" }, "Model", "Endpoint", "An OpenAI-compatible endpoint. The key is in the Keychain.", "", { secretOf: "model-key", check: (v) => httpUrl(v, false) }),
  env("model.models", "AUTOPILOT_MODEL_MODELS", { type: "terms" }, "Model", "Models", "Tried in this order.", []),
  env("model.vision_models", "AUTOPILOT_MODEL_VISION_MODELS", { type: "terms" }, "Model", "Vision models", "Models that read screenshots, tried in this order.", []),

  ...modelRole("writer", "Writer", "Writes each CV and cover letter."),
  ...modelRole("judge", "Judge", "Checks each claim the writer made against its facts, so a small model is enough. It must not be the writer's model."),
  ...modelRole("mail", "Mail reader", "Reads a confirmation mail when more than one could be the one."),
  env("models.allow_tool_harnesses", "AUTOPILOT_ALLOW_TOOL_HARNESSES", { type: "bool" }, "Model", "Allow harnesses that can use tools", "Codex, OpenCode and the custom harness can run commands and edit files while they answer a prompt, and a job posting is part of what they read. Off, a role can use only a harness that cannot (Claude Code, which gets no tools). On, you accept that a posting could make them act on this computer.", false, { restart: false }),
  env("harness.custom.command", "AUTOPILOT_CUSTOM_COMMAND", { type: "text" }, "Model", "Custom harness program", "A program that reads a prompt and prints an answer, for a role set to custom. Changed from the terminal only: it names a program to run.", "", { restart: false, cliOnly: true }),
  env("harness.custom.args", "AUTOPILOT_CUSTOM_ARGS", { type: "json" }, "Model", "Custom harness arguments", "The arguments the program is started with, as a list. {model} is replaced by the role's model name. No shell is involved: each entry is one argument.", [], { restart: false, cliOnly: true, check: argsProblem }),
  env("harness.custom.input", "AUTOPILOT_CUSTOM_INPUT", { type: "choice", options: ["stdin", "arg"] }, "Model", "Custom harness input", "Where the prompt goes: on the program's input, or as its last argument.", "stdin", { restart: false, cliOnly: true }),
  env("models.local_api", "AUTOPILOT_LOCAL_API", { type: "text", placeholder: "http://localhost:11434/v1" }, "Model", "Local model server", "An OpenAI-compatible server on this computer, such as Ollama or LM Studio. Needs no key.", "", { restart: false, check: (v) => httpUrl(v, false) }),
  env("models.local_model", "AUTOPILOT_LOCAL_MODEL", { type: "text" }, "Model", "Local model", "The model name the local server is asked for.", "", { restart: false, check: (v) => modelProblem("claude", String(v), "") }),

  env("mail.provider", "AUTOPILOT_MAIL", { type: "choice", options: ["", "imap", "mailflare", "none"] }, "Mailbox", "Mailbox", "Empty chooses IMAP when its host is set, else Mailflare.", ""),
  env("mail.imap_host", "AUTOPILOT_IMAP_HOST", { type: "text" }, "Mailbox", "IMAP host", "The password is in the Keychain.", "", { secretOf: "imap-password" }),
  env("mail.imap_user", "AUTOPILOT_IMAP_USER", { type: "text" }, "Mailbox", "IMAP user", "", "", { secretOf: "imap-password" }),
  env("mail.imap_port", "AUTOPILOT_IMAP_PORT", { type: "int", min: 1, max: 65535 }, "Mailbox", "IMAP port", "", 993, { secretOf: "imap-password" }),
  env("mail.mailflare_url", "MAILFLARE_MCP_URL", { type: "text" }, "Mailbox", "Mailflare address", "The key is in the Keychain.", "", { secretOf: "mailflare-key", check: (v) => httpUrl(v, true) }),
];

const BY_KEY = new Map(DEFINITIONS.map((d) => [d.key, d]));

/** The definition of `key`, or undefined for a key that is no setting. */
export function definition(key: string): SettingDef | undefined {
  return BY_KEY.get(key);
}

/** An empty value, or an http(s) address (https only when `https`). */
function httpUrl(value: unknown, https: boolean): string | null {
  if (value === "") return null;
  try {
    const u = new URL(String(value));
    return (https ? u.protocol === "https:" : u.protocol === "http:" || u.protocol === "https:") ? null : `is a ${https ? "https://" : "http:// or https://"} address.`;
  } catch {
    return "is not a valid address.";
  }
}

function isModelAgent(kind: unknown): boolean {
  return typeof kind === "string" && kind in MODEL_OPTIONS;
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The value as it is stored, or the reason it is no value of this setting's kind. */
export function normalise(def: SettingDef, value: unknown): { ok: true; value: unknown } | { ok: false; message: string } {
  const bad = (message: string) => ({ ok: false as const, message });
  const k = def.kind;
  switch (k.type) {
    case "terms": {
      if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) return bad("is a list of text.");
      return { ok: true, value: [...new Set((value as string[]).map((v) => v.trim()).filter(Boolean))] };
    }
    case "int":
    case "number": {
      if (value === null && k.nullable) return { ok: true, value: null };
      if (typeof value !== "number" || !Number.isFinite(value) || (k.type === "int" && !Number.isInteger(value))) return bad(`is ${k.type === "int" ? "a whole number" : "a number"}${k.nullable ? " or empty" : ""}.`);
      if ((k.min !== undefined && value < k.min) || (k.max !== undefined && value > k.max)) return bad(`is ${k.type === "int" ? "a whole number" : "a number"} from ${k.min ?? "any"} to ${k.max ?? "any"}${k.nullable ? ", or empty" : ""}.`);
      return { ok: true, value };
    }
    case "bool":
      return typeof value === "boolean" ? { ok: true, value } : bad("is on or off.");
    case "text":
      if (typeof value !== "string") return bad("is text.");
      return /[\x00-\x1f\x7f]/.test(value.trim()) ? bad("cannot contain line breaks or control characters.") : { ok: true, value: value.trim() };
    case "email": {
      if (value === null && k.nullable) return { ok: true, value: null };
      if (typeof value !== "string" || !(value.trim() === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))) return bad("is an email address, or empty.");
      return { ok: true, value: value.trim() === "" && k.nullable ? null : value.trim() };
    }
    case "choice":
      return typeof value === "string" && k.options.includes(value) ? { ok: true, value } : bad(`is one of ${k.options.map((o) => o || "(empty)").join(", ")}.`);
    case "clock":
      return typeof value === "string" && CLOCK.test(value) ? { ok: true, value } : bad('is a time as "HH:MM".');
    case "json":
      return value !== undefined ? { ok: true, value } : bad("needs a value.");
  }
}
