// The profile through the service: filled once from an earlier setup, edited by the user only,
// and read by anyone.

import assert from "node:assert/strict";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { startCore, type Surface } from "./core-kit.ts";

const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

test("the user imports the earlier setup once, then edits the profile; an agent only reads it", async (t) => {
  const { cli, mcp } = await startCore(t, { seed: (d) => cpSync(join(EXAMPLE, "profile"), join(d, "profile"), { recursive: true }), facts: false });
  assert.equal((await done(cli, "get_profile"))["version"], 0);

  const imported = await done(cli, "import_profile");
  assert.equal(imported["version"], 1);
  assert.equal(imported["profile"].about.name, "Alex Muster");
  assert.match((await cli.give("import_profile")).refused ?? "", /saved already/);

  const edited = { ...imported["profile"], skills: ["Python"] };
  assert.equal((await done(cli, "save_profile", { profile: edited, based_on: 1 }))["version"], 2);
  assert.deepEqual((await done(mcp, "get_profile"))["profile"].skills, ["Python"]);
  await assert.rejects(async () => {
    const answer = await mcp.give("save_profile", { profile: edited, based_on: 2 });
    if (answer.refused) throw new Error(answer.refused);
  });
});
