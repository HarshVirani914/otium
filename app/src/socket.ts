// The app's own line to the rest of Otium: a socket in runs/services through which the service has a
// notification shown and `otium app` opens the app or has it start again after an update. Only the
// Mac's user can reach the file; one JSON line goes in and "yes" or "no" comes back.

import { chmodSync, rmSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";

export type Message = { do: "notify"; title: string; message: string; jobId: string | null } | { do: "open" } | { do: "relaunch" };

const LONGEST = 16 * 1024;
const ANSWER_MS = 4_000;

function understood(line: string): Message | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (m["do"] === "open" || m["do"] === "relaunch") return { do: m["do"] };
  const { title, message, jobId } = m;
  if (m["do"] !== "notify" || typeof title !== "string" || typeof message !== "string") return null;
  return { do: "notify", title, message, jobId: typeof jobId === "string" ? jobId : null };
}

/** Listens at `path`, in place of a socket an earlier app left; `take` says whether it did what was asked. */
export function listen(path: string, take: (message: Message) => Promise<boolean>): Promise<Server> {
  rmSync(path, { force: true });
  const server = createServer((socket) => {
    let text = "";
    socket.setEncoding("utf8");
    socket.on("error", () => socket.destroy());
    socket.on("data", (part: string) => {
      text += part;
      if (text.length > LONGEST) return socket.destroy();
      const end = text.indexOf("\n");
      if (end < 0) return;
      const message = understood(text.slice(0, end));
      text = "";
      void (message ? take(message).catch(() => false) : Promise.resolve(false)).then((done) => socket.end(done ? "yes" : "no"));
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => {
      chmodSync(path, 0o600);
      resolve(server);
    });
  });
}

/** Tells the app something; false when it is not open, does not answer or could not do it. */
export function tell(path: string, message: Message): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = "";
    const socket = connect(path, () => socket.write(`${JSON.stringify(message)}\n`));
    socket.setEncoding("utf8");
    socket.setTimeout(ANSWER_MS, () => socket.destroy());
    socket.on("data", (part: string) => (answer += part));
    socket.on("error", () => resolve(false));
    socket.on("close", () => resolve(answer === "yes"));
  });
}
