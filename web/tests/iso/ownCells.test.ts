// Each person in a room has a cell of their own (#799).
import { describe, expect, it } from "vitest";
import type { RoomLayout, ShipLayout } from "@mush2/shared";
import shipMapJson from "../../../Mush/derived/ship-map.json?raw";
import { shipArt } from "./shipArt.ts";
import { CLAIM, cellKey, nearestFree, ownCells, pickCell, type Claim, type Kept } from "../../src/iso/ownCells.ts";
import { walkableCells, walkPath } from "../../src/iso/placement.ts";

const c = (x: number, y: number) => ({ x, y });
/** A 5 by 5 floor. */
const floor = Array.from({ length: 25 }, (_, i) => c(i % 5, Math.floor(i / 5)));
const keys = (...cs: { x: number; y: number }[]) => new Set(cs.map(cellKey));
const none = new Set<string>();
const claim = (id: string, want: { x: number; y: number }, rank: Claim["rank"], over: Partial<Claim> = {}): Claim => ({ id, want, rank, ...over });
const distinct = (got: ReadonlyMap<string, { x: number; y: number }>) => new Set([...got.values()].map(cellKey)).size === got.size;
const steps = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

describe("nearestFree", () => {
  it("is the cell itself if free, else a free one the fewest steps away", () => {
    expect(nearestFree(floor, c(2, 2), none, none)).toEqual(c(2, 2));
    expect(steps(nearestFree(floor, c(2, 2), keys(c(2, 2)), none)!, c(2, 2))).toBe(1);
    expect(nearestFree(floor, c(0, 0), keys(c(0, 0), c(1, 0)), none)).toEqual(c(0, 1));
  });

  it("counts steps over the floor, not through what stands in the way", () => {
    // Two rows joined only at x = 4: (0,2) is close to (0,0) but a long walk from it.
    const bent = [...[0, 1, 2, 3, 4].map((x) => c(x, 0)), c(4, 1), ...[0, 1, 2, 3, 4].map((x) => c(x, 2))];
    expect(nearestFree(bent, c(0, 0), keys(c(0, 0), c(1, 0)), none)).toEqual(c(2, 0));
  });

  it("uses a chair only when nothing else is free", () => {
    const row = [c(0, 0), c(1, 0), c(2, 0)];
    expect(nearestFree(row, c(0, 0), keys(c(0, 0)), keys(c(1, 0)))).toEqual(c(2, 0));
    expect(nearestFree(row, c(0, 0), keys(c(0, 0), c(2, 0)), keys(c(1, 0)))).toEqual(c(1, 0));
  });

  it("starts beside a seat off the floor, honours `fits`, and finds nothing in a full room", () => {
    expect(nearestFree(floor, c(5, 2), keys(c(5, 2)), none)).toEqual(c(4, 2));
    expect(nearestFree(floor, c(2, 2), none, none, (x) => x.x === 0)).toEqual(c(0, 2));
    expect(nearestFree(floor, c(2, 2), keys(...floor), none)).toBeUndefined();
    expect(nearestFree([], c(2, 2), none, none)).toBeUndefined();
  });
});

describe("ownCells", () => {
  it("gives a cell to the strongest claim, and the others the nearest free ones", () => {
    const at = c(2, 2);
    const got = ownCells([claim("a", at, CLAIM.none), claim("b", at, CLAIM.door), claim("c", at, CLAIM.mine), claim("d", at, CLAIM.stand), claim("e", at, CLAIM.cell), claim("f", at, CLAIM.chair)], floor, none);
    expect(got.get("f")).toEqual(at);
    expect(distinct(got)).toBe(true);
    for (const id of ["a", "b", "c", "d"]) expect(steps(got.get(id)!, at)).toBeLessThanOrEqual(2);
  });

  it("keeps people who never moved off a cell someone walked to, whoever comes first", () => {
    const got = ownCells([claim("a", c(1, 1), CLAIM.none), claim("z", c(1, 1), CLAIM.cell)], floor, none);
    expect(got.get("z")).toEqual(c(1, 1));
    expect(got.get("a")).not.toEqual(c(1, 1));
  });

  it("never moves someone aside onto a cell another person wants", () => {
    const got = ownCells([claim("a", c(0, 0), CLAIM.cell), claim("b", c(0, 0), CLAIM.none), claim("d", c(1, 0), CLAIM.none), claim("e", c(0, 1), CLAIM.none)], floor, none);
    expect([got.get("d"), got.get("e")]).toEqual([c(1, 0), c(0, 1)]);
    expect(distinct(got)).toBe(true);
  });

  it("at a door, those there before you keep the cell in front of it", () => {
    const got = ownCells([claim("a", c(2, 0), CLAIM.door, { you: true }), claim("b", c(2, 0), CLAIM.door)], floor, none);
    expect(got.get("b")).toEqual(c(2, 0));
    expect(steps(got.get("a")!, c(2, 0))).toBe(1);
  });

  it("is the same whatever the order they are listed in", () => {
    const claims = ["a", "b", "d", "e"].map((id) => claim(id, c(2, 0), CLAIM.door));
    expect(new Map([...ownCells([...claims].reverse(), floor, none)].sort())).toEqual(new Map([...ownCells(claims, floor, none)].sort()));
  });

  it("leaves someone moved aside where they are once their cell is free, unless the server says they hold it", () => {
    const kept = new Map<string, Kept>([["a", { want: c(2, 2), cell: c(3, 2) }]]);
    expect(ownCells([claim("a", c(2, 2), CLAIM.door)], floor, none, kept).get("a")).toEqual(c(3, 2));
    expect(ownCells([claim("a", c(2, 2), CLAIM.cell)], floor, none, kept).get("a")).toEqual(c(2, 2));
    // Wanting another cell now, or put where someone has since walked to: placed afresh.
    expect(ownCells([claim("a", c(0, 0), CLAIM.door)], floor, none, kept).get("a")).toEqual(c(0, 0));
    expect(ownCells([claim("a", c(2, 2), CLAIM.door), claim("b", c(3, 2), CLAIM.cell)], floor, none, kept).get("a")).not.toEqual(c(3, 2));
  });

  it("whoever had a cell keeps it against an equal claim", () => {
    const kept = new Map<string, Kept>([["z", { want: c(2, 0), cell: c(2, 0) }]]);
    const got = ownCells([claim("a", c(2, 0), CLAIM.door), claim("z", c(2, 0), CLAIM.door)], floor, none, kept);
    expect(got.get("z")).toEqual(c(2, 0));
  });

  it("puts a pusher beside the wheelchair, each on their own cell", () => {
    const got = ownCells([claim("pusher", c(2, 0), CLAIM.door, { follows: "t" }), claim("t", c(2, 0), CLAIM.door), claim("o", c(2, 0), CLAIM.cell)], floor, none);
    expect(distinct(got)).toBe(true);
    expect(steps(got.get("pusher")!, got.get("t")!)).toBe(1);
  });

  it("at a door they came in by together, stops the pusher there and the wheelchair past it, on every screen", () => {
    for (const you of ["pusher", "a", undefined]) {
      const got = ownCells([claim("a", c(2, 0), CLAIM.door, { leads: true, you: you === "a" }), claim("pusher", c(2, 0), CLAIM.door, { follows: "a", you: you === "pusher" })], floor, none);
      expect(got.get("pusher")).toEqual(c(2, 0));
      expect(steps(got.get("pusher")!, got.get("a")!)).toBe(1);
    }
  });

  it("shares only once the room is full", () => {
    const small = [c(0, 0), c(1, 0)];
    const claims = ["a", "b", "d"].map((id) => claim(id, c(0, 0), CLAIM.cell));
    expect(distinct(ownCells(claims.slice(0, 2), small, none))).toBe(true);
    expect(ownCells(claims, small, none).get("d")).toEqual(c(0, 0));
    expect(ownCells([claim("a", c(0, 0), CLAIM.none)], [], none).get("a")).toEqual(c(0, 0));
  });
});

describe("on the real ship", () => {
  const layout = { ...shipArt(), ...(JSON.parse(shipMapJson) as { rooms: RoomLayout[] }) } as ShipLayout;
  const rooms = layout.rooms.map((r) => ({ id: r.id, cells: walkableCells(layout, r) })).filter((r) => r.cells.length > 0);

  it("every room's floor is one connected piece, so a free cell anywhere in it is found", () => {
    expect(rooms.length).toBeGreaterThan(20);
    for (const { id, cells } of rooms) for (const cell of cells) expect(walkPath(cells, cells[0]!, cell), `${id} ${cellKey(cell)}`).toBeDefined();
  });

  it("sixteen people coming in by one door each get a cell wherever there are sixteen", () => {
    for (const { id, cells } of rooms.filter((r) => r.cells.length >= 16)) {
      const got = ownCells(Array.from({ length: 16 }, (_, i) => claim(`p${i}`, cells[0]!, CLAIM.door)), cells, none);
      expect(distinct(got), id).toBe(true);
    }
  });
});

describe("chairs, and things on the floor (#800)", () => {
  const chair = c(2, 2);
  const chairs = keys(chair);

  it("moves whoever wants a chair's cell without sitting there beside it, and leaves who sits", () => {
    for (const rank of Object.values(CLAIM)) {
      expect(steps(ownCells([claim("a", chair, rank)], floor, chairs).get("a")!, chair)).toBe(1);
      expect(ownCells([claim("a", chair, rank, { sits: true })], floor, chairs).get("a")).toEqual(chair);
    }
  });

  it("puts someone on a chair rather than on another's cell once only chairs are free", () => {
    const row = [c(0, 0), c(1, 0)];
    const got = ownCells([claim("a", c(0, 0), CLAIM.cell), claim("b", c(0, 0), CLAIM.cell)], row, keys(c(1, 0)));
    expect([got.get("a"), got.get("b")]).toEqual([c(0, 0), c(1, 0)]);
  });

  it("has people make way for a body, drone or hostile NPC, whoever's id comes first", () => {
    for (const rank of [CLAIM.cell, CLAIM.stand, CLAIM.mine, CLAIM.door, CLAIM.none]) {
      const got = ownCells([claim("a", c(1, 1), rank), claim("npc:1", c(1, 1), CLAIM.thing)], floor, none);
      expect(got.get("npc:1")).toEqual(c(1, 1));
      expect(steps(got.get("a")!, c(1, 1))).toBe(1);
    }
  });

  it("picks a free cell that isn't a chair, unless to sit on it", () => {
    expect(pickCell({ cells: [chair, c(4, 4)] }, floor, none, chairs)).toEqual(c(4, 4));
    expect(steps(pickCell({ cells: [chair] }, floor, none, chairs)!, chair)).toBe(1);
    expect(pickCell({ cells: [chair], sits: true }, floor, none, chairs)).toEqual(chair);
    expect(steps(pickCell({ cells: [chair], sits: true }, floor, chairs, chairs)!, chair)).toBe(1);
    expect(pickCell({ cells: [chair] }, floor, keys(...floor), chairs)).toBeUndefined();
    expect(pickCell({ cells: [chair] }, floor, keys(...floor.filter((x) => cellKey(x) !== cellKey(chair))), chairs)).toEqual(chair);
  });

  it("steering a wheelchair, keeps the pusher off chairs too while it can", () => {
    const row = [c(0, 0), c(1, 0), c(2, 0), c(3, 0)];
    const behind = (to: { x: number; y: number }) => c(to.x - 1, 0);
    // To 2 the pusher would stop on the chair at 1.
    expect(pickCell({ cells: [c(2, 0)] }, row, none, keys(c(1, 0)), behind)).toEqual(c(3, 0));
    expect(pickCell({ cells: [c(2, 0)] }, row, keys(c(3, 0)), keys(c(1, 0)), behind)).toEqual(c(0, 0));
    expect(pickCell({ cells: [c(2, 0)] }, row, keys(c(3, 0), c(0, 0)), keys(c(1, 0)), behind)).toEqual(c(2, 0));
  });
});
