import { describe, expect, it } from "vitest";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { fullViewFor } from "../src/fullView.ts";
import { revealFor, roomViewFor } from "../src/replayView.ts";
import { killPlayer } from "../src/death.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameState, RoomId } from "../src/types.ts";
import { giveITrackies, makeSeats, player, testConfig } from "./support.ts";

// The minimap follows the iTrackie, not the body (owner, 2026-12-22, #802). p0 looks from the refectory.

const HERE = "REFECTORY";
const LAB = "LABORATORY";
const BAY = "SICK_BAY";

function ship(actopi: boolean, p1: RoomId, p2: RoomId = LAB): GameState {
  const s = createGame(makeSeats(3), testConfig(), 3);
  player(s, "p0").room = HERE;
  player(s, "p1").room = p1;
  player(s, "p2").room = p2;
  s.bios.actopi = actopi;
  return giveITrackies(s);
}
const trackieOf = (s: GameState, id: string) => s.items.find((i) => i.type === ITRACKIE_ITEM && i.owner === id)!;
/** Leaves `id`'s iTrackie on the floor of `room`. */
function leave(s: GameState, id: string, room: RoomId): GameState {
  trackieOf(s, id).at = { kind: "room", id: room };
  return s;
}
function lose(s: GameState, id: string): GameState {
  s.items = s.items.filter((i) => i !== trackieOf(s, id));
  return s;
}
const seen = (s: GameState, viewer = "p0") => {
  const v = viewFor(s, viewer);
  return { p1: v.players.find((p) => p.id === "p1")?.room, dots: v.unidentified, invalid: v.invalidMarkers };
};
const p1Character = (s: GameState) => player(s, "p1").character;

describe("minimap markers follow the iTrackie", () => {
  it("places someone elsewhere where their iTrackie is: carried, dropped or broken", () => {
    expect(seen(ship(true, LAB)).p1).toBe(LAB);
    const dropped = leave(ship(true, LAB), "p1", BAY);
    expect(seen(dropped)).toEqual({ p1: BAY, dots: [], invalid: [] });
    trackieOf(dropped, "p1").broken = true;
    expect(seen(dropped).p1).toBe(BAY);
    expect(seen(leave(ship(false, LAB), "p1", BAY))).toEqual({ p1: undefined, dots: [LAB, BAY].sort(), invalid: [] });
  });

  it("doesn't place someone elsewhere whose iTrackie is gone, but still shows them in your room", () => {
    expect(seen(lose(ship(true, LAB), "p1"))).toEqual({ p1: undefined, dots: [], invalid: [] });
    expect(seen(lose(ship(false, LAB), "p1")).dots).toEqual([LAB]); // p2's only
    expect(seen(lose(ship(true, HERE), "p1")).p1).toBe(HERE);
  });

  it("someone in your room with their iTrackie elsewhere: both places with ACTOPI, a plain dot without", () => {
    const on = leave(ship(true, HERE), "p1", BAY);
    expect(seen(on)).toEqual({ p1: HERE, dots: [], invalid: [{ room: BAY, character: p1Character(on) }] });
    expect(seen(leave(ship(false, HERE), "p1", BAY))).toEqual({ p1: HERE, dots: [LAB, BAY].sort(), invalid: [] });
  });

  it("an iTrackie in your room without its owner is invalid, and names them only with ACTOPI", () => {
    const on = leave(ship(true, BAY), "p1", HERE);
    expect(seen(on)).toEqual({ p1: undefined, dots: [], invalid: [{ room: HERE, character: p1Character(on) }] });
    const off = leave(ship(false, BAY), "p1", HERE);
    expect(seen(off)).toEqual({ p1: undefined, dots: [LAB], invalid: [{ room: HERE }] });
    // The item itself is public and named after its owner, ACTOPI on or off (#916).
    for (const s of [on, off]) expect(viewFor(s, "p0").roomItems.map((i) => i.ownerCharacter)).toEqual([p1Character(s)]);
  });

  it("follows an iTrackie someone else carries, a hostile included, and is gone in pirate loot (#916)", () => {
    const carried = ship(true, BAY);
    trackieOf(carried, "p1").at = { kind: "player", id: "p2" };
    expect(seen(carried)).toEqual({ p1: LAB, dots: [], invalid: [] });
    player(carried, "p2").room = HERE; // the carrier in sight, the owner not
    expect(seen(carried)).toEqual({ p1: undefined, dots: [], invalid: [{ room: HERE, character: p1Character(carried) }] });
    const owner = ship(true, HERE); // the owner in sight, the carrier not
    trackieOf(owner, "p1").at = { kind: "player", id: "p2" };
    expect(seen(owner)).toEqual({ p1: HERE, dots: [], invalid: [{ room: LAB, character: p1Character(owner) }] });
    const stolen = ship(true, LAB);
    stolen.hostiles.push({ id: "hostile:1", kind: "pirate", room: BAY, hp: 5, maxHp: 5, ap: 0, maxAp: 0, mp: 0, maxMp: 0 });
    trackieOf(stolen, "p1").at = { kind: "hostile", id: "hostile:1" };
    expect(seen(stolen)).toEqual({ p1: BAY, dots: [], invalid: [] });
    expect(seen(lose(stolen, "p1")).p1).toBeUndefined();
  });

  it("without an iTrackie of your own: no invalid markers, and nobody elsewhere", () => {
    for (const actopi of [true, false]) {
      expect(seen(lose(leave(ship(actopi, BAY), "p1", HERE), "p0"))).toEqual({ p1: undefined, dots: [], invalid: [] });
      expect(seen(lose(leave(ship(actopi, HERE), "p1", BAY), "p0"))).toEqual({ p1: HERE, dots: [], invalid: [] });
    }
  });

  it("leak: with neither in your room, the view is the same wherever the owner really is", () => {
    for (const actopi of [true, false]) {
      const withIt = viewFor(leave(ship(actopi, BAY), "p1", BAY), "p0");
      expect(viewFor(leave(ship(actopi, LAB), "p1", BAY), "p0")).toEqual(withIt);
      expect(viewFor(leave(ship(actopi, "COMMAND_CENTER"), "p1", BAY), "p0")).toEqual(withIt);
    }
  });

  it("leak: an owner away from an iTrackie in your room, or ejected into space, looks the same as one anywhere else", () => {
    for (const actopi of [true, false]) {
      for (const at of [HERE, BAY]) {
        const inLab = viewFor(leave(ship(actopi, LAB), "p1", at), "p0");
        for (const real of ["COMMAND_CENTER", "SPACE:p1"]) expect(viewFor(leave(ship(actopi, real), "p1", at), "p0")).toEqual(inLab);
      }
    }
  });

  it("a comatose viewer sees no markers", () => {
    const s = leave(ship(true, BAY), "p1", HERE);
    player(s, "p0").statusCycles.coma = 2;
    expect(seen(s)).toEqual({ p1: undefined, dots: [], invalid: [] });
  });

  it("iTrackies in space or lost on a planet stay off the map", () => {
    for (const place of ["SPACE:p1", "LOST:p1"]) {
      expect(seen(leave(ship(true, HERE), "p1", place)).invalid).toEqual([]);
      expect(seen(leave(ship(false, HERE), "p1", place)).dots).toEqual([LAB]);
    }
    expect(seen(ship(true, "SPACE:p1")).p1).toBeUndefined();
  });

  it("the dead have no marker, and see none", () => {
    const s = leave(ship(true, LAB), "p1", HERE);
    killPlayer(s, player(s, "p1"), "injury");
    expect(seen(s)).toEqual({ p1: undefined, dots: [], invalid: [] });
    expect(seen(s, "p1").invalid).toEqual([]);
    expect(viewFor(s, "p1").unidentified).toEqual([]);
  });
});

describe("replays", () => {
  it("all-seeing shows both places for everyone away from their iTrackie, even with ACTOPI off", () => {
    const s = leave(leave(ship(false, LAB), "p1", BAY), "p0", "COMMAND_CENTER");
    const full = fullViewFor(s, null);
    const invalid = [
      { room: "COMMAND_CENTER", character: player(s, "p0").character },
      { room: BAY, character: p1Character(s) },
    ];
    for (const view of [revealFor(full, "p0").view, roomViewFor(full, HERE, true).view]) {
      expect(view.players.find((p) => p.id === "p1")!.room).toBe(LAB);
      expect(view.unidentified).toEqual([]);
      expect(view.invalidMarkers).toEqual(invalid);
    }
  });

  it("a room camera that isn't all-seeing shows what someone there with an iTrackie would see", () => {
    const s = leave(ship(true, BAY), "p1", HERE);
    const { view } = roomViewFor(fullViewFor(s, null), HERE, false);
    expect(view.players.find((p) => p.id === "p1")!.room).toBeUndefined();
    expect(view.invalidMarkers).toEqual([{ room: HERE, character: p1Character(s) }]);
  });
});
