import { once } from "node:events";
import net from "node:net";
import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { addHumanSeat, createRoom, toClientView } from "../server/room";
import type { ClientView, ServerMessage } from "../shared/types";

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

type TableSocket = {
  ws: WebSocket;
  inbox: ServerMessage[];
  send: (message: unknown) => void;
  waitFor: (pred: (message: ServerMessage) => boolean, ms?: number) => Promise<ServerMessage>;
  latestState: () => ClientView | null;
};

async function connectTable(port: number, query: Record<string, string>): Promise<TableSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?${new URLSearchParams(query)}`);
  const inbox: ServerMessage[] = [];
  let notify: (() => void) | null = null;
  ws.on("message", (data) => {
    inbox.push(JSON.parse(String(data)) as ServerMessage);
    notify?.();
    notify = null;
  });
  await once(ws, "open");
  return {
    ws,
    inbox,
    send(message) {
      ws.send(JSON.stringify(message));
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
    latestState() {
      for (let i = inbox.length - 1; i >= 0; i -= 1) {
        const message = inbox[i];
        if (message?.type === "state") return message.state;
      }
      return null;
    },
  };
}

async function startTableServer(port: number): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "server/index.ts"], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
      SIT_STATS_DB: ":memory:",
    },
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
      if (res.ok) return child;
    } catch {
      /* not listening yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  child.kill("SIGKILL");
  throw new Error(`server did not listen\n${log}`);
}

async function seatAndDeal(port: number, room: string, playerId: string, name: string) {
  const sock = await connectTable(port, { room, player: playerId });
  const hello = await sock.waitFor((message) => message.type === "hello-ok");
  if (hello.type !== "hello-ok") throw new Error("expected hello-ok");
  sock.send({ type: "sit", name });
  await sock.waitFor((message) => message.type === "state" && message.state.seated);
  sock.send({ type: "addBot" });
  await sock.waitFor((message) => message.type === "state" && message.state.players.length >= 2);
  sock.send({ type: "startGame" });
  const playing = await sock.waitFor(
    (message) => message.type === "state" && message.state.phase === "playing" && message.state.yourTurn,
  );
  if (playing.type !== "state") throw new Error("expected state");
  return { sock, youId: hello.playerId, hand: playing.state.yourHand };
}

describe("seat session secret", () => {
  let child: ChildProcess;
  let port = 0;

  beforeAll(async () => {
    port = await freePort();
    child = await startTableServer(port);
  }, 30000);

  afterAll(() => {
    child?.kill("SIGKILL");
  });

  it("does not put a seat session secret on ClientView", () => {
    const room = createRoom("KITE-9");
    expect(addHumanSeat(room, "dad", "Dad")).toBeNull();
    const secret = room.seats[0]?.sessionSecret ?? "";
    expect(secret.length).toBeGreaterThan(16);
    const view = toClientView(room, "dad");
    expect(JSON.stringify(view)).not.toContain(secret);
    expect(view.players[0]).not.toHaveProperty("sessionSecret");
  });

  it("guest hello with another player's id gets neither their hand nor yourTurn/actions", async () => {
    const host = await seatAndDeal(port, "KITE-71", "player-dad", "Dad");
    expect(host.hand.length).toBeGreaterThan(0);
    expect(host.sock.latestState()?.yourTurn).toBe(true);

    const sniffed = await connectTable(port, { room: "KITE-71", player: host.youId });
    const sniffedState = await sniffed.waitFor((message) => message.type === "state");
    if (sniffedState.type !== "state") throw new Error("expected state");
    expect(sniffedState.state.yourHand).toEqual([]);
    expect(sniffedState.state.yourTurn).toBe(false);
    expect(sniffedState.state.turnPhase).toBeNull();
    expect(sniffedState.state.goOutCardIds).toEqual([]);
    sniffed.ws.close();

    const guest = await connectTable(port, { room: "KITE-71", player: "player-guest" });
    await guest.waitFor((message) => message.type === "state");
    const mark = guest.inbox.length;
    guest.send({ type: "hello", playerId: host.youId, name: "Dad" });
    const stolen = await guest.waitFor(
      (message) => message.type === "state" && guest.inbox.indexOf(message) >= mark,
    );
    if (stolen.type !== "state") throw new Error("expected state");
    expect(stolen.state.youId).not.toBe(host.youId);
    expect(stolen.state.yourHand).toEqual([]);
    expect(stolen.state.yourHand).not.toEqual(host.hand);
    expect(stolen.state.yourTurn).toBe(false);
    expect(stolen.state.turnPhase).toBeNull();
    expect(stolen.state.goOutCardIds).toEqual([]);
    expect(JSON.stringify(stolen.state)).not.toContain(host.hand[0]?.id ?? "missing-card");

    guest.ws.close();
    host.sock.ws.close();
  }, 20000);

  it("reconnects the real player who presents their session secret", async () => {
    const host = await seatAndDeal(port, "KITE-72", "player-mom", "Mom");
    const secretMsg = await host.sock.waitFor((message) => message.type === "seat-session");
    if (secretMsg.type !== "seat-session") throw new Error("expected seat-session");
    const secret = secretMsg.secret;
    expect(secret.length).toBeGreaterThan(16);
    for (const message of host.sock.inbox) {
      if (message.type === "seat-session") continue;
      expect(JSON.stringify(message)).not.toContain(secret);
    }

    const hand = host.sock.latestState()?.yourHand ?? [];
    expect(hand.length).toBeGreaterThan(0);
    host.sock.ws.close();
    await once(host.sock.ws, "close");

    const again = await connectTable(port, {
      room: "KITE-72",
      player: host.youId,
      session: secret,
    });
    const opened = await again.waitFor((message) => message.type === "state");
    if (opened.type !== "state") throw new Error("expected state");
    expect(opened.state.youId).toBe(host.youId);
    expect(opened.state.yourHand).toEqual(hand);
    expect(opened.state.yourTurn).toBe(true);
    const mark = again.inbox.length;
    again.send({ type: "hello", playerId: host.youId, sessionSecret: secret, name: "Mom" });
    const back = await again.waitFor(
      (message) =>
        message.type === "state" &&
        again.inbox.indexOf(message) >= mark &&
        message.state.yourTurn &&
        message.state.yourHand.length > 0,
    );
    if (back.type !== "state") throw new Error("expected state");
    expect(back.state.youId).toBe(host.youId);
    expect(back.state.yourHand).toEqual(hand);
    expect(back.state.yourTurn).toBe(true);
    expect(JSON.stringify(back.state)).not.toContain(secret);
    again.ws.close();
  }, 20000);
});
