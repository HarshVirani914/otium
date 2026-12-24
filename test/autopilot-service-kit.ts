// What the real service needs for Autopilot to take jobs from a fixture board: the board, an
// approved base CV, stand-ins for the CV build and the writer, and settings that take any job on
// any day. Gives the options of startCore; switchAutopilotOn then starts it. Holds no test.

import { join } from "node:path";
import { readFileSync } from "node:fs";
import type { TestContext } from "node:test";

import { parse, stringify } from "yaml";

import { baseWriter, seedApprovedBase } from "./approved-base.ts";
import { readyForAutopilot, type Options } from "./core-kit.ts";
import { NOW, SEARCH } from "./fixture-boards.ts";
import { FixtureServer } from "./fixture-server.ts";
import { tempDir } from "./temp.ts";

/** The options of a service whose Autopilot takes `jobs` jobs; `base` false leaves the base CV and its writer to the test. */
export async function autopilotService(t: TestContext, options: { jobs?: number; base?: boolean } = {}): Promise<Required<Pick<Options, "env" | "search" | "seed">>> {
  const greenhouse = new FixtureServer();
  const api = await greenhouse.start();
  t.after(async () => {
    greenhouse.reset();
    await greenhouse.stop();
  });
  const dir = tempDir(t, "otium-autopilot-service-");
  return {
    env: {
      AUTOPILOT_GREENHOUSE_API: `${api}/v1`,
      AUTOPILOT_NOW: NOW,
      AUTOPILOT_CV_SCRIPT: new URL("./fixtures/fake-cv.mjs", import.meta.url).pathname,
      ...(options.base === false ? {} : { AUTOPILOT_CLAUDE_COMMAND: join(dir, "base-writer.sh") }),
    },
    search: stringify({ ...(parse(readFileSync(SEARCH, "utf8")) as Record<string, unknown>), sources: [{ system: "greenhouse", board: "scored" }] }),
    seed(data) {
      readyForAutopilot(data, options.jobs ?? 1);
      if (options.base === false) return;
      seedApprovedBase(data);
      baseWriter(dir, data);
    },
  };
}
