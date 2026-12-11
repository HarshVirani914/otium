# A simpler profile and a calmer dashboard

Status: approved.

## Why

Setting up Otium is confusing: facts, stories, qualifiers, facets, absence lists, a sentence library
and fact versions, spread over five dashboard pages and about 2,700 lines of YAML for one person.
Job portals and auto-apply tools ask for a CV, a form to correct it and a few job preferences. The
dashboard also reads as generated: it shows the pipeline's insides more than the user's jobs.

## Goals

- A new user is ready to run after uploading a CV and filling one form.
- One page holds everything Otium knows about the user.
- The dashboard answers two questions first: what happened to my jobs, and what is waiting for me.
- Applications still go out without the user approving each one.

Not goals: changing sources, how a browser applies, accounts or the mailbox.

Failure, even if it works: a new concept the user has to learn, or letters that claim things the
profile does not say.

## Approaches considered

1. **Drop the facts system (chosen).** Letters and CVs are written from the profile's plain text.
   Code checks numbers, a second model read catches invented claims. Far less to maintain; slightly
   less strict.
2. **Keep facts hidden behind a form.** Stricter, but the code stays and the user cannot see why a
   conversion went wrong.

## Part 1: the profile

### What the user does

1. Upload a CV (PDF or DOCX). The writer model fills the form from it.
2. Correct the form: About you, Experience, Projects, Research, Education, Skills, Languages. An experience or
   project is a title, dates, skills and one free text box, "What did you do?".
3. Set job preferences: titles, places and remote, job type, start date, hours, salary, work permit.

Questions an application form asks that the profile cannot answer are asked once in Needs you and
remembered, as today.

### How a letter stays true

- The writer gets the profile and the posting.
- Code holds a letter or CV that states a number found nowhere in the profile.
- One model read compares the text with the profile. It rewrites what overstates,
  and holds only what it cannot fix.

### What goes away

Facts, qualifiers, facets, absence lists, stories and their versions and approvals, story cards and
moving them, the sentence library, provisional text, the rule-based tailoring mode (closes the
question in issue #310), and the pages Profile and stories, Move story cards and New library text.

### Existing data

A one-time conversion builds the new profile from the old profile file and stories. The user reads
it once on the Profile page. The old files are left untouched.

## Part 2: the dashboard

### Direction

- Product: applies to jobs for one person and tells them what happened.
- Character: calm, exact.
- World: the morning after a night shift, read over coffee.
- Moment: the list of today's jobs, each with how far it got.
- Signature: the orange horizon line from the logo, used only for run progress.

### What is wrong today

- The home page is a graph of stages, mostly zeros. No job is named on it.
- Internal words reach the screen: "Stopped at gated", "ask band", "Gate".
- Every page repeats its title three times (breadcrumb, heading, explanation).
- Settings has twelve sections and shows raw JSON.
- Boxes inside boxes, with equal weight, so nothing leads.

### Pages

Eleven become five: **Today**, **Needs you**, **Applications**, **Profile**, **Settings**.
Sources and Agents move into Settings. Answers and Documents move into Profile. The stage graph is
removed; a job's own history stays on the job.

```
Today                                        [ Stop run ]
Running · 5 jobs picked from 1,200
━━━━━━━━━━━━━━━━━━━━──────────────  3 of 5

Northwind        Backend Engineer        Needs you: CAPTCHA   Open
Contoso          Intern Data Science     Writing letter
Fabrikam         AI Sales Representative Skipped: 53% match
Litware          AI Specialist           Skipped: work permit
```

### UI system

The whole dashboard moves to one kit of its own on ui-sdk: ui-sdk supplies behaviour (keyboard,
focus, popups, ARIA), the kit in `web/src/ui/` supplies the look. Base UI and the shadcn
components are removed once no page imports them. ui-sdk is in beta, so its version is pinned.

What the research settled (Linear list teardowns, tracker products, dashboard guides):

- **Rows, not cards.** A job is one row: company, role, where it stands, one action. Detail opens in
  a drawer beside the list, so the user keeps their place.
- **Colour means status.** Greys everywhere; amber only for "needs you", green only for sent, red
  only for failed. The orange horizon line is only run progress.
- **Say little in the list, all in the drawer.**
- **Keyboard first.** A command menu on Cmd+K, arrow keys through rows, Enter opens.
- **Empty and loading states are designed**, each saying what to do next.

Tokens: spacing on a 4px grid, rows 40px, controls 32px, radius 6px and 10px, Geist at 13, 14, 16
and 20px, weights 400 and 500, three text greys.

Kit, built once and used everywhere: Button, Field (input, textarea, select, switch, number, date),
TokenInput, FileDrop, Row and RowList, Status, Drawer, Dialog, Tabs, Toast, Command menu, Page
(one title, one action area), Empty, Progress, Timeline.

## Order

1. Profile (data, conversion, writer, checks), then its page.
2. The kit, with the Profile page as its first user.
3. Today, Needs you, Applications, Settings.

Each lands as its own pull request.

## Left to the builder

How CV files are read into text, the profile's storage layout in `otium.db`, and exact spacing and
type values.
