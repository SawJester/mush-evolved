import { describe, expect, it } from "vitest";
import { chatChannels, sendChat } from "../src/chat.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, player, testConfig } from "./support.ts";

// Flying a patrol ship or the Pasiphae in space stands in for the iTrackie in chat, read and post, but not for
// tracking the Daedalus, and not while the ship sits on a planet (owner, 2026-12-18).

const PATROL = "PATROL_SHIP_A_0";
const PASIPHAE = "PATROL_SHIP_AA_1";

function ship(): GameState {
  const s = createGame(makeSeats(3), testConfig(), 42);
  for (const p of s.players) {
    p.room = "REFECTORY";
    p.role = "human";
  }
  s.phase = "playing";
  // Nobody has an iTrackie (testConfig hands out none), so only the ship opens the channels.
  s.fires = ["REFECTORY"];
  s.reports.push({ kind: "fire", room: "REFECTORY", by: "p2" });
  return s;
}

function aboard(s: GameState, id: string, room: string) {
  player(s, id).room = room;
  s.patrolShips[room]!.out = true;
}

describe("chat while flying a ship", () => {
  it("opens global chat aboard a patrol ship or the Pasiphae in flight, and posting works", () => {
    const s = ship();
    expect(chatChannels(s, player(s, "p0"))).not.toContain("global");
    aboard(s, "p0", PATROL);
    aboard(s, "p1", PASIPHAE);
    expect(chatChannels(s, player(s, "p0"))).toContain("global");
    expect(chatChannels(s, player(s, "p1"))).toContain("global");
    expect(viewFor(s, "p0").chatChannels).toContain("global");
    expect(sendChat(s, "p0", "global", "hello").ok).toBe(true);
    // Someone left on the Daedalus without an iTrackie still has none.
    expect(chatChannels(s, player(s, "p2"))).not.toContain("global");
  });

  it("gives no chat on a planet, nor in a docked ship's room, nor in a destroyed one", () => {
    const s = ship();
    aboard(s, "p0", PASIPHAE);
    s.patrolShips[PASIPHAE]!.onPlanet = "p0";
    expect(chatChannels(s, player(s, "p0"))).not.toContain("global");
    s.patrolShips[PASIPHAE]!.onPlanet = null;
    s.patrolShips[PASIPHAE]!.out = false;
    expect(chatChannels(s, player(s, "p0"))).not.toContain("global");
    s.patrolShips[PASIPHAE]!.out = true;
    s.patrolShips[PASIPHAE]!.destroyed = true;
    expect(chatChannels(s, player(s, "p0"))).not.toContain("global");
  });

  it("does not track the Daedalus without a carried iTrackie, and does with one", () => {
    const without = ship();
    aboard(without, "p0", PATROL);
    expect(viewFor(without, "p0").burningRooms).toEqual([]);
    const carrying = ship();
    carrying.items.push({ id: "it", type: ITRACKIE_ITEM, at: { kind: "player", id: "p0" }, privateTo: "p0" });
    aboard(carrying, "p0", PATROL);
    expect(viewFor(carrying, "p0").burningRooms).toEqual(["REFECTORY"]);
  });
});
