// Where an address opens that a page in the app leads to. Postings come from strangers, so only web
// and mail addresses ever reach the Mac, and only the dashboard is shown in the app itself.

/** `here`: in the same window. `window`: a file the dashboard made, in a window of its own. */
export type Where = "here" | "window" | "browser" | "nowhere";

export function whereTo(address: string, dashboard: string): Where {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "nowhere";
  }
  const home = new URL(dashboard).origin;
  // The origin of a blob address is that of the page that made it.
  if (url.origin === home) return url.protocol === "blob:" ? "window" : "here";
  return ["https:", "http:", "mailto:"].includes(url.protocol) ? "browser" : "nowhere";
}
