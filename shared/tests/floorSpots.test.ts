// Bodies, support drones and hostile NPCs have cells of their own, and nobody is left standing on a chair's (#800).
import { describe, expect, it } from "vitest";
import { addDisease } from "../src/diseases.ts";
import { damage, killPlayer } from "../src/death.ts";
import { newDrone } from "../src/drones.ts";
import { freeCellNear, liesOnFloor, lyingCellNear, openCell, roomFloor, standingPlaces, terminalChairs, terminalStand } from "../src/floor.ts";
import { cellKey, fromRuns, headCell, toRuns, type Cell } from "../src/floorGeometry.ts";
import { INTRUDER, spawnHostile } from "../src/hostiles.ts";
import { CORPSE_ITEM, SUPPORT_DRONE_ITEM } from "../src/itemIds.ts";
import { itemViewKey } from "../src/itemView.ts";
import { normalizeGame } from "../src/normalizeState.ts";
import { queueAction } from "../src/queue.ts";
import { applyInput } from "../src/replay.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { arrive, cellTaken, occupy, settleSpots, walk } from "../src/spot.ts";
import type { GameState } from "../src/types.ts";
import { clone, makeSeats, must, mustApply, player, testConfig } from "./support.ts";

const ROOM = "LABORATORY", TERMINAL = "LABORATORY:RESEARCH_LAB";
const floor = roomFloor({ equipment: {} }, ROOM)!;
const chair = terminalChairs(ROOM, TERMINAL)[0]!;
const config = testConfig({ maxAp: 99, startAp: 10, manualCycles: true });
const NEXT = config.rooms[ROOM]![0]!;
const steps = (a: Cell, b: Cell) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** p0 to p2 in the laboratory, p3 in the refectory. */
function ship(): GameState {
  const s = createGame(makeSeats(4), config, 3);
  s.players.forEach((p) => (p.room = p.id === "p3" ? "REFECTORY" : ROOM));
  s.items = [];
  return s;
}
const addDrone = (s: GameState, over = {}) => s.items.push({ id: `drone-${s.nextItemId++}`, type: SUPPORT_DRONE_ITEM, at: { kind: "room", id: ROOM }, drone: newDrone(s), ...over });
const cellsOf = (s: GameState) => [...s.items, ...s.hostiles].map((t) => t.spot);
const body = (s: GameState) => s.items.find((i) => i.type === CORPSE_ITEM)!;
const dies = (s: GameState, id = "p1") => {
  killPlayer(s, player(s, id), "injury");
  return body(settleSpots(s)).spot;
};

describe("the floor the rules know", () => {
  it("has every mapped room's cells, with the chairs marked", () => {
    expect(floor.cells.length).toBeGreaterThan(20);
    expect(floor.chairs.has(cellKey(chair))).toBe(true);
    expect(floor.open.some((c) => floor.chairs.has(cellKey(c)))).toBe(false);
    expect(roomFloor({ equipment: {} }, "nowhere")).toBeUndefined();
  });

  it("keeps cells as strips without losing any", () => {
    const cells = [{ x: 3, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 5, y: 1 }, { x: 0, y: 0 }];
    expect(toRuns(cells)).toEqual([[0, 0, 1], [1, 1, 3], [5, 1, 1]]);
    expect(new Set(fromRuns(toRuns(cells)).map(cellKey))).toEqual(new Set(cells.map(cellKey)));
  });

  it("uses a chair only once the rest is taken, and shares only when everything is", () => {
    const filled = [...floor.open];
    const seat = openCell({ equipment: {} }, ROOM, filled, 0)!;
    expect(floor.chairs.has(cellKey(seat))).toBe(true);
    expect(openCell({ equipment: {} }, ROOM, filled.slice(1), 3)).toEqual(filled[0]);
    expect(floor.has(openCell({ equipment: {} }, ROOM, floor.cells, 0)!)).toBe(true);
    expect(freeCellNear({ equipment: {} }, ROOM, floor.open[0]!, floor.cells)).toBeUndefined();
  });
});

describe("bodies, drones and hostile NPCs", () => {
  it("each get a cell apart from each other and from people, off the chairs", () => {
    const s = must(walk(ship(), "p0", floor.open[0]!.x, floor.open[0]!.y, false));
    for (let i = 0; i < 4; i++) addDrone(s), spawnHostile(s, INTRUDER, ROOM);
    const spots = cellsOf(settleSpots(s));
    expect(spots.every((c) => c?.room === ROOM && floor.has(c) && !floor.chairs.has(cellKey(c)))).toBe(true);
    expect(new Set([...spots.map((c) => cellKey(c!)), cellKey(floor.open[0]!)]).size).toBe(9);
  });

  it("keep it whoever comes and goes, and get another in another room", () => {
    const s = ship();
    addDrone(s);
    const settled = settleSpots(s);
    const [before] = cellsOf(settled);
    expect(settleSpots(settled)).toBe(settled);
    settled.players.forEach((p) => (p.room = "REFECTORY"));
    addDrone(settled);
    expect(cellsOf(settleSpots(settled))[0]).toEqual(before);
    settled.items[0]!.at = { kind: "room", id: NEXT };
    expect(cellsOf(settleSpots(settled))[0]!.room).toBe(NEXT);
    settled.items[0]!.at = { kind: "player", id: "p0" };
    expect(cellsOf(settleSpots(settled))[0]).toBeUndefined();
  });

  it("get theirs after any input, changing nothing else and no roll", () => {
    const s = ship();
    addDrone(s);
    const after = must(applyInput(s, { type: "walk", by: "p0", x: 1, y: 1, sitting: false }));
    expect(after.items[0]!.spot).toBeDefined();
    expect(after.rng).toEqual(s.rng);
    expect(s.items[0]!.spot).toBeUndefined();
  });

  it("survive a reload, and a game stored without them loads", () => {
    const s = ship();
    addDrone(s);
    spawnHostile(s, INTRUDER, ROOM);
    expect(cellsOf(normalizeGame(clone(s)))).toEqual([undefined, undefined]);
    const settled = settleSpots(s);
    expect(cellsOf(normalizeGame(clone(settled)))).toEqual(cellsOf(settled));
  });

  it("make their cell taken", () => {
    const s = settleSpots((() => { const g = ship(); addDrone(g); return g; })());
    expect(cellTaken(s, "p0", s.items[0]!.spot!)).toBe(true);
    expect(cellTaken(s, "p3", s.items[0]!.spot!)).toBe(false);
  });
});

describe("where a body lies", () => {
  const at = floor.open[5]!;

  it("on the cell they had, killed by damage or at once", () => {
    const s = must(walk(ship(), "p1", at.x, at.y, false));
    expect(dies(clone(s))).toMatchObject({ room: ROOM, ...at });
    damage(s, player(s, "p1"), 999, "injury");
    expect(body(s).spot).toMatchObject({ room: ROOM, ...at });
  });

  it("on two cells of floor off the chairs, both ways round, wherever they died in any room", () => {
    const heads = new Set<string>();
    for (const room of Object.keys(config.rooms)) {
      const all = roomFloor({ equipment: {} }, room);
      if (!all) continue;
      for (const c of all.cells) {
        const lies = lyingCellNear({ equipment: {} }, room, c, [])!;
        expect(liesOnFloor(all, lies)).toBe(true);
        heads.add(lies.head);
      }
    }
    expect(heads).toEqual(new Set(["x", "y"]));
  });

  it("apart from other bodies, and on top of them only once the floor is full of them", () => {
    let s = ship();
    for (const id of ["p0", "p1", "p2"]) s = must(walk(s, id, at.x, at.y, false));
    for (const id of ["p0", "p1", "p2"]) killPlayer(s, player(s, id), "injury");
    const spots = settleSpots(s).items.filter((i) => i.type === CORPSE_ITEM).map((i) => i.spot!);
    const covered = spots.flatMap((c) => [cellKey(c), cellKey(headCell(c, c.head!))]);
    expect(new Set(covered).size).toBe(6);
    const piled = lyingCellNear(s, ROOM, at, floor.cells)!;
    expect(liesOnFloor(floor, piled)).toBe(true);
  });

  it("where they stood even with someone else there, and anyone may walk onto it", () => {
    const s = must(walk(must(walk(ship(), "p1", at.x, at.y, false)), "p0", at.x, at.y, false));
    const spot = dies(s)!;
    expect(spot).toMatchObject(at);
    const settled = settleSpots(s);
    expect(cellTaken(settled, "p2", headCell(spot, spot.head!))).toBe(false);
  });

  it("moved off a chair when it was stored with one cell, and then stays put", () => {
    const s = ship();
    s.items.push({ id: "old", type: CORPSE_ITEM, at: { kind: "room", id: ROOM }, of: "p1", spot: { room: ROOM, ...chair } });
    const settled = settleSpots(normalizeGame(clone(s)));
    const spot = body(settled).spot!;
    expect(liesOnFloor(floor, { ...spot, head: spot.head! })).toBe(true);
    expect(settleSpots(settled)).toBe(settled);
    expect(body(normalizeGame(clone(settled))).spot).toEqual(spot);
    const { room: _, ...cell } = spot;
    expect(viewFor(settled, "p0").roomItems.find((i) => i.id === "old")!.cell).toEqual(cell);
  });

  it("beside the chair they sat on, or where they stood at a terminal", () => {
    const seated = ship();
    player(seated, "p1").spot = { kind: "occupancy", equipment: TERMINAL, chair: 0 };
    const spot = dies(seated)!;
    expect(floor.chairs.has(cellKey(spot))).toBe(false);
    expect(steps(spot, chair)).toBeLessThanOrEqual(3);
    const standing = ship();
    player(standing, "p1").spot = { kind: "occupancy", equipment: TERMINAL };
    expect(steps(dies(standing)!, terminalStand(standing, ROOM, TERMINAL, 0)!)).toBeLessThanOrEqual(1);
  });

  it("beside the bed they died in, wherever they stood before", () => {
    const BEDROOM = "BEDROOM_A", bed = "BEDROOM_A:bed_a_a";
    const s = ship();
    player(s, "p1").room = BEDROOM;
    const places = standingPlaces(s, BEDROOM, bed);
    const far = roomFloor(s, BEDROOM)!.open.find((c) => places.every((b) => steps(b, c) > 2))!;
    const lying = mustApply(must(walk(s, "p1", far.x, far.y, false)), "p1", { type: "lie_down", equipment: bed });
    expect(player(lying, "p1").lyingIn).toBe(bed);
    expect(dies(lying)).toMatchObject({ room: BEDROOM, ...places[0] });
  });

  it("beside a built sofa they died on", () => {
    const s = ship();
    s.equipment[ROOM]!.push({ id: "LABORATORY:SOFA:1", type: "SOFA" });
    player(s, "p1").lyingIn = "LABORATORY:SOFA:1";
    const places = standingPlaces(s, ROOM, "LABORATORY:SOFA:1");
    expect(places.length).toBeGreaterThan(0);
    expect(dies(s)).toMatchObject({ room: ROOM, ...places[0] });
  });

  it("in the open for someone at a door, the same whichever door, so the body gives nothing away", () => {
    const through = (from: string) => {
      const s = ship();
      arrive(s, player(s, "p1"), ROOM, from);
      return dies(s);
    };
    const never = dies(ship());
    expect(never).toBeDefined();
    for (const from of config.rooms[ROOM]!) expect(through(from)).toEqual(never);
  });
});

describe("where a dropped body lies", () => {
  const at = floor.open[5]!;
  /** p0 drops p1's body, carried in from elsewhere. */
  const drops = (s: GameState) => {
    s.items.push({ id: "carried", type: CORPSE_ITEM, at: { kind: "player", id: "p0" }, of: "p1" });
    return must(applyInput(s, { type: "action", by: "p0", action: { type: "drop", item: "carried" }, at: 1000 }));
  };
  const cells = (s: GameState) => {
    const spot = body(s).spot!;
    return [spot, headCell(spot, spot.head!)];
  };
  const gap = (s: GameState) => Math.min(...cells(s).map((c) => steps(c, player(s, "p0").spot as Cell)));

  it("next to where the room sees them, not under them", () => {
    expect(gap(drops(must(walk(ship(), "p0", at.x, at.y, false))))).toBe(1);
  });

  it("next to where they step to from a chair", () => {
    const after = drops(must(walk(ship(), "p0", chair.x, chair.y, true)));
    expect(player(after, "p0").spot).not.toMatchObject(chair);
    expect(gap(after)).toBeGreaterThan(0);
    expect(gap(after)).toBeLessThanOrEqual(2);
  });

  it("next to them when a broken shoulder makes them drop it", () => {
    const s = must(walk(ship(), "p0", at.x, at.y, false));
    s.items.push({ id: "carried", type: CORPSE_ITEM, at: { kind: "player", id: "p0" }, of: "p1" });
    addDisease(s, player(s, "p0"), "broken_shoulder_injury");
    expect(body(s).at).toEqual({ kind: "room", id: ROOM });
    expect(gap(settleSpots(s))).toBe(1);
  });

  it("in the open from a door, the same whichever door", () => {
    const from = (door?: string) => {
      const s = ship();
      if (door) arrive(s, player(s, "p0"), ROOM, door);
      return body(drops(s)).spot;
    };
    const never = from();
    expect(never).toBeDefined();
    for (const door of config.rooms[ROOM]!) expect(from(door)).toEqual(never);
  });
});

describe("giving places out", () => {
  const CORE = "NEXUS_ROOM:NERON_CORE", NEXUS = "NEXUS_ROOM";

  it("skips a terminal's standing place with a drone on it, not one with a body, and shares only when all are taken", () => {
    const s = ship();
    const p = player(s, "p0");
    p.room = NEXUS;
    const places = standingPlaces(s, NEXUS, CORE);
    const put = (type: string, c: Cell) => s.items.push({ id: `b${s.nextItemId++}`, type, at: { kind: "room", id: NEXUS }, spot: { room: NEXUS, ...c } });
    const lay = (c: Cell) => put(SUPPORT_DRONE_ITEM, c);
    put(CORPSE_ITEM, places[0]!);
    occupy(s, p, CORE);
    expect(p.spot).toEqual({ kind: "occupancy", equipment: CORE });
    delete p.spot;
    lay(places[0]!);
    occupy(s, p, CORE);
    expect(p.spot).toEqual({ kind: "occupancy", equipment: CORE, stand: 1 });
    places.slice(1).forEach(lay);
    delete p.spot;
    occupy(s, p, CORE);
    expect(p.spot).toEqual({ kind: "occupancy", equipment: CORE });
  });

  it("doesn't seat anyone on a chair with something on it", () => {
    const s = ship();
    addDrone(s, { spot: { room: ROOM, ...chair } });
    occupy(s, player(s, "p0"), TERMINAL);
    expect(player(s, "p0").spot).toEqual({ kind: "occupancy", equipment: TERMINAL });
  });

  it("lying down gives your cell up for good", () => {
    const s = ship();
    player(s, "p1").room = "BEDROOM_A";
    const at = roomFloor(s, "BEDROOM_A")!.open[0]!;
    const lying = mustApply(must(walk(s, "p1", at.x, at.y, false)), "p1", { type: "lie_down", equipment: "BEDROOM_A:bed_a_a" });
    expect(player(mustApply(lying, "p1", { type: "get_up" }), "p1").spot).toBeUndefined();
  });

  it("something built on a thing's cell moves it to the nearest free one", () => {
    const s = ship();
    const after = clone(s);
    after.equipment[ROOM]!.push({ id: "LABORATORY:SOFA:1", type: "SOFA" });
    const left = roomFloor(after, ROOM)!;
    const under = roomFloor(s, ROOM)!.open.find((c) => !left.has(c))!;
    addDrone(after, { spot: { room: ROOM, ...under } });
    const spot = settleSpots(after).items[0]!.spot!;
    expect(left.has(spot)).toBe(true);
    expect(steps(spot, under)).toBeLessThanOrEqual(2);
  });
});

describe("what the view shows", () => {
  it("the room its things' cells; nobody elsewhere", () => {
    const s = ship();
    addDrone(s);
    spawnHostile(s, INTRUDER, ROOM);
    const settled = settleSpots(s);
    const { room: _, ...drone } = settled.items[0]!.spot!;
    expect(viewFor(settled, "p0").roomItems[0]!.cell).toEqual(drone);
    expect(viewFor(settled, "p0").hostiles[0]!.cell).toBeDefined();
    const away = viewFor(settled, "p3");
    expect([away.roomItems, away.hostiles]).toEqual([[], []]);
  });

  it("a hidden drone has no cell and takes none, so neither a refusal nor another's place gives it away", () => {
    const without = ship();
    spawnHostile(without, INTRUDER, ROOM);
    const s = clone(without);
    addDrone(s, { hiddenBy: "p1" });
    const settled = settleSpots(s);
    expect(settled.items[0]!.spot).toBeUndefined();
    expect(settled.hostiles[0]!.spot).toEqual(settleSpots(without).hostiles[0]!.spot);
    // Hidden after it had a cell: the cell goes.
    const shown = settleSpots({ ...s, items: s.items.map(({ hiddenBy: _, ...i }) => i) });
    const { x, y } = shown.items[0]!.spot!;
    shown.items[0]!.hiddenBy = "p1";
    expect(cellTaken(shown, "p0", { x, y })).toBe(false);
    expect(settleSpots(shown).items[0]!.spot).toBeUndefined();
  });

  it("identical items stack wherever they lie", () => {
    const item = { id: "a", type: CORPSE_ITEM, of: "p1" } as const;
    expect(itemViewKey({ ...item, cell: { x: 1, y: 1 } })).toBe(itemViewKey({ ...item, id: "b" }));
  });
});

describe("getting up from a chair", () => {
  const sit = (s: GameState) => must(walk(s, "p1", chair.x, chair.y, true));
  const up = (s: GameState) => player(must(queueAction(s, "p1", { type: "ready" }, 1000)), "p1").spot as Cell & { sitting?: true };

  it("steps to the nearest free floor cell, off anyone's", () => {
    const first = up(sit(ship()));
    expect(first.sitting).toBeUndefined();
    expect(floor.chairs.has(cellKey(first))).toBe(false);
    const crowded = must(walk(sit(ship()), "p0", first.x, first.y, false));
    expect(cellKey(up(crowded))).not.toBe(cellKey(first));
  });

  it("stays standing on the chair's cell when no floor is free", () => {
    const s = sit(ship());
    s.hostiles = floor.open.map((c) => ({ ...spawnHostile(s, INTRUDER, ROOM), spot: { room: ROOM, ...c } }));
    expect(up(s)).toMatchObject(chair);
  });
});
