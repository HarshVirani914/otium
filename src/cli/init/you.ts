// Init step "you": the user's identity, contact and application-form details, kept in their
// profile. Replaces the example person's values; does not touch stories or the library.

import { EXAMPLE_NAME, ProfileDraft } from "../profilefile.ts";
import { type Wizard, email } from "./shared.ts";
import { region, DISCOVERY_COUNTRIES } from "./region.ts";

/** Fills the profile from the user's answers; requires the profile made by the data step. */
export async function stepYou(w: Wizard): Promise<void> {
  const { ctx, p } = w;
  const profile = ProfileDraft.read(ctx.paths.dataDir);
  if (!profile) {
    p.log("error", "No profile is kept yet: run `otium init data` first.");
    return;
  }
  const isExample = profile.str("about.name") === EXAMPLE_NAME;
  if (!isExample) {
    const keep = await p.select({
      message: `Your details are set (${profile.str("about.name")}, ${profile.str("about.city")}, ${profile.str("forms.country")}).`,
      options: [
        { value: "keep", label: "Keep them" },
        { value: "edit", label: "Go through them again" },
      ],
    });
    if (keep === "keep") return;
  }
  const was = (path: string) => (isExample ? "" : profile.str(path));
  const ask = async (path: string, message: string, o: { optional?: boolean; placeholder?: string; validate?: (v: string) => string | undefined } = {}): Promise<string> => {
    const value = await p.text({ message, initial: was(path) || undefined, placeholder: o.placeholder, optional: o.optional, validate: o.validate });
    profile.set(path, value);
    return value;
  };
  if (isExample) {
    // Nothing of the example person may stay behind in a field the user skips.
    const f = profile.profile.forms;
    Object.assign(f, { street: "", postalCode: "", nationality: "", dateOfBirth: "", salutation: "", salutationDe: "", salary: "", salaryByRole: {} });
    Object.assign(profile.profile.about, { linkedin: "", github: "", website: "" });
    // The example's searches look for the example person's roles; the search step asks for the user's own.
    profile.profile.searches = [];
    profile.profile.availability.enrolled = false;
    profile.profile.availability.studentUntil = "";
  }

  p.section("You");
  await ask("about.name", "Full name");
  const country = await ask("forms.country", "Country you live in", { placeholder: "Germany, India, United Kingdom, ..." });
  const city = await ask("about.city", "City");
  profile.set("forms.city", city);
  if (!DISCOVERY_COUNTRIES.includes(country.trim().toLowerCase())) {
    p.note(
      `Job discovery searches Germany today, plus remote roles open to Europe.\nJobs in ${country} are not found yet; tailoring and applying work the same.`,
      "Heads up",
    );
  }
  const r = region(country);

  p.section("How employers reach you");
  await ask("about.email", "Email", { validate: email });
  await ask("about.phone", "Phone", { placeholder: `${r.dial} ...` });
  await ask("about.linkedin", "LinkedIn (optional)", { optional: true, placeholder: "https://www.linkedin.com/in/you" });
  await ask("about.github", "GitHub or portfolio (optional)", { optional: true, placeholder: "https://github.com/you" });

  p.section("Application forms");
  const forms = await p.select({
    message: "Some forms also ask for your postal address, nationality and date of birth.",
    options: [
      { value: "now", label: "Fill them in now", hint: "used only on forms, never on your CV" },
      { value: "skip", label: "Skip", hint: "the agent leaves those fields for you" },
    ],
  });
  if (forms === "now") {
    await ask("forms.street", "Street and number", { optional: true });
    await ask("forms.postalCode", "Postal code", { optional: true });
    await ask("forms.nationality", "Nationality", { optional: true });
    await ask("forms.dateOfBirth", "Date of birth (YYYY-MM-DD)", {
      optional: true,
      validate: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? undefined : "Use YYYY-MM-DD."),
    });
  }
  profile.save();
  p.log("success", "Saved to your profile. From now on you change it on the Profile page.");
}
