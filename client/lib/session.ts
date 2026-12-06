import type { RoomEpoch } from "@shared/resume";

export const TABLE_SESSION_KEY = "tt-table-session";

export type TableSession = {
  roomCode: string;
  playerId: string;
  createdAt: number;
  sessionSecret?: string;
};

export const SEAT_SECRET_KEY = "tt-seat-secret";

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readTableSession(store: Storage | null = localStore()): TableSession | null {
  if (!store) return null;
  try {
    const raw = store.getItem(TABLE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TableSession>;
    if (!parsed.roomCode || !parsed.playerId || typeof parsed.createdAt !== "number") return null;
    const sessionSecret =
      typeof parsed.sessionSecret === "string" && parsed.sessionSecret.trim()
        ? parsed.sessionSecret
        : undefined;
    return {
      roomCode: String(parsed.roomCode).trim().toUpperCase(),
      playerId: String(parsed.playerId),
      createdAt: parsed.createdAt,
      ...(sessionSecret ? { sessionSecret } : {}),
    };
  } catch {
    return null;
  }
}

export function writeTableSession(session: TableSession, store: Storage | null = localStore()) {
  if (!store) return;
  store.setItem(TABLE_SESSION_KEY, JSON.stringify(session));
}

export function readSeatSecret(store: Storage | null = localStore()): string {
  if (!store) return "";
  const raw = store.getItem(SEAT_SECRET_KEY);
  return raw?.trim() ? raw : "";
}

export function writeSeatSecret(secret: string, store: Storage | null = localStore()) {
  if (!store || !secret) return;
  store.setItem(SEAT_SECRET_KEY, secret);
}

export function clearTableSession(store: Storage | null = localStore()) {
  store?.removeItem(TABLE_SESSION_KEY);
}

export function sessionEpoch(session: TableSession | null | undefined): RoomEpoch | null {
  if (!session) return null;
  return { code: session.roomCode, createdAt: session.createdAt };
}