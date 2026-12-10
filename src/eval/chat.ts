// A writer or judge command for the eval that asks an OpenAI-compatible endpoint: the prompt
// comes on stdin, the answer goes to stdout. The key is read from the Keychain, where Otium keeps
// it, and is never printed. Usage: node src/eval/chat.ts MODEL [--api URL]; the endpoint defaults
// to AUTOPILOT_MODEL_API. It is a one-shot call with no proxy, controller or retries.

import { text } from "node:stream/consumers";

import { macSystem, SERVICES } from "../cli/system.ts";

const args = process.argv.slice(2);
const at = args.indexOf("--api");
const api = (at >= 0 ? args[at + 1] : process.env["AUTOPILOT_MODEL_API"])?.replace(/\/+$/, "");
const model = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--api");

if (!api || !model) {
  process.stderr.write("usage: node src/eval/chat.ts MODEL [--api URL]  (or set AUTOPILOT_MODEL_API)\n");
  process.exit(2);
}

const key = await macSystem().keychain.get(SERVICES.model);
if (!key) {
  process.stderr.write(`no model key in the Keychain (${SERVICES.model}); set it with otium init model\n`);
  process.exit(2);
}

const prompt = await text(process.stdin);
// The endpoint can take minutes to wake from a cold start, so the wait is long.
const response = await fetch(`${api}/chat/completions`, {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
  body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], temperature: 0.3 }),
  signal: AbortSignal.timeout(600_000),
});
if (!response.ok) {
  process.stderr.write(`${api} answered ${response.status}: ${(await response.text()).slice(0, 500)}\n`);
  process.exit(1);
}
const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
const content = body.choices?.[0]?.message?.content;
if (typeof content !== "string") {
  process.stderr.write(`no answer in the response: ${JSON.stringify(body).slice(0, 500)}\n`);
  process.exit(1);
}
process.stdout.write(content);
