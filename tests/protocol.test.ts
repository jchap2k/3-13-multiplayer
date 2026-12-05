import { describe, expect, it } from "vitest";
import { createRoom, toClientView } from "../server/room";
import {
  MAX_CLIENT_MESSAGE_CHARS,
  parseClientMessage,
  parseClientPayload,
  parseServerMessage,
  parseServerPayload,
} from "../shared/protocol";
import type { ClientMessage } from "../shared/types";

const samples: ClientMessage[] = [
  { type: "hello", playerId: "p1", name: "Ada", avatar: "cat", learning: false },
  { type: "hello", playerId: "p1", sessionSecret: "seat-secret" },
  { type: "join", roomCode: "KITE-7" },
  { type: "newRoom" },
  { type: "setName", name: "Ada" },
  { type: "sit", name: "Ada", avatar: "fox", learning: true },
  { type: "setLearning", learning: false },
  { type: "setAvatar", avatar: "oak" },
  { type: "stand" },
  { type: "addBot", name: "Riley" },
  { type: "removePlayer", playerId: "p2" },
  { type: "setJokers", jokers: true },
  { type: "setAcePoints", acePoints: 1 },
  { type: "setAcePoints", acePoints: 15 },
  { type: "setWildFaceValue", wildFaceValue: false },
  { type: "setAutoMove", autoMove: true },
  { type: "setWagerRules", wagerRules: true },
  { type: "setWagerStake", stake: 20 },
  { type: "rollDealer" },
  { type: "startGame" },
  { type: "drawStock" },
  { type: "takeDiscard" },
  { type: "discard", cardId: "0-3H" },
  { type: "goOut", cardId: "0-3H" },
  { type: "nextRound" },
  { type: "rematch" },
  { type: "endGame" },
  { type: "setBotPlay", playerId: "p2", on: true },
  { type: "forgetSitStats", handle: "ada", what: "all" },
  { type: "chat", text: "hi", name: "Ada" },
];

describe("client message parse", () => {
  it("accepts each client message and drops an unknown type", () => {
    for (const sample of samples) {
      expect(parseClientMessage(sample)).toEqual(sample);
      expect(parseClientPayload(JSON.stringify(sample))).toEqual(sample);
    }
    expect(parseClientMessage({ type: "nope" })).toBeNull();
    expect(parseClientMessage({ type: "sit" })).toBeNull();
    expect(parseClientMessage({ type: "setJokers", jokers: "yes" })).toBeNull();
    expect(parseClientMessage({ type: "setAcePoints", acePoints: 2 })).toBeNull();
    expect(parseClientMessage({ type: "discard", cardId: 12 })).toBeNull();
    expect(parseClientMessage({ type: "hello", playerId: "p1", sessionSecret: 1 })).toBeNull();
    expect(parseClientMessage(null)).toBeNull();
    expect(parseClientPayload("{")).toBeNull();
    expect(parseClientPayload("x".repeat(MAX_CLIENT_MESSAGE_CHARS + 1))).toBeNull();
  });
});

describe("server message parse", () => {
  it("accepts a real table view and rejects an unknown frame", () => {
    const state = toClientView(createRoom("KITE-8"), "guest");
    const wrapped = { type: "state" as const, state };
    expect(parseServerMessage(wrapped)).toEqual(wrapped);
    expect(parseServerPayload(JSON.stringify(wrapped))).toEqual(wrapped);
    expect(parseServerMessage({ type: "error", message: "Bad message." })).toEqual({
      type: "error",
      message: "Bad message.",
    });
    expect(
      parseServerMessage({
        type: "hello-ok",
        playerId: "p",
        roomCode: "KITE-8",
        createdAt: 1,
        resumed: false,
      }),
    ).toEqual({
      type: "hello-ok",
      playerId: "p",
      roomCode: "KITE-8",
      createdAt: 1,
      resumed: false,
    });
    const chat = { id: "1", playerId: "p", name: "Ada", text: "hi", at: 1 };
    expect(parseServerMessage({ type: "chat", messages: [chat] })).toEqual({
      type: "chat",
      messages: [chat],
    });
    expect(parseServerMessage({ type: "chat-append", message: chat })).toEqual({
      type: "chat-append",
      message: chat,
    });
    expect(parseServerMessage({ type: "seat-session", secret: "seat-secret" })).toEqual({
      type: "seat-session",
      secret: "seat-secret",
    });
    expect(parseServerMessage({ type: "seat-session" })).toBeNull();
    expect(parseServerMessage({ type: "nope" })).toBeNull();
    expect(parseServerMessage({ type: "state", state: null })).toBeNull();
    expect(parseServerPayload("{")).toBeNull();
  });
});
