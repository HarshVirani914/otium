// What is read of the page open in the agent's browser, and whether it belongs to a job. Owns
// the capture scripts (the top document with its shadow roots, and every frame), the read of
// its accessibility snapshot and the host rule; it knows nothing of runs or job states.

import { readPage as readSnapshot, snapshotTree, type PageNode } from "../accounts/page.ts";
import { ApplyingError, coversHost, type Runbook } from "./runbook.ts";

/** The browser as the proof of a submission needs it. */
export interface PageBrowser {
  callTool(name: string, args: Record<string, unknown>, options?: { redact?: boolean }): Promise<{ isError: boolean; text: string; images: string[] }>;
  scrub(text: string): Promise<string>;
  /** The page the agent's browser showed last, or null when none is known; read at once, from what the proxy last saw. */
  currentTab?(): { url: string; title: string } | null;
  /** The agent session the page is read in; null when none is open. */
  currentSession?(): string | null;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Decodes a base64 PNG (a data URL is fine); throws ApplyingError when it is not a PNG. */
export function decodePng(base64: string): Buffer {
  const data = Buffer.from(base64.replace(/^data:image\/png;base64,/, ""), "base64");
  if (data.length < PNG_MAGIC.length || !data.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    throw new ApplyingError("The screenshot is not a base64 PNG.");
  }
  return data;
}

// Run in the page: its URL and HTML. The answer is base64 so no JSON escaping can break
// it on the way back; it is decoded and redacted here, not in the proxy.
// outerHTML stops at a shadow root, so a form built from web components is serialized with its roots.
const CAPTURE = `() => {
  const roots = [];
  const walk = (node) => { for (const e of node.querySelectorAll("*")) if (e.shadowRoot) { roots.push(e.shadowRoot); walk(e.shadowRoot); } };
  walk(document);
  const top = document.documentElement;
  const open = top.outerHTML.slice(0, top.outerHTML.indexOf(">") + 1);
  const info = { url: String(location.href), html: roots.length ? open + top.getHTML({ shadowRoots: roots }) + "</html>" : top.outerHTML };
  return "AUTOPILOT_PAGE_" + btoa(unescape(encodeURIComponent(JSON.stringify(info))));
}`;

// Run by Playwright itself, not in the page: a script in the page cannot read a frame from
// another site (an embedded Greenhouse form), Playwright's own frame list can.
const CAPTURE_FRAMES = `async (page) => {
  const frames = [];
  for (const frame of page.frames()) {
    if (frame === page.mainFrame() || frame.isDetached()) continue;
    try { frames.push({ url: frame.url(), html: await frame.content() }); } catch {}
  }
  return "AUTOPILOT_FRAMES_" + Buffer.from(JSON.stringify(frames.slice(0, 20)), "utf8").toString("base64");
}`;

// The addresses of the page's frames, read by Playwright as above; no HTML, so it stays small.
const CAPTURE_FRAME_URLS = `async (page) => {
  const urls = page.frames().filter((f) => f !== page.mainFrame() && !f.isDetached()).map((f) => f.url());
  return "AUTOPILOT_FRAME_URLS_" + Buffer.from(JSON.stringify(urls.slice(0, 20)), "utf8").toString("base64");
}`;

/** What page reading sees of the page open in the agent's browser: its address, accessibility snapshot and frames. */
export interface PageRead {
  url: string;
  /** The snapshot tree, frames' content included where Playwright could read it. */
  tree: PageNode[];
  /** Every frame's address: a frame from another site may show in the tree empty. */
  frames: string[];
}

/** Reads the page open in the browser as its accessibility snapshot, with the vault's passwords replaced; throws ApplyingError when it cannot. */
export async function readOpenPage(browser: PageBrowser): Promise<PageRead> {
  const res = await browser.callTool("browser_snapshot", {});
  const page = res.isError ? null : readSnapshot(res.text);
  if (!page?.url) throw new ApplyingError("Cannot read the page open in the browser.");
  let frames: string[] = [];
  try {
    const listed = await browser.callTool("browser_run_code_unsafe", { code: CAPTURE_FRAME_URLS }, { redact: false });
    const encoded = /AUTOPILOT_FRAME_URLS_([A-Za-z0-9+/=]+)/.exec(listed.text)?.[1];
    const list = !listed.isError && encoded ? (JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as unknown) : [];
    if (Array.isArray(list)) for (const url of list) if (typeof url === "string") frames.push(await browser.scrub(url));
  } catch {
    frames = [];
  }
  return { url: page.url, tree: snapshotTree(page.tree), frames };
}

/** One frame of a page: its address and HTML. */
export interface Frame {
  url: string;
  html: string;
}

/** A page as read: the top document and every frame in it. */
export interface Captured extends Frame {
  frames: Frame[];
}

/** The URL and HTML of the page open in the agent's browser and of its frames, with the vault's passwords replaced. */
export async function capturePage(browser: PageBrowser): Promise<Captured> {
  const res = await browser.callTool("browser_evaluate", { function: CAPTURE }, { redact: false });
  const encoded = /AUTOPILOT_PAGE_([A-Za-z0-9+/=]+)/.exec(res.text)?.[1];
  if (res.isError || !encoded) throw new ApplyingError("Cannot read the page open in the browser.");
  const info = JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as { url: string; html: string };
  const frames: Frame[] = [];
  for (const frame of await captureFrames(browser)) frames.push({ url: await browser.scrub(frame.url), html: await browser.scrub(frame.html) });
  return { url: await browser.scrub(info.url), html: await browser.scrub(info.html), frames };
}

/** Every frame of the page; none when the browser cannot list them, since the top page is still read. */
async function captureFrames(browser: PageBrowser): Promise<Frame[]> {
  try {
    const res = await browser.callTool("browser_run_code_unsafe", { code: CAPTURE_FRAMES }, { redact: false });
    const encoded = /AUTOPILOT_FRAMES_([A-Za-z0-9+/=]+)/.exec(res.text)?.[1];
    if (res.isError || !encoded) return [];
    const list = JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as unknown;
    return Array.isArray(list) ? list.filter((f): f is Frame => typeof f?.url === "string" && typeof f?.html === "string") : [];
  } catch {
    return [];
  }
}

/** Whether `host` is the job's apply host or one of its runbook's hosts. */
export function belongs(app: { applyUrl: string }, runbook: Runbook, host: string): boolean {
  if (host === "") return false;
  try {
    if (new URL(app.applyUrl).host.toLowerCase() === host) return true;
  } catch {
    // No usable apply URL: only the runbook's hosts.
  }
  return coversHost(runbook, host);
}

