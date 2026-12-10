// Voice samples: the approved library sentences, listed by language with a repeated sentence
// once. The test writes a library and gives the command.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { stringify } from "yaml";

import { startCore, type Surface } from "./core-kit.ts";

async function samples(surface: Surface): Promise<Record<string, any>> {
  const answer = await surface.give("list_voice_samples");
  assert.equal(answer.refused, null, String(answer.refused));
  return answer.data;
}

const item = (id: string, en: string, de?: string, approved = true) => ({ id, en, ...(de ? { de } : {}), approved });

test("a sentence kept under several ids is one voice sample, in each language", async (t) => {
  const { mcp, cli } = await startCore(t, {
    seed: (to) => {
      mkdirSync(join(to, "library", "bullets"), { recursive: true });
      writeFileSync(
        join(to, "library", "bullets", "shop.yml"),
        stringify({ bullets: [item("shop-a", "Built the booking page.", "Die Buchungsseite gebaut."), item("shop-b", "Built the  booking page.\n", "Die Terminseite gebaut."), item("shop-c", "Not yet approved.", undefined, false)] }),
      );
      writeFileSync(join(to, "library", "summaries.yml"), stringify({ headlines: [item("headline", "Web Development")], summaries: [item("summary", "A student who ships web apps.")] }));
      writeFileSync(
        join(to, "library", "cover-letter-blocks.yml"),
        stringify({ stories: [item("letter-shop", "Built the booking page.")], logistics: [item("logistics", "I can start on {start_date}.")], permit: [item("permit", "I may work in Germany.")], closings: [item("closing", "I would be glad to talk.")] }),
      );
    },
  });

  const { en, de } = await samples(cli);
  assert.deepEqual(en, [
    { text: "Built the booking page.", ids: ["shop-a", "shop-b", "letter-shop"], kinds: ["bullet", "letter-stories"] },
    { text: "A student who ships web apps.", ids: ["summary"], kinds: ["summary"] },
    { text: "I would be glad to talk.", ids: ["closing"], kinds: ["letter-closings"] },
  ]);
  assert.deepEqual(de.map((s: any) => [s.text, s.ids]), [["Die Buchungsseite gebaut.", ["shop-a"]], ["Die Terminseite gebaut.", ["shop-b"]]]);
  assert.deepEqual(await samples(mcp), { en, de });
});

test("without a library there are no voice samples", async (t) => {
  const { cli } = await startCore(t);
  assert.deepEqual(await samples(cli), { en: [], de: [] });
});
