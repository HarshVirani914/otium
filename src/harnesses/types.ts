// What a harness definition says: the one place a coding-agent program is described, so that adding
// a harness is adding a file. It owns the shape only; finding the program and running it is
// model-call.ts, and what a harness is allowed to do for a role is the role's setting.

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
};
