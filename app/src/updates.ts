// Whether a newer Otium is out, and the update a click starts: services down, `otium update`, services
// up again. Owns when that may begin and what is said about it; the update itself is `otium update`.

import type { Keeper } from "./keeper.ts";

/** What `otium update --check` prints. */
export interface Newer {
  /** `unknown`: it could not be found out, as without a connection. */
  kind: "newer" | "current" | "unknown";
  /** The newer version when there is one, else the one here; null when that is not known. */
  version: string | null;
  /** What the newer version changes, newest first. */
  changes: string[];
  /** Why an update would not go through, for the user to settle first. */
  blocked: string | null;
}

export interface UpdateState extends Newer {
  /** When it was last found out; null before that. */
  checkedAt: number | null;
  /** Why the last update did not go through. */
  problem: string | null;
}

interface UpdatesOptions {
  look: () => Promise<Newer>;
  keeper: Pick<Keeper, "update">;
  now: () => number;
  changed?: () => void;
}

export class Updates {
  state: UpdateState = { kind: "unknown", version: null, changes: [], blocked: null, checkedAt: null, problem: null };
  readonly #o: UpdatesOptions;
  #running = false;

  constructor(options: UpdatesOptions) {
    this.#o = options;
  }

  /** Finds out whether there is a newer version; true when that worked. Without a connection what was known stays. */
  async look(): Promise<boolean> {
    if (this.#running) return false;
    return this.#look();
  }

  async #look(): Promise<boolean> {
    const found = await this.#o.look();
    if (found.kind === "unknown" && found.blocked === null) return false;
    this.#set({ ...found, checkedAt: this.#o.now(), problem: null });
    return true;
  }

  /** Updates, when there is something to update to and nothing in its way. The services are stopped only then. */
  async run(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    try {
      await this.#update();
    } finally {
      this.#running = false;
    }
  }

  async #update(): Promise<void> {
    if (!(await this.#look())) return this.#set({ ...this.state, problem: "Otium could not reach GitHub, where new versions come from. Nothing was changed." });
    if (this.state.kind !== "newer" || this.state.blocked !== null) return;
    const problem = await this.#o.keeper.update();
    this.#set(problem === null ? { ...this.state, kind: "current", changes: [] } : { ...this.state, problem });
  }

  #set(state: UpdateState): void {
    this.state = state;
    this.#o.changed?.();
  }
}
