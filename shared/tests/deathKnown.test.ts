// When a death becomes known (#464; owner, 2026-12-06, 2026-12-22 and 2026-12-27; rules-design.md "Unknown deaths"):
// what waits for it, what doesn't, and what someone who doesn't know sees.

import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { deathBecameKnown, killPlayer } from "../src/death.ts";
import { fullViewFor, perspective } from "../src/fullView.ts";
import { CORPSE_ITEM, ITRACKIE_ITEM } from "../src/itemIds.ts";
import { swapMinds } from "../src/mind.ts";
import { publicSpectatorView } from "../src/publicSpectator.ts";
import { revealFor, roomViewFor } from "../src/replayView.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { CharacterId } from "../src/characters.ts";
import type { Action, GameState, PlayerId, PlayerView, RoomId } from "../src/types.ts";
import { endGame } from "../src/victory.ts";
import { clone, giveITrackies, makeSeats, must, player, testConfig } from "./support.ts";

const NEXUS = "NEXUS_ROOM";
const LAB = "LABORATORY";
const BAY = "SICK_BAY";
const HERE = "REFECTORY";
const FEAR = DEFAULT_CONFIG.glory.MUSH_FEAR.points;
const KILL = DEFAULT_CONFIG.glory.MUSHICIDE.points;
const CAST: CharacterId[] = ["hua", "gioele", "janice", "paola", "ian", "terrence"];

/** p0 a human NERON Admin in the Nexus, p1 Gioele, p4 and p5 alpha Mush; everyone else in the laboratory. BIOS announcements off. */
function ship(): GameState {
  const s = createGame(makeSeats(6), testConfig({ mushCount: 2, characterModifiers: {} }), 5, { p4: "mush", p5: "mush" });
  s.players.forEach((p, i) => {
    p.character = CAST[i]!;
    p.room = p.id === "p0" ? NEXUS : LAB;
    p.alpha = p.role === "mush";
  });
  s.titles.neron_admin = "p0";
  s.bios.death_announcements = false;
  return giveITrackies(s);
}
const biosOn = (s: GameState): GameState => {
  const action: Action = { type: "set_bios", equipment: `${NEXUS}:NERON_BIOS_TERM`, option: "death_announcements", value: true };
  return must(applyAction(s, "p0", action));
};
const kill = (s: GameState, id: PlayerId, killer?: PlayerId) => killPlayer(s, player(s, id), "assassinated", killer === undefined ? undefined : player(s, killer));
const announced = (s: GameState) => s.chat.filter((m) => m.system?.key.startsWith("died") || m.system?.key.startsWith("traded")).map((m) => [m.system!.key, m.system!.params?.name]);

describe("a death becomes known", () => {
  it("at once when NERON announces it", () => {
    const s = ship();
    s.bios.death_announcements = true;
    kill(s, "p2");
    expect(player(s, "p2").deathUnknown).toBeUndefined();
    expect(announced(s)).toEqual([["diedHuman", "janice"]]);
  });

  it("not in a defaced room, nor with announcements off", () => {
    const off = ship();
    kill(off, "p2");
    const defaced = ship();
    defaced.bios.death_announcements = true;
    defaced.deloggedRooms.push(LAB);
    kill(defaced, "p2");
    for (const s of [off, defaced]) {
      expect(player(s, "p2").deathUnknown).toBe(true);
      expect(announced(s)).toEqual([]);
    }
  });

  it("at once for a trade, whatever the BIOS and in a defaced room, with Gioele's glory", () => {
    const s = ship();
    s.deloggedRooms.push(LAB);
    killPlayer(s, player(s, "p4"), "traded");
    expect(announced(s)).toEqual([["tradedMush", "ian"]]);
    expect(player(s, "p4").deathUnknown).toBeUndefined();
    expect(player(s, "p1").glory).toMatchObject({ score: FEAR, asHuman: FEAR, sealed: {} });
  });

  it("when the BIOS turns announcements back on: each once, in the order they died, with or without a body", () => {
    const s = ship();
    player(s, "p2").room = "PATROL_SHIP_A_0";
    s.deloggedRooms.push(LAB);
    kill(s, "p5");
    kill(s, "p3");
    killPlayer(s, player(s, "p2"), "patrol_ship_explosion");
    s.items = s.items.filter((i) => i.type !== CORPSE_ITEM);
    const order = [["diedMush", "terrence"], ["diedHuman", "paola"], ["diedHuman", "janice"]];
    const on = biosOn(s);
    expect(announced(on)).toEqual(order);
    expect(on.players.some((p) => p.deathUnknown)).toBe(false);
    on.bios.death_announcements = false;
    expect(announced(biosOn(on))).toEqual(order);
  });
});

describe("what waits for it", () => {
  it("morale and sanity, paid once and only by those alive then; witnesses and the killer pay at the death", () => {
    const { witnessLoss, killLoss, deathLoss, start } = DEFAULT_CONFIG.sanity;
    const s = ship();
    player(s, "p2").statuses.push("pregnant");
    const morale = player(s, "p0").morale;
    kill(s, "p2", "p1");
    expect(player(s, "p0")).toMatchObject({ morale, sanity: start });
    expect(player(s, "p1")).toMatchObject({ morale, sanity: start - witnessLoss - killLoss, witnessedDeath: true, killedHuman: true });
    kill(s, "p3");
    const p3 = { morale: player(s, "p3").morale, sanity: player(s, "p3").sanity };
    const on = biosOn(s);
    const cost = 2 * s.config.death.moraleLoss + s.config.share.pregnancy.deathMoraleLoss;
    expect(player(on, "p0")).toMatchObject({ morale: morale - cost, sanity: start - 2 * deathLoss });
    expect(player(on, "p3")).toMatchObject(p3);
    on.bios.death_announcements = false;
    expect(player(biosOn(on), "p0").morale).toBe(morale - cost);
  });

  it("only the known death's glory is released, on the earner's new body after a Transfer, or once dead", () => {
    const s = ship();
    s.bios.death_announcements = true;
    s.deloggedRooms.push(LAB);
    kill(s, "p4", "p1");
    kill(s, "p5", "p1");
    expect(player(s, "p1").glory).toMatchObject({ score: 0, asHuman: 0, sealed: { MUSHICIDE: { n: 2 }, MUSH_FEAR: { n: 2 } } });
    swapMinds(s, player(s, "p1"), player(s, "p3"));
    kill(s, "p3");
    deathBecameKnown(s, player(s, "p4"));
    deathBecameKnown(s, player(s, "p4"));
    expect(player(s, "p3").glory).toMatchObject({
      score: KILL + FEAR,
      asHuman: KILL + FEAR,
      byCause: { MUSHICIDE: { n: 1, points: KILL }, MUSH_FEAR: { n: 1, points: FEAR } },
      sealed: { MUSHICIDE: { n: 1, points: KILL }, MUSH_FEAR: { n: 1, points: FEAR } },
    });
    expect(player(s, "p1").glory.score).toBe(0);
    // The other settles at the end, once.
    endGame(s, "humans", "sol");
    expect(player(s, "p3").glory.byCause.MUSHICIDE).toEqual({ n: 2, points: 2 * KILL, sealed: KILL });
    expect(s.players.some((p) => p.pendingDeathGlory)).toBe(false);
  });

  it("a Mush Gioele's human ledger gains when a human Gioele's would, and an earner converted since keeps theirs", () => {
    const mush = ship();
    player(mush, "p1").role = "mush";
    const human = ship();
    for (const s of [mush, human]) kill(s, "p4");
    expect([mush, human].map((s) => player(s, "p1").glory.asHuman)).toEqual([0, 0]);
    player(human, "p1").role = "mush";
    const [m, h] = [biosOn(mush), biosOn(human)];
    expect(player(m, "p1").glory).toMatchObject({ score: 0, asHuman: FEAR });
    expect(player(h, "p1").glory).toMatchObject({ score: FEAR, asHuman: FEAR, sealed: {} });
  });
});

type Seen = Pick<PlayerView, "players" | "livingAlphaMush" | "unidentified" | "invalidMarkers">;
const crewSeen = ({ players, livingAlphaMush, unidentified, invalidMarkers }: Seen): Seen => ({ players, livingAlphaMush, unidentified, invalidMarkers });

/** p0 in the refectory with p3; the alpha Mush p4 in the laboratory, not ready, then dead there. */
function deadElsewhere(actopi: boolean): { living: GameState; dead: GameState } {
  const living = ship();
  living.bios.actopi = actopi;
  for (const id of ["p0", "p3"]) player(living, id).room = HERE;
  const dead = clone(living);
  player(living, "p4").ready = true; // an unknown-dead player always shows as ready
  kill(dead, "p4");
  return { living, dead };
}

describe("leak: an unknown death looks like a living player", () => {
  for (const actopi of [true, false]) {
    it(`to a living human, a room-public camera and a spectator (ACTOPI ${actopi ? "on" : "off"})`, () => {
      const { living, dead } = deadElsewhere(actopi);
      expect(crewSeen(viewFor(dead, "p0"))).toEqual(crewSeen(viewFor(living, "p0")));
      const [l, d] = [fullViewFor(living, null), fullViewFor(dead, null)];
      expect(crewSeen(perspective(d, "p0"))).toEqual(crewSeen(perspective(l, "p0")));
      expect(crewSeen(roomViewFor(d, HERE, false).view)).toEqual(crewSeen(roomViewFor(l, HERE, false).view));
      expect(crewSeen(publicSpectatorView(d, HERE)!)).toEqual(crewSeen(publicSpectatorView(l, HERE)!));
      // Still so once the game has ended: `crew` reveals it there.
      endGame(living, "humans", "sol");
      endGame(dead, "humans", "sol");
      player(living, "p4").ready = true;
      expect(viewFor(dead, "p0").players).toEqual(viewFor(living, "p0").players);
    });
  }

  it("while the Mush, the dead and an all-seeing replay see the truth", () => {
    const { dead } = deadElsewhere(true);
    kill(dead, "p2");
    const full = fullViewFor(dead, null);
    const views: Seen[] = [viewFor(dead, "p5"), viewFor(dead, "p2"), revealFor(full, "p0").view, roomViewFor(full, HERE, true).view];
    for (const v of views) {
      const p4 = v.players.find((p) => p.id === "p4")!;
      expect(p4).toMatchObject({ alive: false, ready: false, mush: true });
      expect(p4.room).toBeUndefined();
      expect(v.livingAlphaMush).toBe(1);
      expect(v.invalidMarkers.some((m) => m.character === "ian")).toBe(false);
    }
  });

  it("the bookkeeping is in nobody's view, the dead player's included", () => {
    const { dead } = deadElsewhere(true);
    for (const p of dead.players) expect(JSON.stringify(viewFor(dead, p.id))).not.toMatch(/deathUnknown|pendingDeathGlory/);
  });

  it("everyone sees it once known", () => {
    const { dead } = deadElsewhere(true);
    player(dead, "p0").room = NEXUS;
    const v = viewFor(biosOn(dead), "p0");
    expect(v.players.find((p) => p.id === "p4")).toMatchObject({ alive: false, ready: false, mush: true });
    expect(v.livingAlphaMush).toBe(1);
  });
});

describe("the dead player's iTrackie on the minimap", () => {
  /** p0 in the refectory; p2 dies in `at`, their iTrackie then lying in `trackie`. */
  function died(actopi: boolean, at: RoomId, trackie: RoomId): GameState {
    const s = ship();
    s.bios.actopi = actopi;
    player(s, "p0").room = HERE;
    player(s, "p2").room = at;
    kill(s, "p2");
    s.items.find((i) => i.type === ITRACKIE_ITEM && i.owner === "p2")!.at = { kind: "room", id: trackie };
    return s;
  }
  const marker = (s: GameState) => {
    const v = viewFor(s, "p0");
    return { room: v.players.find((p) => p.id === "p2")!.room, dot: v.unidentified.includes(BAY), invalid: v.invalidMarkers };
  };

  it("stays where the iTrackie is, on a floor or carried", () => {
    expect(marker(died(true, LAB, BAY))).toEqual({ room: BAY, dot: false, invalid: [] });
    expect(marker(died(false, LAB, BAY))).toEqual({ room: undefined, dot: true, invalid: [] });
    const carried = died(true, LAB, LAB);
    player(carried, "p3").room = BAY;
    carried.items.find((i) => i.type === ITRACKIE_ITEM && i.owner === "p2")!.at = { kind: "player", id: "p3" };
    expect(marker(carried).room).toBe(BAY);
  });

  it("is wrong in a room you see into, whether they died there or not", () => {
    for (const at of [HERE, LAB]) {
      expect(marker(died(true, at, HERE))).toEqual({ room: undefined, dot: false, invalid: [{ room: HERE, character: "janice" }] });
      expect(marker(died(false, at, HERE))).toEqual({ room: undefined, dot: false, invalid: [{ room: HERE }] });
    }
  });

  it("is wrong elsewhere while you see their body, with ACTOPI on; a plain dot without", () => {
    expect(marker(died(true, HERE, BAY))).toEqual({ room: undefined, dot: false, invalid: [{ room: BAY, character: "janice" }] });
    expect(marker(died(false, HERE, BAY))).toEqual({ room: undefined, dot: true, invalid: [] });
    // Hidden by someone else: you no longer see it.
    const hidden = died(true, HERE, BAY);
    hidden.items.find((i) => i.type === CORPSE_ITEM)!.hiddenBy = "p3";
    expect(marker(hidden).room).toBe(BAY);
  });

  it("is wrong elsewhere while you carry their body, but not while someone else does", () => {
    const carriedBy = (id: PlayerId, actopi: boolean) => {
      const s = died(actopi, HERE, BAY);
      player(s, "p3").room = HERE;
      s.items.find((i) => i.type === CORPSE_ITEM)!.at = { kind: "player", id };
      return marker(s);
    };
    expect(carriedBy("p0", true)).toEqual({ room: undefined, dot: false, invalid: [{ room: BAY, character: "janice" }] });
    expect(carriedBy("p0", false)).toEqual({ room: undefined, dot: true, invalid: [] });
    expect(carriedBy("p3", true)).toEqual({ room: BAY, dot: false, invalid: [] });
  });

  it("goes once the death is known, wherever the iTrackie is", () => {
    for (const actopi of [true, false])
      for (const at of [HERE, BAY]) {
        const s = died(actopi, HERE, at);
        delete player(s, "p2").deathUnknown;
        expect(marker(s)).toEqual({ room: undefined, dot: false, invalid: [] });
      }
  });
});
