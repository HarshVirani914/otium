// The core's news as chat messages with links to the dashboard. Owns that translation; what is
// worth telling is the core's, and silent mode the notifier's it is given.

import type { CoreNotice, Notify } from "../core/core.ts";
import { announceNeedsYou, announceRunStopped, type ChatLinks, type ChatNotifier } from "./notify.ts";

/** A teller for the core that posts every notice to `notifier`. */
export function announceCore(notifier: ChatNotifier, links: ChatLinks): Notify {
  return (notice: CoreNotice) => {
    switch (notice.kind) {
      case "needs_you":
        return announceNeedsYou(notifier, links, notice);
      case "run_stopped":
        return announceRunStopped(notifier, links, {
          dryRun: notice.dryRun,
          stopReason: notice.reason ?? "no reason given",
          counts: { submitted: notice.counts.applied, needsYou: notice.counts.needsYou },
        });
      case "run_paused":
        return notifier.post(`Run paused: ${notice.reason}\nDashboard: ${links.review}\n`, { title: "Run paused", message: notice.reason, jobId: null });
      case "autopilot_paused":
        return notifier.post(`Autopilot waits: ${notice.reason}. It goes on by itself.\nDashboard: ${links.review}\n`, { title: "Autopilot waits", message: notice.reason, jobId: null });
      case "agent_wont_start":
        return notifier.post(`Otium could not start ${notice.harness} to work the jobs that wait: ${notice.reason}\nDashboard: ${links.review}\n`, { title: "No agent could be started", message: notice.reason, jobId: null });
    }
  };
}
