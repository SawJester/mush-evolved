import { describe, expect, it } from "vitest";
import type { RoomId, Spot } from "@mush2/shared";
import { CLAIM } from "../../src/iso/ownCells.ts";
import type { DoorStep } from "../../src/iso/placement.ts";
import { doorWays, standingClaims, walkGoals } from "../../src/iso/walkGoals.ts";

// A row of floor (x 0-4), the door's doorway at 5 and 6, and the next room's floor from 7.
const cells = [0, 1, 2, 3, 4].map((x) => ({ x, y: 0 }));
const B = "BRIDGE" as RoomId;
const passage: DoorStep[] = [{ x: 7, y: 0 }, { x: 6, y: 0, door: "t1" }, { x: 5, y: 0, door: "t1" }, { x: 4, y: 0 }];
const doors = doorWays((r) => (r === B ? passage : undefined), (r) => (r === B ? { x: 4, y: 0 } : undefined), [{ room: { id: B }, dx: 7, dy: 0, cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }]);
const pair = (you: string) => [{ id: "back", you: you === "back", follows: "front" }, { id: "front", you: you === "front" }];
const standing = new Map([["back", { x: 0, y: 0 }], ["front", { x: 1, y: 0 }]]);
const base = { cells, beds: new Map(), standing, leaving: null, came: null, seen: new Set(["back", "front"]), doorMoves: new Map(), walkingOut: [], doors, facingAt: () => undefined };
const xs = (steps: readonly DoorStep[] | undefined) => steps?.map((s) => s.x);

describe("walkGoals", () => {
  it("has a follower walk behind their leader, and the leader to their own cell", () => {
    const goals = walkGoals({ ...base, people: pair("back") });
    expect(goals.get("back")?.behind).toBe("front");
    expect(goals.get("front")).toEqual({ cell: { x: 1, y: 0 } });
  });
  it("takes both out: the leader all the way through, you behind them into the doorway", () => {
    const goals = walkGoals({ ...base, people: pair("back"), leaving: { room: B, with: "front" } });
    expect(xs(goals.get("front")?.then)).toEqual([5, 6, 7]);
    expect(goals.get("back")?.behind).toBe("front");
    expect(xs(goals.get("back")?.then)).toEqual([5, 6]);
  });
  it("brings both in, the leader a step ahead of you", () => {
    const goals = walkGoals({ ...base, people: pair("back"), came: { room: B, with: "front" }, seen: undefined });
    expect(xs(goals.get("back")?.from)).toEqual([5, 4]);
    expect(xs(goals.get("front")?.from)).toEqual([4]);
  });
  it("starts a newcomer who follows another newcomer a cell further back", () => {
    const people = [{ id: "me", you: true }, ...pair("")];
    const doorMoves = new Map([["back", { from: B }], ["front", { from: B }]]);
    const goals = walkGoals({ ...base, people, seen: new Set(["me"]), doorMoves });
    expect(xs(goals.get("front")?.from)).toEqual([7, 6, 5, 4]);
    expect(xs(goals.get("back")?.from)).toEqual([8, 7, 6, 5, 4]);
  });
});

describe("standingClaims", () => {
  it("claims where you steer your leader for them, and the cell behind for you", () => {
    const claims = standingClaims({ people: pair("back"), inBed: () => false, leaving: null, came: null, walk: { cell: { x: 2, y: 0 }, steer: { x: 3, y: 0 } }, chairs: new Set(), doors, spotClaim: () => undefined, spread: () => undefined });
    expect(claims.map((c) => [c.id, c.want.x, c.rank])).toEqual([["back", 2, CLAIM.mine], ["front", 3, CLAIM.mine]]);
  });

  const mine = (spot: Spot | undefined, seat?: object) => {
    const spotClaim = (s: Spot | undefined) => (s?.kind === "cell" ? { cell: { x: s.x, y: s.y }, rank: CLAIM.cell, sits: !!s.sitting } : undefined);
    const [claim] = standingClaims({ people: [{ id: "me", you: true, ...(spot && { spot }) }], inBed: () => false, leaving: null, came: null, walk: { cell: { x: 2, y: 0 }, ...(seat && { seat }) }, chairs: new Set(["2,0"]), doors, spotClaim, spread: () => undefined });
    return [claim!.want.x, claim!.sits];
  };

  it("up from a chair, you no longer sit there on your own screen, and go where the server says once it does (#800)", () => {
    const seated: Spot = { kind: "cell", x: 2, y: 0, sitting: true };
    expect(mine(seated, {})).toEqual([2, true]);
    expect(mine(seated)).toEqual([2, false]);
    expect(mine({ kind: "cell", x: 3, y: 0 })).toEqual([3, false]);
    // A newer click on the chair isn't undone by the older spot.
    expect(mine({ kind: "cell", x: 3, y: 0 }, {})).toEqual([2, true]);
  });
});
