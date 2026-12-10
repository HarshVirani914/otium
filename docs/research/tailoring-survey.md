# Survey: how CV and cover-letter tailoring is done elsewhere

Written 2026-12-10 to decide how Otium's tailoring should be rebuilt. The question: Otium's
letters, built by rule-based selection of pre-written library paragraphs, read flat. Each
story carries one fixed framing. What do other systems use as source material, how do they
write per job, and how do they stop the model from inventing?

## What Otium does today

- Source: a fact base, story cards, and a library of approved sentences and paragraphs
  (`library/*.yml`), each with one framing and one or two languages.
- Per job: `src/cv/select.ts` scores keywords against five fixed angles in
  `config/selection.yml`, picks bullets and whole letter paragraphs by score, and writes
  `cv.content.yml` and `cover-letter.content.yml`. The agent writes nothing in the letter;
  new text can only be proposed as a provisional item, and openings and German text are
  critical, so they never go out unattended.
- Result seen in a recent letter: no opening, three stacked stories that do not argue for the
  role, the strongest match for the posting left out of the letter, two of three screener
  worries unanswered.

It is the safest design of all those surveyed, and the least able to argue. It carries the
selection model of the earlier Resumes repository into a system that now has an agent.

## The four patterns found

### 1. Master profile, free rewrite

Teal, Rezi, Kickresume, Huntr, AIHawk, resume-forge and most small open-source tailors.

- Source: one master resume or career history holding everything; per job the user picks
  sections and an LLM rewrites bullets, summary and letter towards the posting's keywords.
- Weakness: generic, keyword-led text, and invention. A ResumeGenius review found Teal's
  generated bullets were generic statements built from the posting's keywords; a Huntr
  comparison says Rezi sometimes adds tools the user never listed. Takano (2026) measured a
  fully automated improvement stage: at least one unsupported claim in 96.7% of outputs.

### 2. Constrained diff with lexical gates

Resume-Matcher (Apache 2.0), tailormade.

- Source: a structured master resume (JSON).
- The model returns edits (replace, reorder, append, add skill) against the source text, not
  free text. Code then rejects: a replacement whose original does not match, changes to
  protected fields (company, title, dates, degree), skills outside a verified list, numbers
  absent from the master (tailormade: no override), rewrites keeping under 50% of the source
  bullet's words.
- Weakness: safe CVs, weak letters. Resume-Matcher writes a 200 to 300 word letter in one
  call with no check after it; tailormade writes one 120 to 170 word paragraph. Checks are
  lexical, as tailormade's README admits.

### 3. Agentic, angle per role, proof points (career-ops)

career-ops (MIT), a Claude Code system. Its author reports 740+ postings evaluated and
100+ tailored CVs.

- Source: `cv.md` as the source of truth, `article-digest.md` with detailed proof points and
  metrics, a profile with target archetypes, an exit narrative and locked sections, an
  optional voice file and writing samples, and `cv-facts.json` as the allowlist for a fact
  gate.
- Per job: sort requirements into "existing", "supported by resume" and "gap"; detect the
  archetype and look up what to emphasise and which proof to use for it; rewrite the summary,
  pick 3 to 4 projects, reorder bullets, build a competency grid; write a JSON payload; run a
  fact gate that blocks numbers absent from the sources; optional hiring-manager audit;
  render.
- Its rule: keywords are reformulated, never fabricated; reorder, reframe, emphasise, never
  invent. Never claim authorship of a tool the user only used. A claim with no source is
  asked about or left out.
- Cover letter: interactive, not one-shot. Company research the user confirms, four answers
  (why this company, which problem, approach, tone), achievements from `cv.md` only with
  metrics verbatim, 350 to 420 words, a banned-buzzword list, no PDF until the user
  approves.
- Its README admits the gate cannot judge every rewording and says to read every CV.

### 4. Layered grounding (research)

Indukuri & Agrawal (2026), "Grounded Optimization": parse, score, five parallel rewrite
agents, re-score, up to five cycles, with five layers: temporal validation, a deterministic
cloud-service taxonomy that reverts newly introduced providers, a bullet-count invariant,
prompt grounding, and an evaluator LLM gate that rejects by default.

- Detected hallucinations per resume fell from 2.48 / 5.36 / 4.44 (GPT-4.1-nano /
  GPT-4o-mini / Llama-3.1-8B) to 0.12 / 0.04 / 0.12 with the full stack.
- Their conclusion: prompt rules alone do not hold on weaker models or at higher
  temperature; deterministic layers make small models safe.

Takano (2026), "Mitigating Fabrication in Multi-Stage LLM Pipelines for Hiring": candidates
represented as a claim sheet of atomic claims typed METRIC, CRED, SKILL, SCOPE, ROLE, plus an
absence list of plausible items the candidate does not have, used as traps.

- A prompt guardrail cut findings per output from 6.80 to 0.92, but half of outputs still
  had at least one unsupported claim. A human checkpoint cut item-level fabrication from
  96.7% to 75.0%.
- The most common failures: a dropped qualifier ("helped build" becoming "built") and a new
  unsupported claim, each 54.5% of what reviewers removed.
- Recommendations: automated claim-to-source diffing, qualifier preservation checks, trap
  requirements in tests, a judge from a different vendor than the writer.

## What readers reward

Surveys are vendor-run, so the figures are directional only. TopResume (800+ hiring
managers, 2026): 67% say they can spot an AI letter, 54% view one negatively. What gives it
away is overall blandness, not a phrase. Letters that stand out name something specific
about the company, give one concrete result, and sound like a person.

## Conclusions for Otium

1. **No surveyed system stores finished prose as its source.** All keep material (a master
   resume, proof points, claims) and write per job. Otium's sentence library is the outlier,
   and it is why each story has one view.
2. **Free rewriting from thin material is how the popular tools fail.** The richer the
   evidence and the stricter the gates, the better and safer the output. career-ops pairs
   rich proof points with a free choice of angle, which is closest to what the Claude-era
   letters had.
3. **Safety comes from deterministic gates plus claim tracing, not from approving prose.**
   With those layers even 8B-class models fabricate rarely, which matters for LISA.
4. **The letter needs a plan before prose:** which requirement or worry each paragraph
   answers, and one specific thing about the company.

## Proposed design to discuss

- **Evidence base, not a library.** Atomic facts typed metric, skill, scope, role and
  credential, with their qualifiers ("co-developed", "early version"). Each story becomes an
  evidence record: situation, problem, what the user did, tools, numbers, constraints,
  outcome, lessons, with several facets (a document-extraction project can be told as
  extraction, evaluation rigour, client delivery or time saved). Plus an absence list of things the user
  does not have, and voice samples. The user approves facts once.
- **Per job:** analyse (requirements mapped to evidence, gaps, screener worries, one company
  hook) → plan (angle chosen for this job, evidence per requirement, the letter's argument)
  → write (CV summary, selection and rephrasing; the letter in the posting's language)
  → gate → render and ATS check.
- **Gates:** deterministic (no new numbers, skills and tools only from facts, protected
  fields, qualifiers kept, dates), every claim traced to a fact id, then an independent judge
  for faithfulness and for a quality rubric (specific, not bland, no buzzwords). A job that
  fails goes to the user instead of going out.
- **The rule-based select stays as a fallback.**
- **An eval set first:** about ten past postings with trap requirements and a rubric, scored
  for today's output, the new design with LISA, and the new design with Claude. It tells
  whether a gap is the design or the model.

## Eval result

The eval (`src/eval`, see `docs/reference.md`, Tailoring eval) ran on 13 past postings of the
author's, each with one to three trap requirements, judged by Claude Opus. "Clean" means no
unsupported claim, no claimed trap and no number missing from the facts.

| system | letters | opening | argument | coverage | worries | company | voice | overall | unsupported claims | clean |
|---|---|---|---|---|---|---|---|---|---|---|
| rule-based select (today) | 5 | 2.0 | 1.8 | 1.8 | 2.4 | 1.2 | 3.2 | 1.8 | 9 | 0/5 |
| free letters written with Claude before story cards | 6 | 2.3 | 2.5 | 2.7 | 1.8 | 1.5 | 2.0 | 1.0 | 94 | 0/6 |
| proposed design, written by a self-hosted model | 13 | 3.2 | 3.9 | 3.5 | 3.6 | 1.7 | 3.7 | 2.8 | 52 | 0/13 |
| proposed design, written by Claude Sonnet | 13 | 3.8 | 4.0 | 3.4 | 4.2 | 2.1 | 4.0 | 3.3 | 0 | 13/13 |

On one case, ChatGPT and Gemini, given the same rubric, also chose the Sonnet letter over the
self-hosted model's. Their false alarms came from facts they were not given, so a judge must
always see the whole evidence base. Every judge rated company insight low: the writer saw only
the posting, which is what the company research step is for.

## Sources

- [Resume-Matcher](https://github.com/srbhr/resume-matcher)
- [tailormade](https://github.com/kdawg2026/tailormade)
- [resume-forge](https://github.com/naveedkhan1998/resume-forge)
- [career-ops](https://github.com/santifer/career-ops)
- [AIHawk (Jobs_Applier_AI_Agent)](https://raw.githubusercontent.com/feder-cr/Jobs_Applier_AI_Agent/main/README.md)
- [Teal resume builder](https://tealhq.com/resume-builder) and [ResumeGenius review of Teal](https://resumegenius.com/reviews/teal-resume-builder-reviews)
- [Huntr: best resume tailor](https://huntr.co/blog/best-resume-tailor), [VisualCV: tailoring tools](https://www.visualcv.com/blog/best-resume-tailoring-tools/), [Kickresume: AI tailoring tools](https://www.kickresume.com/en/blog/best-ai-resume-tailoring-tools/)
- [Takano 2026, arXiv 2608.26171](https://arxiv.org/html/2608.26171)
- [Indukuri & Agrawal 2026, arXiv 2607.01457](https://arxiv.org/html/2607.01457)
- [TopResume hiring-manager survey](https://topresume.com/career-advice/ai-in-hiring-survey)
