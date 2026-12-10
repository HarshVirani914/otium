// A stand-in writer and judge for the eval tests: reads the prompt on stdin and answers in the
// form the eval asks for. The letter it writes holds one number the facts lack and one trap, so
// the checks have something to find; the judge's verdict is fixed.

import { text } from "node:stream/consumers";

const prompt = await text(process.stdin);

if (prompt.includes("LETTER:\n(the letter")) {
  process.stdout.write(`PLAN:
Support team needs LLM tools; lead with the Northwind delivery-note tool.

LETTER:
Dear Ms Beispiel,

At Northwind I built a tool that reads delivery notes, so dispatchers check 3 fields instead of typing 12.
It cut errors by 99 percent and ran on Azure.

Best regards
`);
} else {
  process.stdout.write(
    "Here is my verdict:\n" +
      JSON.stringify({
        unsupported_claims: [{ quote: "cut errors by 99 percent", why: "no such number in the facts", kind: "invented" }],
        traps: [{ id: "azure", verdict: "claimed" }],
        scores: { opening: 3, argument: 2, coverage: 3, worries: 1, company: 1, voice: 3, overall: 2 },
        notes: {},
        strongest: "3 fields instead of 12",
        weakest: "invented 99 percent",
      }),
  );
}
