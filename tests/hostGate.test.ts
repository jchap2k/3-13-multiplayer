import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Lobby } from "../client/components/Lobby";
import {
  addBotSeat,
  addHumanSeat,
  createRoom,
  removeSeat,
  rollDealer,
  setAcePoints,
  setAutoMove,
  setJokers,
  setWagerRules,
  setWagerStake,
  setWildFaceValue,
  toClientView,
} from "../server/room";
import type { ClientView } from "../shared/types";

function table() {
  const room = createRoom("KITE-3");
  addHumanSeat(room, "dad", "Dad");
  addHumanSeat(room, "ada", "Ada");
  return room;
}

function lobbyHtml(state: ClientView) {
  return renderToStaticMarkup(
    createElement(Lobby, {
      state,
      name: "Ada",
      setName: () => undefined,
      avatar: null,
      onAvatar: () => undefined,
      joinCode: "KITE-3",
      setJoinCode: () => undefined,
      onSit: () => undefined,
      onAddBot: () => undefined,
      onRemove: () => undefined,
      onJokers: () => undefined,
      onAcePoints: () => undefined,
      onWildFaceValue: () => undefined,
      onAutoMove: () => undefined,
      onWagerRules: () => undefined,
      onWagerStake: () => undefined,
      onRoll: () => undefined,
      onStart: () => undefined,
      onNewRoom: () => undefined,
      onLeaveRoom: () => undefined,
      onJoinCode: () => undefined,
      heldInvalidCode: null,
    }),
  );
}

function controlDisabled(html: string, label: string): boolean {
  const at = html.indexOf(label);
  expect(at).toBeGreaterThan(-1);
  const inputAt = html.lastIndexOf("<input", at);
  const buttonAt = html.lastIndexOf("<button", at);
  const start = Math.max(inputAt, buttonAt);
  const tag = html.slice(start, html.indexOf(">", start) + 1);
  return /(?:\s|")disabled(?:=|"|\s|>)/.test(tag);
}

describe("host gates", () => {
  it("lets only the host remove someone else", () => {
    const room = table();
    addBotSeat(room, "Riley");
    const botId = room.seats.find((seat) => seat.isBot)?.id ?? "";
    expect(removeSeat(room, "ada", "dad")).toBe("Only the host can remove another player.");
    expect(room.seats.map((seat) => seat.id)).toEqual(["dad", "ada", botId]);
    expect(removeSeat(room, "ada", botId)).toBe("Only the host can remove another player.");
    expect(room.seats.map((seat) => seat.id)).toEqual(["dad", "ada", botId]);
    expect(removeSeat(room, "ada", "ada")).toBeNull();
    expect(room.seats.map((seat) => seat.id)).toEqual(["dad", botId]);
    expect(removeSeat(room, "dad", botId)).toBeNull();
    expect(room.seats.map((seat) => seat.id)).toEqual(["dad"]);
  });

  it("lets only the host change house rules", () => {
    const room = table();
    expect(setJokers(room, true, "ada")).toBe("Only the host can change house rules.");
    expect(room.jokers).toBe(false);
    expect(setAcePoints(room, 1, "ada")).toBe("Only the host can change house rules.");
    expect(room.acePoints).toBe(15);
    expect(setWildFaceValue(room, false, "ada")).toBe("Only the host can change house rules.");
    expect(room.wildFaceValue).toBe(true);
    expect(setAutoMove(room, true, "ada")).toBe("Only the host can change house rules.");
    expect(room.autoMove).toBe(false);
    expect(setWagerRules(room, true, "ada")).toBe("Only the host can change house rules.");
    expect(room.wagerRules).toBe(false);
    expect(setWagerStake(room, 20, "ada")).toBe("Only the host can change house rules.");
    expect(room.wagerStakeStart).toBe(5);
    expect(setJokers(room, true, "dad")).toBeNull();
    expect(room.jokers).toBe(true);
    expect(setAcePoints(room, 1, "dad")).toBeNull();
    expect(room.acePoints).toBe(1);
    expect(setWildFaceValue(room, false, "dad")).toBeNull();
    expect(room.wildFaceValue).toBe(false);
    expect(setAutoMove(room, true, "dad")).toBeNull();
    expect(room.autoMove).toBe(true);
    expect(setWagerStake(room, 20, "dad")).toBeNull();
    expect(room.wagerStakeStart).toBe(20);
    expect(setWagerRules(room, true, "dad")).toBeNull();
    expect(room.wagerRules).toBe(true);
  });

  it("lets only the host roll the first dealer", () => {
    const room = table();
    expect(rollDealer(room, "ada")).toBe("Only the host can pick the first dealer.");
    expect(room.dealerId).toBeNull();
    expect(rollDealer(room, "dad")).toBeNull();
    expect(room.dealerId).toBeTruthy();
  });

  it("disables guest house-rule controls and leaves the host's enabled", () => {
    const room = table();
    addBotSeat(room, "Riley");
    setWagerRules(room, true);
    const guest = lobbyHtml(toClientView(room, "ada"));
    const host = lobbyHtml(toClientView(room, "dad"));
    const labels = [
      "House: add jokers (2 per deck) as extra permanent wilds",
      "Caught wilds = face value",
      "On: 3 minute (180s) countdown, then the table plays a legal move if a human stalls",
      "On: play-money wager",
      "Aces score 15 (default)",
      "Aces score 1",
      "Pick first dealer",
      "$1",
    ];
    for (const label of labels) {
      expect(controlDisabled(guest, label), label).toBe(true);
      expect(controlDisabled(host, label), label).toBe(false);
    }
    expect(controlDisabled(guest, "write to Stats")).toBe(false);
    expect(guest.match(/>Remove</g)?.length).toBe(1);
    expect(host.match(/>Remove</g)?.length).toBe(2);
  });
});
