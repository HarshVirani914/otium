# Tailoring eval

`node src/eval/main.ts` (`npm run eval --`) measures cover letters on a fixed set of past
postings, so a change to tailoring, or to the model that writes, is compared on evidence. It
never sends anything. Everything it reads and writes is in the user data directory, under
`eval/`, because the cases are personal:

- `eval/cases/{id}/case.yml`: `id`, a `label` and `traps`, each a requirement of the posting
  the user cannot back (`id`, `claim` in words, and a case-insensitive regular expression
  `pattern` that finds a mention). Beside it `posting.md` and `letters/{system}.md|.txt|.html|.pdf`,
  one letter per system that wrote one. A `.html` letter is read as the CV build writes it,
  from the salutation to the signature. An optional `company_brief.json` holds what was read on
  the company's pages, in the form an application keeps it (`about`, `text`, `source`): `write`
  gives it to the writer, the judge reads it beside the posting, and a number in it counts as
  backed.
- `write --system NAME` writes each case's letter as an application's is written: the approved
  base CVs and the profile, the `models.writer` model, the code checks, the logistics paragraph
  and one rewrite, with the judge role reading the result. It needs an approved base CV and keeps
  `letters/NAME.md`, with the base, headline, keywords and any problems left in `plans/NAME.md`.
- `score --system NAME [--judge "COMMAND"] [--no-judge]` runs the checks and the judge
  (prompt and rubric: `src/eval/judge-prompt.md`) on every letter of that system and keeps
  `eval/results/NAME/{id}.json`. The checks find numbers that are in neither the facts nor the
  posting (dates excepted),
  mentions of a trap, stock phrases and the length. The judge lists unsupported claims (a
  dropped qualifier counts), says for each trap whether the letter claims it, names it as a gap
  or leaves it out, and scores opening, argument, coverage, worries, company, voice and overall
  from 1 to 5.
  With `--one-call` the judge reads every letter in one call, so the facts and the rubric are
  sent once. `write --no-step-judge` leaves the pipeline's own judge out, for a run that
  `score` judges anyway.
- `prompts --system NAME` writes the judge's prompt for each letter to `eval/prompts/NAME/{id}.md`,
  for a judge the eval cannot call (a chat in another provider's app). Save each answer as
  `eval/answers/{judge}/NAME/{id}.json` and score with `--judge "node src/eval/saved.ts {judge}"`;
  the eval gives every judge command `EVAL_CASE` and `EVAL_SYSTEM`.
- `report [--system NAME ...]` compares the systems in `eval/report.md`. A letter is clean when
  the judge found no unsupported claim and no claimed trap, and the checks no unknown number.

`write` and `score` skip a case that already has its letter or result unless `--force`;
`--case ID` (repeatable) limits them, and `--timeout` (seconds, default 900) bounds each call.
The facts are the kept profile and the approved base CVs. A judge command is any program that reads the prompt on stdin
and prints the answer; it is split on spaces, with no shell. `node src/eval/chat.ts MODEL`
asks an OpenAI-compatible endpoint (`--api URL`, else `AUTOPILOT_MODEL_API`) with the model key
from the Keychain. The judge defaults to `claude -p`, which needs the `claude` command to be
signed in.
