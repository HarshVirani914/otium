// Init step "notifications": a test notification and the schedule that starts Otium. Reads the schedule
// the core wrote and changes it only through the core's commands. It starts no service.

import { DAYS, readSchedule, type Day } from "../../core/schedule.ts";
import { type Wizard, install } from "./shared.ts";

const DASHBOARD = "http://127.0.0.1:6090/";

/** The days of a schedule in words: every day, weekdays, weekends or the days. */
function daysWords(days: readonly Day[]): string {
  if (days.length === DAYS.length) return "every day";
  if (days.length === 5 && !days.includes("sat") && !days.includes("sun")) return "on weekdays";
  if (days.length === 2 && days.includes("sat") && days.includes("sun")) return "on weekends";
  return `on ${days.join(", ")}`;
}

/** Offers a test notification and a scheduled start. */
export async function stepNotifications(w: Wizard): Promise<void> {
  const { p } = w;
  const ctx = w.ctx;
  p.section("Notifications");
  if (ctx.system.which("terminal-notifier")) {
    if (await p.confirm({ message: "Send a test notification? A job that needs you is announced this way.", initial: true })) {
      const out = await ctx.system.run("terminal-notifier", [
        "-title", "Otium", "-message", "Notifications work. A click opens the dashboard.", "-open", DASHBOARD, "-group", "otium-test",
      ]);
      if (out.code === 0) {
        p.note(
          [
            "The first time, macOS asks whether terminal-notifier may show notifications: choose Allow.",
            "Nothing appeared? System Settings > Notifications > terminal-notifier: turn on Allow notifications,",
            "and pick Alerts so a job that needs you stays on screen until you look.",
          ].join("\n"),
          "Check your screen",
        );
      } else {
        p.log("warn", "terminal-notifier did not run; notifications fall back to a plain macOS one that opens nothing.");
      }
    }
  } else {
    p.log("warn", "terminal-notifier is not installed: notifications still appear, but a click does not open the job. Install it with `brew install terminal-notifier`.");
  }

  p.section("Scheduled start");
  const current = readSchedule(ctx.paths.dataDir, { HOME: ctx.system.home });
  if (current?.outdated) p.log("warn", "Your schedule is from an earlier version and has to be set again.");
  if (current && !current.outdated) {
    const keep = await p.select({
      message: `Your Mac starts Otium ${daysWords(current.days)} at ${current.time}.`,
      options: [
        { value: "keep", label: "Keep it" },
        { value: "change", label: "Change the days or time" },
        { value: "off", label: "Turn it off", hint: "you start Otium yourself" },
      ],
    });
    if (keep === "keep") return;
    if (keep === "off") {
      await install(w, "node", ["src/cli/main.ts", "remove_schedule"]);
      return;
    }
  } else {
    const want = await p.select({
      message: "Have your Mac start Otium at a time you choose?",
      options: [
        { value: "no", label: "No, I start it myself", hint: "otium start" },
        { value: "yes", label: "Yes, at a time I choose" },
      ],
    });
    if (want === "no") return;
  }
  const time = await p.text({
    message: "Start time (HH:MM, this Mac's time)",
    initial: current?.time ?? "22:30",
    validate: (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? undefined : "Use HH:MM, for example 22:30."),
  });
  const days = await p.select<"daily" | "weekdays" | "weekends">({
    message: "On which days?",
    options: [
      { value: "daily", label: "Every day" },
      { value: "weekdays", label: "Weekdays" },
      { value: "weekends", label: "Weekends" },
    ],
    initial: "daily",
  });
  const named = days === "daily" ? DAYS : DAYS.filter((d) => (d === "sat" || d === "sun") === (days === "weekends"));
  await install(w, "node", ["src/cli/main.ts", "set_schedule", "--days", JSON.stringify(named), "--time", time.trim()]);
  p.log("info", "Your Mac must be awake then (plugged in, with sleep off); a start missed while it slept happens when it wakes. Otium applies by itself only while Autopilot is on (Today page). Change the schedule any time with `otium set_schedule`.");
}
