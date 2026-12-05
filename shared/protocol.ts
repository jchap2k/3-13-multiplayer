import type { ChatMessage } from "./chat.js";
import type { ClientMessage, ClientView, ServerMessage } from "./types.js";

export const MAX_CLIENT_MESSAGE_CHARS = 16 * 1024;
export const MAX_SERVER_MESSAGE_CHARS = 1_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

function optionalString(value: unknown, max: number): { ok: true; value?: string } | { ok: false } {
  if (value === undefined) return { ok: true };
  if (!isString(value, max)) return { ok: false };
  return { ok: true, value };
}

function optionalBoolean(value: unknown): { ok: true; value?: boolean } | { ok: false } {
  if (value === undefined) return { ok: true };
  if (typeof value !== "boolean") return { ok: false };
  return { ok: true, value };
}

export function parseClientMessage(value: unknown): ClientMessage | null {
  if (!isRecord(value) || typeof value.type !== "string") return null;
  switch (value.type) {
    case "hello": {
      if (!isString(value.playerId, 80)) return null;
      const name = optionalString(value.name, 64);
      const avatar = optionalString(value.avatar, 32);
      const learning = optionalBoolean(value.learning);
      const sessionSecret = optionalString(value.sessionSecret, 128);
      if (!name.ok || !avatar.ok || !learning.ok || !sessionSecret.ok) return null;
      return {
        type: "hello",
        playerId: value.playerId,
        ...(name.value !== undefined ? { name: name.value } : {}),
        ...(avatar.value !== undefined ? { avatar: avatar.value } : {}),
        ...(learning.value !== undefined ? { learning: learning.value } : {}),
        ...(sessionSecret.value !== undefined ? { sessionSecret: sessionSecret.value } : {}),
      };
    }
    case "join":
      return isString(value.roomCode, 32) ? { type: "join", roomCode: value.roomCode } : null;
    case "newRoom":
      return { type: "newRoom" };
    case "setName":
      return isString(value.name, 64) ? { type: "setName", name: value.name } : null;
    case "sit": {
      if (!isString(value.name, 64)) return null;
      const avatar = optionalString(value.avatar, 32);
      const learning = optionalBoolean(value.learning);
      if (!avatar.ok || !learning.ok) return null;
      return {
        type: "sit",
        name: value.name,
        ...(avatar.value !== undefined ? { avatar: avatar.value } : {}),
        ...(learning.value !== undefined ? { learning: learning.value } : {}),
      };
    }
    case "setLearning":
      return typeof value.learning === "boolean" ? { type: "setLearning", learning: value.learning } : null;
    case "setAvatar":
      return isString(value.avatar, 32) ? { type: "setAvatar", avatar: value.avatar } : null;
    case "stand":
      return { type: "stand" };
    case "addBot": {
      const name = optionalString(value.name, 64);
      if (!name.ok) return null;
      return { type: "addBot", ...(name.value !== undefined ? { name: name.value } : {}) };
    }
    case "removePlayer":
      return isString(value.playerId, 80) ? { type: "removePlayer", playerId: value.playerId } : null;
    case "setJokers":
      return typeof value.jokers === "boolean" ? { type: "setJokers", jokers: value.jokers } : null;
    case "setAcePoints":
      return value.acePoints === 1 || value.acePoints === 15
        ? { type: "setAcePoints", acePoints: value.acePoints }
        : null;
    case "setWildFaceValue":
      return typeof value.wildFaceValue === "boolean"
        ? { type: "setWildFaceValue", wildFaceValue: value.wildFaceValue }
        : null;
    case "setAutoMove":
      return typeof value.autoMove === "boolean" ? { type: "setAutoMove", autoMove: value.autoMove } : null;
    case "setWagerRules":
      return typeof value.wagerRules === "boolean"
        ? { type: "setWagerRules", wagerRules: value.wagerRules }
        : null;
    case "setWagerStake":
      return typeof value.stake === "number" && Number.isFinite(value.stake)
        ? { type: "setWagerStake", stake: value.stake }
        : null;
    case "rollDealer":
      return { type: "rollDealer" };
    case "startGame":
      return { type: "startGame" };
    case "drawStock":
      return { type: "drawStock" };
    case "takeDiscard":
      return { type: "takeDiscard" };
    case "discard":
      return isString(value.cardId, 40) ? { type: "discard", cardId: value.cardId } : null;
    case "goOut":
      return isString(value.cardId, 40) ? { type: "goOut", cardId: value.cardId } : null;
    case "nextRound":
      return { type: "nextRound" };
    case "rematch":
      return { type: "rematch" };
    case "endGame":
      return { type: "endGame" };
    case "setBotPlay":
      return isString(value.playerId, 80) && typeof value.on === "boolean"
        ? { type: "setBotPlay", playerId: value.playerId, on: value.on }
        : null;
    case "forgetSitStats":
      return isString(value.handle, 64) &&
        (value.what === "worst" || value.what === "all" || value.what === "restoreWorst")
        ? { type: "forgetSitStats", handle: value.handle, what: value.what }
        : null;
    case "chat": {
      if (!isString(value.text, 1_000)) return null;
      const name = optionalString(value.name, 64);
      if (!name.ok) return null;
      return { type: "chat", text: value.text, ...(name.value !== undefined ? { name: name.value } : {}) };
    }
    default:
      return null;
  }
}

export function parseClientPayload(raw: string): ClientMessage | null {
  if (raw.length > MAX_CLIENT_MESSAGE_CHARS) return null;
  try {
    return parseClientMessage(JSON.parse(raw));
  } catch {
    return null;
  }
}

function isChatMessage(value: unknown): value is ChatMessage {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.playerId === "string" &&
    typeof value.name === "string" &&
    typeof value.text === "string" &&
    typeof value.at === "number"
  );
}

function isClientView(value: unknown): value is ClientView {
  if (!isRecord(value)) return false;
  return (
    typeof value.roomCode === "string" &&
    typeof value.youId === "string" &&
    typeof value.phase === "string" &&
    typeof value.yourTurn === "boolean" &&
    typeof value.isHost === "boolean" &&
    typeof value.seated === "boolean" &&
    Array.isArray(value.yourHand) &&
    Array.isArray(value.players) &&
    Array.isArray(value.goOutCardIds)
  );
}

export function parseServerMessage(value: unknown): ServerMessage | null {
  if (!isRecord(value) || typeof value.type !== "string") return null;
  switch (value.type) {
    case "state":
      return isClientView(value.state) ? { type: "state", state: value.state } : null;
    case "error":
      return typeof value.message === "string" ? { type: "error", message: value.message } : null;
    case "hello-ok":
      return typeof value.playerId === "string" &&
        typeof value.roomCode === "string" &&
        typeof value.createdAt === "number" &&
        typeof value.resumed === "boolean"
        ? {
            type: "hello-ok",
            playerId: value.playerId,
            roomCode: value.roomCode,
            createdAt: value.createdAt,
            resumed: value.resumed,
          }
        : null;
    case "chat":
      return Array.isArray(value.messages) && value.messages.every(isChatMessage)
        ? { type: "chat", messages: value.messages }
        : null;
    case "chat-append":
      return isChatMessage(value.message) ? { type: "chat-append", message: value.message } : null;
    case "seat-session":
      return isString(value.secret, 128) ? { type: "seat-session", secret: value.secret } : null;
    default:
      return null;
  }
}

export function parseServerPayload(raw: string): ServerMessage | null {
  if (raw.length > MAX_SERVER_MESSAGE_CHARS) return null;
  try {
    return parseServerMessage(JSON.parse(raw));
  } catch {
    return null;
  }
}
