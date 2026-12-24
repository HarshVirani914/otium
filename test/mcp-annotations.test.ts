// Every MCP tool declares the four annotation hints, which a harness asks the user by and a tool
// directory rejects a tool without: the service's tools and the Mailflare stand-in's.

import assert from "node:assert/strict";
import { test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { COMMANDS } from "../src/core/commands.ts";
import { Mailbox } from "../src/mock-site/mailbox.ts";
import { FakeMailflare } from "../src/mock-site/mailflare.ts";
import { startCore } from "./core-kit.ts";

const HINTS = ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"];

function declaresAll(name: string, annotations: Record<string, unknown>): void {
  for (const hint of HINTS) assert.equal(typeof annotations[hint], "boolean", `${name} declares no ${hint}`);
}

test("every tool declares all four hints, and a command that only reads says so", async (t) => {
  const tools = await (await startCore(t)).pipeline.toolAnnotations();
  assert.ok(tools.length > 0);
  for (const { name, annotations } of tools) {
    declaresAll(name, annotations);
    const reads = !COMMANDS.find((c) => c.name === name)?.changes;
    assert.equal(annotations["readOnlyHint"], reads, name);
    if (reads) assert.equal(annotations["destructiveHint"], false, name);
  }
  const of = (name: string) => tools.find((x) => x.name === name)?.annotations;
  assert.deepEqual(of("get_autopilot"), { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(of("drop_job"), { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(of("open_board_page"), { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
  assert.deepEqual(of("get_reply"), { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true });
});

test("the Mailflare stand-in's tools declare they only read mail", async (t) => {
  const mailflare = new FakeMailflare(new Mailbox(), ["you@example.com"]);
  await mailflare.start();
  const client = new Client({ name: "annotations-test", version: "0" });
  t.after(async () => {
    await client.close();
    await mailflare.close();
  });
  await client.connect(new StreamableHTTPClientTransport(new URL(mailflare.url), { requestInit: { headers: { Authorization: `Bearer ${mailflare.key}` } } }));
  const { tools } = await client.listTools();
  for (const name of ["list_mailboxes", "list_emails", "get_email"]) {
    const annotations = { ...tools.find((x) => x.name === name)?.annotations };
    declaresAll(name, annotations);
    assert.deepEqual(annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }, name);
  }
});
