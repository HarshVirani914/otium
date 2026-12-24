// What a test playing the applying agent needs: a browser that shows whatever page the test
// puts in it (HTML for the proof check, a snapshot for page reading), and runs taken as far as tailored or staged jobs through commands alone.

import { cpSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";


import type { PageBrowser } from "../src/core/places.ts";
import type { Core } from "../src/core/core.ts";
import { Settings } from "../src/settings/store.ts";
import { FRONT_MATTER, tailoringCore, type TaskKit } from "./core-tasks-kit.ts";

export const LIBRARY = new URL("./fixtures/resumes/library", import.meta.url).pathname;
export const FAKE_CV = new URL("./fixtures/fake-cv.mjs", import.meta.url).pathname;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64");

export interface FakeBrowser extends PageBrowser {
  /** The page the browser shows from now on: its HTML, and its accessibility snapshot as browser_snapshot's YAML. */
  show(url: string, html?: string, tree?: string, frames?: string[]): void;
  /** The agent session the page is in; null until a test names one. */
  session: string | null;
}

export function fakeBrowser(): FakeBrowser {
  let page = { url: "about:blank", html: "", tree: "", frames: [] as string[] };
  return {
    show: (url, html = "<html></html>", tree = "- generic [ref=e1]", frames = []) => void (page = { url, html, tree, frames }),
    async callTool(name, args) {
      if (name === "browser_take_screenshot") return { isError: false, text: "", images: [PNG] };
      if (name === "browser_run_code_unsafe" && String(args["code"]).includes("AUTOPILOT_FRAME_URLS_")) {
        return { isError: false, text: `AUTOPILOT_FRAME_URLS_${Buffer.from(JSON.stringify(page.frames)).toString("base64")}`, images: [] };
      }
      if (name === "browser_snapshot") return { isError: false, text: `### Page\n- Page URL: ${page.url}\n### Snapshot\n\`\`\`yaml\n${page.tree}\n\`\`\``, images: [] };
      return { isError: false, text: `AUTOPILOT_PAGE_${Buffer.from(JSON.stringify(page)).toString("base64")}`, images: [] };
    },
    scrub: async (text) => text,
    currentTab: () => (page.url === "about:blank" ? null : { url: page.url, title: "Application" }),
    session: null,
    currentSession(): string | null {
      return this.session;
    },
  };
}

/** Sends the click on the cleared Submit control (ref e1) as the browser proxy would: recorded before it reaches the browser. */
export function clickSubmit(core: Pick<Core, "submitClick">, url: string | null = null): void {
  const refused = core.submitClick("browser_click", { target: "e1", element: "Submit application" }, { url, label: "Submit application", signIn: false });
  if (refused !== null) throw new Error(refused);
}

/** The confirmation page of the application at `applyUrl`, by the Greenhouse runbook's rule. */
export const confirmationOf = (applyUrl: string): string => `${new URL(applyUrl).origin}/confirmation`;

export function setSetting(data: string, key: string, value: unknown): void {
  const settings = Settings.open(data);
  settings.set(key, value, "test");
  settings.close();
}

/** Makes a user data directory ready to tailor and stage: the library and real PDFs, which staging merges. */
export async function readyToStage(data: string): Promise<void> {
  cpSync(LIBRARY, join(data, "library"), { recursive: true });
}

/** Does the next tailoring task, with nothing the gate would hold; returns its job. */
export async function tailorNext(give: TaskKit["give"], musts = ["Python experience"]): Promise<string> {
  const task = (await give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => give(command, { task_id: task.id, ...input });
  await on("record_job_posting", { front_matter: { ...FRONT_MATTER, must_haves: musts } });
  await on("run_cv", { command: "fit" });
  await on("record_fit", { judgements: [], verdict: "apply", reason: "fits" });
  await on("build_application");
  await on("report_task", { outcome: "done" });
  return task.jobId as string;
}

/** A core whose first job is tailored and staged without asking, with a browser for the applying agent. */
export async function applyingCore(t: TestContext, options: { batch?: number; practice?: boolean; /** A browser in place of the fake one, such as the real proxy. */ browser?: PageBrowser } = {}) {
  const browser = fakeBrowser();
  const kit = await tailoringCore(t, { batch: options.batch ?? 1, practice: options.practice ?? false, env: { AUTOPILOT_CV_SCRIPT: FAKE_CV }, browser: options.browser ?? browser });
  await readyToStage(kit.data);
  const jobId = await tailorNext(kit.give);
  await kit.settle(jobId, "staged");
  return { ...kit, browser, jobId };
}
