import { once } from "node:events";
import net from "node:net";
import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import type { ServerMessage } from "../shared/types";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("no port"));
        return;
      }
      const port = addr.port;
      server.close(() => resolve(port));
    });
  });
}

type Sock = {
  inbox: ServerMessage[];
  sendRaw: (raw: string) => void;
  waitFor: (pred: (message: ServerMessage) => boolean, ms?: number) => Promise<ServerMessage>;
};

async function connectTable(port: number, playerId: string): Promise<Sock> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?${new URLSearchParams({ room: "KITE-8", player: playerId })}`);
  const inbox: ServerMessage[] = [];
  let notify: (() => void) | null = null;
  ws.on("message", (data) => {
    inbox.push(JSON.parse(String(data)) as ServerMessage);
    notify?.();
    notify = null;
  });
  await once(ws, "open");
  return {
    inbox,
    sendRaw(raw) {
      ws.send(raw);
    },
    async waitFor(pred, ms = 8000) {
      const deadline = Date.now() + ms;
      for (;;) {
        const found = inbox.find(pred);
        if (found) return found;
        if (Date.now() > deadline) {
          throw new Error(`timed out; saw ${inbox.map((message) => message.type).join(",") || "nothing"}`);
        }
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 40);
          notify = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    },
  };
}

async function nextError(sock: Sock): Promise<string> {
  const mark = sock.inbox.length;
  const message = await sock.waitFor(
    (item) => item.type === "error" && sock.inbox.indexOf(item) >= mark,
  );
  if (message.type !== "error") throw new Error("expected error");
  return message.message;
}

describe("websocket message boundary", () => {
  let child: ChildProcess;
  let port = 0;
  let sock: Sock;

  beforeAll(async () => {
    port = await freePort();
    child = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "server/index.ts"], {
      env: { ...process.env, PORT: String(port), NODE_ENV: "production", SIT_STATS_DB: ":memory:" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    child.stdout?.on("data", (chunk) => {
      log += chunk;
    });
    child.stderr?.on("data", (chunk) => {
      log += chunk;
    });
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (child.exitCode != null) throw new Error(`server exited\n${log}`);
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        if (res.ok) break;
      } catch {
        /* not listening yet */
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (Date.now() >= deadline) {
      child.kill("SIGKILL");
      throw new Error(`server did not listen\n${log}`);
    }
    sock = await connectTable(port, "player-host");
    sock.sendRaw(JSON.stringify({ type: "sit", name: "Dad" }));
    const seated = await sock.waitFor((message) => message.type === "state" && message.state.seated);
    if (seated.type !== "state") throw new Error("expected state");
    expect(seated.state.jokers).toBe(false);
  }, 30000);

  afterAll(() => {
    child?.kill("SIGKILL");
  });

  it("rejects an unknown message before it becomes an action", async () => {
    sock.sendRaw(JSON.stringify({ type: "nope" }));
    expect(await nextError(sock)).toBe("Bad message.");
  }, 15000);

  it("rejects a malformed frame", async () => {
    sock.sendRaw("{");
    expect(await nextError(sock)).toBe("Bad message.");
  }, 15000);

  it("rejects an oversized frame and does not post chat", async () => {
    const mark = sock.inbox.length;
    sock.sendRaw(JSON.stringify({ type: "chat", text: "a".repeat(20_000) }));
    expect(await nextError(sock)).toBe("Bad message.");
    expect(sock.inbox.slice(mark).some((message) => message.type === "chat-append")).toBe(false);
  }, 15000);

  it("rejects a house-rule payload with the wrong field type and leaves jokers off", async () => {
    sock.sendRaw(JSON.stringify({ type: "setJokers", jokers: "yes" }));
    expect(await nextError(sock)).toBe("Bad message.");
    const mark = sock.inbox.length;
    sock.sendRaw(JSON.stringify({ type: "setName", name: "Dad" }));
    const state = await sock.waitFor(
      (message) => message.type === "state" && sock.inbox.indexOf(message) >= mark,
    );
    if (state.type !== "state") throw new Error("expected state");
    expect(state.state.jokers).toBe(false);
  }, 15000);

  it("rejects a discard whose card id is not a string", async () => {
    sock.sendRaw(JSON.stringify({ type: "discard", cardId: 12 }));
    expect(await nextError(sock)).toBe("Bad message.");
  }, 15000);
});
