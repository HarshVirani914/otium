// Init step "search": what the user is looking for (kinds of work, titles, places,
// salary) saved as a saved search and salaries of the profile. Does not run discovery.

import { MOST_QUERIES } from "../../profile/profile.ts";
import { ProfileDraft } from "../profilefile.ts";
import { type Wizard } from "./shared.ts";
import { region, money } from "./region.ts";

const KINDS: { key: string; type: "full-time" | "internship" | "working-student"; label: string; dach?: boolean; per: string; amount: string }[] = [
  { key: "full_time", type: "full-time", label: "Full-time", per: "a year", amount: "60000" },
  { key: "internship", type: "internship", label: "Internship", per: "a month", amount: "1800" },
  { key: "werkstudent", type: "working-student", label: "Working student (Werkstudent)", dach: true, per: "an hour", amount: "18" },
];

/** Saves the user's titles as a saved search of the profile, and the salary to the profile. */
export async function stepSearch(w: Wizard): Promise<void> {
  const { ctx, p } = w;
  const profile = ProfileDraft.read(ctx.paths.dataDir);
  const own = profile?.profile.searches.find((x) => x.id === "setup");
  const titles = (): string[] => own?.keywords ?? [];
  const r = region(profile?.str("forms.country") ?? "");
  const salary = (key: string) => profile?.profile.forms.salaryByRole[key] ?? "";
  // A search the user saved is theirs to keep.
  const ownSearch = own !== undefined && own.keywords.length > 0;
  if (ownSearch) {
    const en = titles();
    const set = KINDS.filter((k) => salary(k.key)).map((k) => `${k.label.toLowerCase()} ${salary(k.key)}`);
    const keep = await p.select({
      message: `You look for ${en.slice(0, 6).join(", ")}${en.length > 6 ? ", ..." : ""}${set.length ? `; salary: ${set.join(", ")}` : ""}.`,
      options: [
        { value: "keep", label: "Keep it" },
        { value: "change", label: "Change it" },
      ],
    });
    if (keep === "keep") return;
  }

  const kinds = KINDS.filter((k) => !k.dach || r.dach || salary(k.key));
  const chosen = await p.multiselect({
    message: "Which kinds of jobs?",
    options: kinds.map((k) => ({ value: k.key, label: k.label })),
    initial: kinds.filter((k) => salary(k.key)).map((k) => k.key),
    required: true,
  });
  const list = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);
  const en = list(await p.text({
    message: "Job titles or topics, comma-separated",
    initial: ownSearch ? titles().join(", ") : undefined,
    placeholder: "Data Engineer, Backend, Python, Platform",
  }));
  const de = r.dach
    ? list(await p.text({ message: "The same in German, for German postings (optional)", optional: true, placeholder: "Dateningenieur, Softwareentwicklung" }))
    : [];

  if (profile) {
    p.section("Salary");
    p.log("info", "Forms often ask for it. Leave one empty and the agent leaves that field for you.");
    for (const k of KINDS) {
      const value = chosen.includes(k.key)
        ? await p.text({ message: `${k.label}, ${k.per}`, initial: salary(k.key) || undefined, placeholder: money(r, k.amount), optional: true })
        : "";
      profile.profile.forms.salaryByRole[k.key] = value;
    }
    const types = KINDS.filter((k) => chosen.includes(k.key)).map((k) => k.type);
    const country = profile.str("forms.country");
    const rest = profile.profile.searches.filter((x) => x.id !== "setup");
    profile.profile.searches = [
      ...rest,
      { id: "setup", name: "My search", enabled: true, mode: "show-and-apply" as const, queries: [...en, ...de].slice(0, MOST_QUERIES), keywords: [...en, ...de], excluded: own?.excluded ?? [], places: own?.places ?? [profile.str("about.city")].filter(Boolean), country, remote: true, workplace: [], jobTypes: types, levels: own?.levels ?? [], postedWithinDays: own?.postedWithinDays ?? null, dailyShare: own?.dailyShare ?? null },
    ];
    profile.save();
  }
  p.log("success", "Saved to your profile. Places, exclusions and levels are there too: under Jobs, Saved searches.");
}

// --- 6. Mailbox --------------------------------------------------------------------------
