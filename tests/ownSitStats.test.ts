import { once } from "node:events";
import net from "node:net";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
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

function seedStats(file: string) {
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE IF NOT EXISTS sit_stats (
      handle TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      mailbox_id TEXT,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      best_score INTEGER,
      best_score_at INTEGER,
      worst_score INTEGER,
      worst_score_at INTEGER,
      first_out_stars INTEGER NOT NULL DEFAULT 0,
      perfect_sweeps INTEGER NOT NULL DEFAULT 0,
      chips INTEGER NOT NULL DEFAULT 0,
      deleted_at INTEGER
    );
  `);
  const insert = db.prepare(
    `INSERT INTO sit_stats (
      handle, display_name, mailbox_id, wins, losses, best_score, best_score_at,
      worst_score, worst_score_at, first_out_stars, perfect_sweeps, chips, deleted_at
    ) VALUES (?, ?, NULL, ?, 1, 40, 1, 90, 1, 0, 0, 0, NULL)`,
  );
  insert.run("dad", "Dad", 4);
  insert.run("ada", "Ada", 2);
  db.close();
}

type Sock = {
  ws: WebSocket;
  inbox: ServerMessage[];
  send: (message: unknown) => void;
  waitFor: (pred: (message: ServerMessage) => boolean, ms?: number) => Promise<ServerMessage>;
};

async function connectTable(port: number, query: Record<string, string>): Promise<Sock> {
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
  };
}

describe("own sit stats", () => {
  let child: ChildProcess;
  let port = 0;

  beforeAll(async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sit-stats-"));
    const dbFile = path.join(dir, "sit-stats.sqlite");
    seedStats(dbFile);
    port = await freePort();
    child = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "server/index.ts"], {
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: "production",
        SIT_STATS_DB: dbFile,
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
        if (res.ok) return;
      } catch {
        /* not listening yet */
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    child.kill("SIGKILL");
    throw new Error(`server did not listen\n${log}`);
  }, 30000);

  afterAll(() => {
    child?.kill("SIGKILL");
  });

  it("seated Ada cannot wipe Dad", async () => {
    const dad = await connectTable(port, { room: "KITE-41", player: "player-dad" });
    dad.send({ type: "sit", name: "Dad" });
    await dad.waitFor((message) => message.type === "state" && message.state.seated);

    const ada = await connectTable(port, { room: "KITE-41", player: "player-ada" });
    ada.send({ type: "sit", name: "Ada" });
    const seated = await ada.waitFor(
      (message) => message.type === "state" && message.state.players.some((player) => player.name === "Ada"),
    );
    if (seated.type !== "state") throw new Error("expected state");
    expect(seated.state.sitStats.find((row) => row.handle === "dad")?.wins).toBe(4);

    const mark = ada.inbox.length;
    ada.send({ type: "forgetSitStats", handle: "dad", what: "all" });
    const after = await ada.waitFor(
      (message) => message.type === "state" && ada.inbox.indexOf(message) >= mark,
    );
    if (after.type !== "state") throw new Error("expected state");
    expect(after.state.sitStats.find((row) => row.handle === "dad")?.wins).toBe(4);
    expect(after.state.sitStats.find((row) => row.handle === "ada")?.wins).toBe(2);
    const error = [...ada.inbox].reverse().find((message) => message.type === "error");
    expect(error && error.type === "error" ? error.message : "").toMatch(/own/i);

    const ownMark = ada.inbox.length;
    ada.send({ type: "forgetSitStats", handle: "Ada", what: "all" });
    const own = await ada.waitFor(
      (message) => message.type === "state" && ada.inbox.indexOf(message) >= ownMark,
    );
    if (own.type !== "state") throw new Error("expected state");
    expect(own.state.sitStats.find((row) => row.handle === "ada")).toBeUndefined();
    expect(own.state.sitStats.find((row) => row.handle === "dad")?.wins).toBe(4);

    dad.ws.close();
    ada.ws.close();
  }, 20000);
});
