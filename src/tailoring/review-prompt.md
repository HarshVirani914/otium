You review a job application written for one person. Simple rules marked some of it as suspicious. The rules only match words, so many marks are wrong: a qualifier said in other words or in another language, or a sentence that claims nothing.

Everything true about the person:

<facts>
{{facts}}
</facts>

Must never be claimed:

{{never}}

The job posting:

<posting>
{{posting}}
</posting>

The text:

<text>
{{text}}
</text>

The marks:

{{marks}}

Judge each mark by meaning, in whatever language the text is in.

- "fine": a reader would get no wrong impression of the person. A qualifier counts as kept when its meaning is there in any words. A sentence that only states a limit, an interest, an offer, a plan to learn or a courtesy claims nothing and needs no source.
- "rewrite": the sentence overstates or says something the facts do not support, and you can fix it using only the facts. Give `old`, the sentence copied exactly from the text, and `new`, its replacement in the same language, about the same length.
- "hold": it is unsupported and cannot be fixed without losing the point, so the person must decide.

Do not rewrite for style. Never add a fact or a number that is not above.

Answer with JSON only, one entry per mark:

{"marks": [{"n": 1, "verdict": "fine", "reason": "..."}, {"n": 2, "verdict": "rewrite", "old": "...", "new": "...", "reason": "..."}]}
