// Cook, Express cook, Hyperfreeze and Open a space capsule put their result in your inventory (owner, 2027-01-01, #988).
import { describe, expect, it } from "vitest";
import { capacity, itemsIn } from "../src/items.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { Action, Container, GameState, ItemState } from "../src/types.ts";
import { makeSeats, mustApply, player, testConfig } from "./support.ts";

const HANDS: Container = { kind: "player", id: "p0" };
const FLOOR: Container = { kind: "room", id: "REFECTORY" };

const CASES = [
  { type: "cook", from: "uncooked_ration", logKey: "cooked" },
  { type: "express_cook", from: "uncooked_ration", logKey: "expressCooked" },
  { type: "hyperfreeze", from: "cooked_ration", logKey: "hyperfrozen" },
  { type: "open_capsule", from: "space_capsule", logKey: "capsuleOpened" },
] as const;

/** p0 and p1 in the refectory with a microwave and a freezer, and nothing in p0's hands. */
function ship(): GameState {
  const startItems = [{ type: "microwave", room: "REFECTORY" }, { type: "freezer", room: "REFECTORY" }] as const;
  const s = createGame(makeSeats(3), testConfig({ startItems: [...startItems] }), 3);
  player(s, "p0").room = "REFECTORY";
  player(s, "p1").room = "REFECTORY";
  s.items = s.items.filter((i) => i.at.kind === "room");
  return s;
}

/** Fills p0's hands, but for `free` slots. */
function fillHands(s: GameState, free = 0): void {
  const slots = capacity(s, HANDS) - itemsIn(s, HANDS).length - free;
  for (let i = 0; i < slots; i++) s.items.push({ id: `full${i}`, type: "metal_scraps", at: HANDS });
}

const find = (s: GameState, id: string): ItemState => s.items.find((i) => i.id === id)!;
const carriedIds = (s: GameState): string[] => itemsIn(s, HANDS).map((i) => i.id);

describe.each(CASES)("$type", ({ type, from, logKey }) => {
  const act: Action = { type, item: "x" };

  it("puts an item from the floor in your inventory, with only the action's own log line and no item taken", () => {
    const s = ship();
    s.items.push({ id: "x", type: from, at: FLOOR });
    const next = mustApply(s, "p0", act);
    expect(find(next, "x").type).not.toBe(from);
    expect(find(next, "x").at).toEqual(HANDS);
    const keys = viewFor(next, "p1").log.map((e) => e.key);
    expect(keys).toContain(logKey);
    expect(keys).not.toContain("pickedUp");
    expect(player(next, "p0").stats.items_taken).toBe(player(s, "p0").stats.items_taken);
  });

  it("still works with no free slot, and leaves the result on the floor", () => {
    const s = ship();
    fillHands(s);
    s.items.push({ id: "x", type: from, at: FLOOR });
    const next = mustApply(s, "p0", act);
    expect(find(next, "x").type).not.toBe(from);
    expect(find(next, "x").at).toEqual(FLOOR);
  });

  it("keeps a carried item in its slot, even with full hands", () => {
    const s = ship();
    s.items.push({ id: "x", type: from, at: HANDS });
    fillHands(s);
    const before = carriedIds(s);
    const next = mustApply(s, "p0", act);
    expect(find(next, "x").type).not.toBe(from);
    expect(carriedIds(next)).toEqual(before);
  });

  it("unhides an item you had hidden once you carry it, and not if it stays on the floor", () => {
    const s = ship();
    s.items.push({ id: "x", type: from, at: FLOOR, hiddenBy: "p0" });
    expect(find(mustApply(s, "p0", act), "x").hiddenBy).toBeUndefined();
    fillHands(s);
    expect(find(mustApply(s, "p0", act), "x").hiddenBy).toBe("p0");
  });
});

it("cooking several rations fills your hands first and leaves the rest on the floor", () => {
  let s = ship();
  fillHands(s, 2);
  const rations = ["r1", "r2", "r3"];
  for (const id of rations) s.items.push({ id, type: "uncooked_ration", at: FLOOR });
  for (const item of rations) s = mustApply(s, "p0", { type: "express_cook", item });
  expect(rations.map((id) => find(s, id).at)).toEqual([HANDS, HANDS, FLOOR]);
  expect(carriedIds(s).slice(-2)).toEqual(["r1", "r2"]);
});
