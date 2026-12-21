// Init step "nights": a test notification and the scheduled run. Reads the schedule the core
// wrote and changes it only through the core's commands. It starts no service.


import { DAYS, readSchedule, type Day } from "../../core/schedule.ts";
import { type Wizard, install } from "./shared.ts";

const DASHBOARD = "http://127.0.0.1:6090/";

const mode = (schedule: { dryRun: boolean }): "dry" | "live" => (schedule.dryRun ? "dry" : "live");

/** The days of a schedule in words: every day, weekdays, weekends or the days. */
function daysWords(days: readonly Day[]): string {
  if (days.length === DAYS.length) return "every day";
  if (days.length === 5 && !days.includes("sat") && !days.includes("sun")) return "on weekdays";
  if (days.length === 2 && days.includes("sat") && days.includes("sun")) return "on weekends";
  return `on ${days.join(", ")}`;
}

/** Offers a test notification and the scheduled run. */
export async function stepNights(w: Wizard): Promise<void> {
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

  p.section("Scheduled runs");
  const current = readSchedule(ctx.paths.dataDir, { HOME: ctx.system.home });
  if (current) {
    const keep = await p.select({
      message: `A ${mode(current)} run starts ${daysWords(current.days)} at ${current.time}.`,
      options: [
        { value: "keep", label: "Keep it" },
        { value: "change", label: "Change the time or mode" },
        { value: "off", label: "Turn it off", hint: "you start each run yourself" },
      ],
    });
    if (keep === "keep") return;
    if (keep === "off") {
      await install(w, "node", ["src/cli/main.ts", "remove_schedule"]);
      return;
    }
  } else {
    const want = await p.select({
      message: "Start a run by itself at a time you choose?",
      options: [
        { value: "no", label: "No, I start each run myself", hint: "otium run, or Start on the dashboard" },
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
  const kind = await p.select<"dry" | "live">({
    message: "Which kind of run?",
    options: [
      { value: "dry", label: "Dry", hint: "stops before every Submit; start here" },
      { value: "live", label: "Live", hint: "submits applications" },
    ],
    initial: current ? mode(current) : "dry",
  });
  // The agent picked in the agents step; with none named there, the runs are Hermes's.
  const picked = ctx.env["AUTOPILOT_AGENT"];
  const harness = picked === "claude" || picked === "codex" ? picked : "hermes";
  const named = days === "daily" ? DAYS : DAYS.filter((d) => (d === "sat" || d === "sun") === (days === "weekends"));
  await install(w, "node", ["src/cli/main.ts", "set_schedule", "--harness", harness, "--days", JSON.stringify(named), "--time", time.trim(), `--dry-run=${kind === "dry"}`]);
  p.log("info", "Your Mac must be awake then (plugged in, with sleep off); a run missed while it slept starts when it wakes. Change it any time with `otium set_schedule` or on the Agents page.");
}
