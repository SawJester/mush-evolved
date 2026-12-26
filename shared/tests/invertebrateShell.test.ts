import { describe, expect, it } from "vitest";
import { breakItem } from "../src/breakage.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { fireCycle } from "../src/fire.ts";
import { INVERTEBRATE_SHELL_ITEM } from "../src/itemIds.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameConfig } from "../src/types/config.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, mustApply, offered, player, testConfig } from "./support.ts";

// The Invertebrate Shell (owner, 2026-11-29): heavy, breaks at cycle change, any break destroys it in a fire and the
// grenade's full hit outcome table with nobody throwing; each one on a turret room's floor doubles that turret's damage.

const TURRET_ROOM = "LASER_TURRET_A_0";
const ROOM = "SICK_BAY";
const BLAST = 3;

/** Turret shots always hit for 3; the grenade does exactly `BLAST` and rolls `outcome` (0: plain, 1: critical). */
function cfg(outcome: 0 | 1 = 0): GameConfig {
  const c = structuredClone(testConfig({ turrets: { chance: 1, damage: [3, 3] } }));
  const grenade = c.weapons.types.grenade!;
  grenade.damage = [BLAST, BLAST];
  grenade.hitOutcomes = grenade.hitOutcomes.map((o, i) => ({ ...o, weight: i === outcome ? 1 : 0 }));
  return c;
}

/** p0 and p1 in the sick bay, p2 elsewhere, p3 at a turret with a hunter to shoot. */
function ship(config = cfg()): GameState {
  const s = createGame(makeSeats(4), config, 5);
  for (const p of s.players) {
    p.skills = [];
    p.modifiers = [];
    p.hp = 14;
  }
  player(s, "p0").room = ROOM;
  player(s, "p1").room = ROOM;
  player(s, "p2").room = "BRIDGE";
  player(s, "p3").room = TURRET_ROOM;
  s.hunters.list = [{ id: "h1", hp: 100, hitChance: 0.8, target: null, type: "hunter", countdown: null }];
  s.items = []; // Nothing else for a blast to break.
  return s;
}

const shell = (s: GameState, id: string, at: GameState["items"][number]["at"]) => {
  s.items.push({ id, type: INVERTEBRATE_SHELL_ITEM, at });
  return s.items.at(-1)!;
};
const hp = (s: GameState, id: string) => player(s, id).hp;
const keys = (s: GameState) => s.log.map((e) => e.key);

describe("Invertebrate Shell", () => {
  it("is heavy, breaks at cycle change, is destroyed when broken, can't be sabotaged, and doubles turret damage", () => {
    const type = ITEM_TYPES[INVERTEBRATE_SHELL_ITEM]!;
    expect([type.heavy, type.canBreak, type.canBreakOnCycleChange, type.isDestroyedWhenBroken, type.canBeSabotaged]).toEqual([true, true, true, true, undefined]);
    expect(DEFAULT_CONFIG.invertebrateShell.turretDamageFactor).toBe(2);
  });

  it("multiplies a turret's damage for each shell on its room's floor, not for one carried", () => {
    const factor = DEFAULT_CONFIG.invertebrateShell.turretDamageFactor;
    const shot = (s: GameState) => 100 - mustApply(s, "p3", { type: "turret_attack", equipment: s.equipment[TURRET_ROOM]![0]!.id, hunter: "h1" }).hunters.list[0]!.hp;

    const plain = ship();
    expect(shot(plain)).toBe(3);

    const carried = ship();
    shell(carried, "c", { kind: "player", id: "p3" });
    expect(shot(carried)).toBe(3);

    const one = ship();
    shell(one, "a", { kind: "room", id: TURRET_ROOM });
    expect(shot(one)).toBe(3 * factor);

    const two = ship();
    shell(two, "a", { kind: "room", id: TURRET_ROOM });
    shell(two, "b", { kind: "room", id: TURRET_ROOM });
    expect(shot(two)).toBe(3 * factor ** 2);
  });

  it("breaking one on the floor destroys it, sets the room on fire and blasts everyone there", () => {
    const s = ship();
    breakItem(s, shell(s, "a", { kind: "room", id: ROOM }));
    expect(s.items.some((i) => i.id === "a")).toBe(false);
    expect(s.fires).toContain(ROOM);
    expect(keys(s)).toContain("shellExploded");
    expect([hp(s, "p0"), hp(s, "p1"), hp(s, "p2")]).toEqual([14 - BLAST, 14 - BLAST, 14]);
  });

  it("a carried one goes off in its holder's room and hurts the holder too", () => {
    const s = ship();
    player(s, "p2").room = ROOM;
    breakItem(s, shell(s, "a", { kind: "player", id: "p2" }));
    expect(s.fires).toContain(ROOM);
    expect([hp(s, "p0"), hp(s, "p1"), hp(s, "p2")]).toEqual([14 - BLAST, 14 - BLAST, 14 - BLAST]);
  });

  it("is public room history, not seen from another room", () => {
    const s = ship();
    breakItem(s, shell(s, "a", { kind: "room", id: ROOM }));
    expect(viewFor(s, "p0").log.map((e) => e.key)).toContain("shellExploded");
    expect(viewFor(s, "p2").log.map((e) => e.key)).not.toContain("shellExploded");
  });

  it("the critical outcome wounds everyone twice and breaks items on the floor, setting off another shell", () => {
    const s = ship(cfg(1));
    const first = shell(s, "a", { kind: "room", id: ROOM });
    shell(s, "b", { kind: "room", id: ROOM });
    const before = player(s, "p0").modifiers.length;
    breakItem(s, first);
    expect(s.items.some((i) => i.type === INVERTEBRATE_SHELL_ITEM)).toBe(false);
    expect(keys(s).filter((k) => k === "shellExplodedCritical")).toHaveLength(2);
    expect(hp(s, "p0")).toBeLessThanOrEqual(14 - 2 * BLAST);
    expect(player(s, "p0").modifiers.length).toBeGreaterThan(before);
  });

  it("fire can break one lying in a burning room", () => {
    const s = ship();
    s.config = { ...s.config, fire: { ...s.config.fire, spreadChance: 0, breakChance: 1, hullChance: 0 } };
    s.fires = [ROOM];
    shell(s, "a", { kind: "room", id: ROOM });
    fireCycle(s);
    expect(s.items.some((i) => i.id === "a")).toBe(false);
    expect(keys(s)).toContain("shellExploded");
  });

  it("can't be sabotaged", () => {
    const s = ship();
    player(s, "p0").role = "mush";
    shell(s, "a", { kind: "room", id: ROOM });
    expect(offered(s, "p0").some((a) => a.type === "sabotage" && "item" in a && a.item === "a")).toBe(false);
  });

  it("breaks equipment as well as items on a critical, like the grenade (#238)", () => {
    const s = ship(cfg(1));
    s.equipment[ROOM] = [{ id: "e1", type: "SHOWER" }, { id: "e2", type: "BED" }];
    breakItem(s, shell(s, "s1", { kind: "room", id: ROOM }));
    expect(s.equipment[ROOM]!.map((e) => !!e.broken)).toEqual([true, false]);
    expect(s.chat.some((m) => JSON.stringify(m).includes("equipmentBroken"))).toBe(false);
  });
});
