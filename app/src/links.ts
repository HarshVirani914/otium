// Where an address opens that a page in the app leads to. Postings come from strangers, so only web
// and mail addresses ever reach the Mac, and only the dashboard is shown in the app itself.

export type Where = "here" | "browser" | "nowhere";

export function whereTo(address: string, dashboard: string): Where {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "nowhere";
  }
  // A blob address has the origin of the page that made it, but is no page of the dashboard.
  if (url.protocol !== "blob:" && url.origin === new URL(dashboard).origin) return "here";
  return ["https:", "http:", "mailto:"].includes(url.protocol) ? "browser" : "nowhere";
}
