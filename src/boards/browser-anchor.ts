// Keeps one idle session open on the agent's browser while anything may need its tabs. Playwright
// MCP closes the whole browser when its last session ends, so without this the tabs left for the
// user (a half-filled form, a login) were lost the moment the agent stopped, and a tab opened
// from the dashboard closed as its own short session ended. It opens no page and reads none.

import { PlaywrightTabs } from "../review/tabs.ts";

const POLL_MS = 15_000;

export class BrowserAnchor {
  readonly #tabs: PlaywrightTabs;
  readonly #wanted: () => boolean;
  #timer: NodeJS.Timeout | null = null;
  #open = false;

  /** `wanted` says whether the browser must stay up now: a run is going, or a tab waits for the user. */
  constructor(upstream: string, wanted: () => boolean) {
    this.#tabs = new PlaywrightTabs(upstream);
    this.#wanted = wanted;
  }

  /** Starts watching; the session is opened while the browser is wanted and closed when it is not. */
  start(): void {
    void this.check();
    this.#timer = setInterval(() => void this.check(), POLL_MS);
    this.#timer.unref();
  }

  /** Brings the session in line with `wanted`; a browser that does not answer is tried again on the next tick. */
  async check(): Promise<void> {
    if (this.#wanted()) {
      // A list is the lightest call; it also notices a session the browser dropped, and opens a new one.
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
