// What a harness definition says: the one place a coding-agent program is described, so that adding
// a harness is adding a file. It owns the shape only; finding the program and running it is
// model-call.ts, and what a harness is allowed to do for a role is the role's setting.

type Env = Record<string, string | undefined>;

/** Where a harness and the service are, from the environment. */
export type Target = { harness: string; command: string; home: string; env: Env; dataDir: string; urls: { core: string; browser: string } };

/** What an install or a removal did: where, which of the harness's own commands ran, and what the user still has to do. */
export type Installed = { harness: string; folder: string; steps: string[]; notes: string[] };

/** Otium's plugin in a harness, put in and taken out with the harness's own commands only. */
export type PluginCapability = {
  /** Installs, replacing an earlier install; refused when a command of the harness fails or a file of the user's is in the way. */
  install(t: Target): Promise<Installed>;
  /** Takes out what `install` put in and nothing else; `keepSkills` leaves the shared skills folder to another harness that uses it. */
  remove(t: Target, keepSkills: boolean): Promise<Installed>;
  /** Whether what `install` leaves on disk is still there. */
  present(home: string, dataDir: string): boolean;
  /** The install copies the skills into the folder every such harness shares, so a removal keeps them while another still uses them. */
  sharesSkills: boolean;
  /** Asks the harness whether the plugin connects; absent when it cannot be asked (it connects when it starts). */
  connects?(t: Target): Promise<{ connects: boolean | null; said: string }>;
  /** MCP server names in the harness's own config that look like a browser tool, which the user's own config holds. */
  ownServers?(home: string): string[];
  /** A line shown beside the harness in the agents list. */
  note?: string;
};

/** Starting a harness headless to work a run. */
export type RunCapability = {
  /** The command line, program first, that starts it with this prompt, naming no model. */
  commandLine(t: Target, prompt: string): string[];
};

/** Where a harness keeps its config, for the detection of what is installed and connected (`otium init`, the agents page). */
export type DetectInfo = {
  /** The environment variable that moves its config folder, and the default under the home folder. */
  configEnv: string | null;
  configDefault: string[];
  /** Files in the config folder whose presence means signed in (contents never read). */
  loginFiles: string[];
  /** Files in the config folder that name Otium's server when it is connected. */
  mcpFiles: string[];
};

/** How to ask a harness for one answer to one prompt. */
export type PromptCapability = {
  /** The arguments before the prompt, for the model named (empty when the setting names none). `file` is where the answer is written when `answer` is `file`. */
  args(model: string, file: string): string[];
  /** Where the prompt goes: on its input, or as the last argument. */
  input: "stdin" | "arg";
  /** Where the answer is read from: what the program prints, or the file named in `args`. */
  answer: "stdout" | "file";
  /** `none`: it cannot use tools while answering. `sandboxed`: it can, inside a sandbox it is given, in an empty folder. `open`: it can, and nothing but the empty folder limits it. `unknown`: nothing is known of it. Anything but `none` needs `models.allow_tool_harnesses`. */
  tools: "none" | "sandboxed" | "open" | "unknown";
  /** What its output says when it is not signed in, and when it refuses for a limit or a model it lacks. */
  signedOut: RegExp;
  refused: RegExp;
  /** The command the user runs to sign in, as the failure tells them. */
  signIn: string;
  /** Which line of its output names a failure: the first or the last. */
  failureLine: "first" | "last";
  /** The model a role gets when the settings name none; absent means the harness's own default. */
  defaultModel?: Partial<Record<"writer" | "judge" | "mail", string>>;
};

export type HarnessDefinition = {
  /** What the settings and commands call it: lower case, no spaces. */
  id: string;
  label: string;
  /** The program names looked for, in order; `AUTOPILOT_<ID>_COMMAND` names one outright. */
  commands: string[];
  /** Environment variable names the program is given although they look like secrets (its own sign-in); every other secret-looking variable is withheld. */
  keepEnv?: string[];
  /** Present when the harness can answer a prompt; a harness without it cannot be chosen for a model role. */
  prompt?: PromptCapability;
  /** Present when Otium's plugin can be installed into it. */
  plugin?: PluginCapability;
  /** Present when Otium can start it headless for a run, now or on a schedule. */
  run?: RunCapability;
  detect?: DetectInfo;
};
