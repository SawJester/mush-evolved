import { describe, expect, it } from "vitest";
import { breakItem } from "../src/breakage.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { LIQUID_MAP_ITEM } from "../src/itemIds.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { createGame } from "../src/rules.ts";
import type { GameState, ItemState } from "../src/types.ts";
import { makeSeats, mustApply, player, testConfig } from "./support.ts";

// Magellan Liquid Map (owner, 2026-11-29): each working, visible map on the Bridge floor reveals 1 or 2 sectors of a newly
// scanned planet, picked like an analysis; maps stack. It breaks like the holo TV and repairs at 1%.

const BRIDGE = "COMMAND_CENTER";
const scan = { type: "scan_planet", equipment: `${BRIDGE}:ASTRO_MODULE` } as const;

function ship(seed = 3): GameState {
  const s = createGame(makeSeats(2), testConfig({ astro: { scan: { chance: 1 } } }), seed);
  for (const p of s.players) {
    p.room = BRIDGE;
    p.skills = [];
    p.modifiers = [];
  }
  s.items = [];
  return s;
}
const map = (s: GameState, id: string, extra: Partial<ItemState> = {}) => {
  s.items.push({ id, type: LIQUID_MAP_ITEM, at: { kind: "room", id: BRIDGE }, ...extra });
  return s.items.at(-1)!;
};
const known = (s: GameState) => s.planets.p0![0]!.sectors.filter((x) => x.known).length;
const scanned = (s: GameState) => known(mustApply(s, "p0", scan));

describe("Magellan Liquid Map", () => {
  it("reveals 1 or 2 sectors from the Bridge, breaks and repairs at 1%", () => {
    expect(DEFAULT_CONFIG.liquidMap).toEqual({ room: BRIDGE, sectors: [1, 2] });
    const type = ITEM_TYPES[LIQUID_MAP_ITEM]!;
    expect([type.canBreak, type.repairChance, type.canBreakOnCycleChange, type.canBeSabotaged]).toEqual([true, 0.01, undefined, undefined]);
  });

  it("a scan without a map reveals nothing", () => {
    expect(scanned(ship())).toBe(0);
  });

  it("one map reveals 1 or 2 sectors, and both happen", () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const s = ship(seed);
      map(s, "m1");
      seen.add(scanned(s));
    }
    expect([...seen].sort()).toEqual([1, 2]);
  });

  it("maps stack: two reveal 2 to 4", () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = ship(seed);
      map(s, "m1");
      map(s, "m2");
      const n = scanned(s);
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(4);
      seen.add(n);
    }
    expect(seen.has(4)).toBe(true);
  });

  it("doesn't count broken, hidden, carried or off the Bridge", () => {
    const s = ship();
    breakItem(s, map(s, "broken"));
    map(s, "hidden", { hiddenBy: "p1" });
    s.items.push({ id: "held", type: LIQUID_MAP_ITEM, at: { kind: "player", id: "p0" } });
    s.items.push({ id: "away", type: LIQUID_MAP_ITEM, at: { kind: "room", id: "LABORATORY" } });
    expect(s.items.find((i) => i.id === "broken")?.broken).toBe(true);
    expect(scanned(s)).toBe(0);
  });

  it("tells the room once that the map helped, however many there are, and only when one did (#869)", () => {
    const lines = (s: GameState) => s.log.filter((e) => e.key === "liquidMapHelped");
    const s = ship();
    expect(lines(mustApply(s, "p0", scan))).toEqual([]);
    map(s, "m1");
    map(s, "m2");
    const helped = lines(mustApply(s, "p0", scan));
    expect(helped.map((e) => [e.params, e.room, e.visibleTo])).toEqual([[{ name: player(s, "p0").character }, BRIDGE, "all"]]);
  });

  it("reveals only the scanner's new planet, never more than it has", () => {
    const s = ship();
    for (let i = 0; i < 20; i++) map(s, `m${i}`);
    const after = mustApply(s, "p0", scan);
    const planet = after.planets.p0![0]!;
    expect(planet.sectors.every((x) => x.known)).toBe(true);
    expect(after.planets.p1 ?? []).toEqual([]);
  });
});
