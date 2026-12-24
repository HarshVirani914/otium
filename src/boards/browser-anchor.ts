// Keeps one idle session on the agent's browser while anything needs its tabs. Playwright MCP closes
// the whole browser when its last session ends, so without this the tabs left for the user (a
// half-filled form, a login) were lost the moment the agent stopped. Work opens the browser; a
// waiting tab only holds one that is open already, since a tab does not survive its browser and
// a new window would show the user nothing. It opens no page and reads none.

import { PlaywrightTabs } from "./tabs.ts";

/** Often enough to take hold of a browser that a click in the dashboard opened, before that click's own session ends. */
const POLL_MS = 1_000;
/** How often the session is tried while work goes on, which notices one the browser dropped. */
const TRY_MS = 15_000;

export interface BrowserNeeds {
  /** An agent has, or can take, work in the browser. */
  running: () => boolean;
  /** A tab is left for the user. */
  waiting: () => boolean;
  /** The browser is open now; must not open it. */
  up: () => boolean;
}

export class BrowserAnchor {
  readonly #tabs: PlaywrightTabs;
  readonly #needs: BrowserNeeds;
  #timer: NodeJS.Timeout | null = null;
  #checking = false;
  #open = false;
  #triedAt = 0;

  constructor(upstream: string, needs: BrowserNeeds) {
    this.#tabs = new PlaywrightTabs(upstream);
    this.#needs = needs;
  }

  /** Starts watching. */
  start(): void {
    void this.#tick();
    this.#timer = setInterval(() => void this.#tick(), POLL_MS);
    this.#timer.unref();
  }

  /** One check at a time: opening a browser takes longer than a poll. */
  async #tick(): Promise<void> {
    if (this.#checking || (this.#needs.running() && Date.now() - this.#triedAt < TRY_MS)) return;
    this.#checking = true;
    try {
      await this.check();
    } finally {
      this.#checking = false;
    }
  }

  /** Brings the session in line with what is needed; a browser that does not answer is tried again later. */
  async check(): Promise<void> {
    if (this.#needs.running() || (this.#needs.waiting() && this.#needs.up())) {
      // Asking for the tabs opens a closed browser, so without work it is asked once, to take hold.
      if (this.#open && !this.#needs.running()) return;
      this.#triedAt = Date.now();
      await this.#tabs.list().then(() => (this.#open = true), () => (this.#open = false));
    } else if (this.#open) {
      this.#open = false;
      await this.#tabs.close();
    }
  }

  /** Stops watching and ends the session. */
  async stop(): Promise<void> {
    if (this.#timer) clearInterval(this.#timer);
    await this.#tabs.close();
  }
}
