import { describe, expect, it } from "vitest";
import type { LogLine, PlayerView } from "@mush2/shared";
import { addFlashes, damagedBy, FLASH_GAP_MS, flashStep, NO_FLASHES } from "../../src/fx/damageFlash.ts";

// You (p1, kuan_ti) share room A with p2 (chun) and p3 (hua); p4 (jin_su) is in B; p5 (paola) lies dead in A.
const you = { id: "p1", character: "kuan_ti", alive: true, room: "A" };
const players = [
  { id: "p2", character: "chun", alive: true, room: "A" },
  { id: "p3", character: "hua", alive: true, room: "A" },
  { id: "p4", character: "jin_su", alive: true, room: "B" },
  { id: "p5", character: "paola", alive: false, room: "A" },
];
const hostiles = [
  { id: "hostile:1", kind: "pirate" },
  { id: "hostile:2", kind: "pirate" },
  { id: "hostile:3", kind: "vermin" },
];
const view = (log: LogLine[] = [], over: { room?: string; id?: string; logSeen?: number; hostiles?: unknown[] } = {}): PlayerView =>
  ({
    you: { ...you, id: over.id ?? you.id, room: over.room ?? you.room },
    players,
    hostiles: over.hostiles ?? hostiles,
    log,
    logSeen: over.logSeen ?? log.length,
    chat: [],
    chatCounts: {},
    readChannels: [],
  }) as unknown as PlayerView;
const line = (key: string, params: Record<string, string>, over: Partial<LogLine> = {}): LogLine =>
  ({ cycle: 1, key, visibleTo: "all", room: "A", params, ...over }) as LogLine;
const hits = (...lines: LogLine[]) => [...damagedBy(lines, view())].sort();

describe("damagedBy", () => {
  it("flashes a punched player, crit or not", () => {
    expect(hits(line("punched", { name: "chun", target: "hua" }))).toEqual(["p3"]);
    expect(hits(line("punchCrit", { name: "chun", target: "kuan_ti" }))).toEqual(["p1"]);
  });

  it("flashes nothing for private, secret or kinded lines, or another room", () => {
    const p = { name: "chun", target: "hua" };
    expect(hits(line("punched", p, { visibleTo: ["p1"] } as Partial<LogLine>))).toEqual([]);
    expect(hits(line("punched", p, { kind: "secret" } as Partial<LogLine>))).toEqual([]);
    expect(hits(line("punched", p, { room: "B" }))).toEqual([]);
  });

  it("flashes nothing for armour-blocked hits and misses", () => {
    expect(hits(line("punchArmor", { name: "chun", target: "hua" }))).toEqual([]);
    expect(hits(line("punchMissed", { name: "chun", target: "hua" }))).toEqual([]);
    expect(hits(line("punchFumbled", { name: "chun", target: "hua" }))).toEqual([]);
    expect(hits(line("attackArmor", { name: "chun", target: "hua", item: "blaster" }))).toEqual([]);
    expect(hits(line("BLASTER_FAILED_SHOT", { name: "chun", target: "hua", item: "blaster" }))).toEqual([]);
    expect(hits(line("hostileAttackArmor", { hostile: "pirate", hostileId: "hostile:1", target: "hua", item: "blaster" }))).toEqual([]);
  });

  it("flashes nothing for a dead target or one in another room", () => {
    expect(hits(line("punched", { name: "chun", target: "paola" }))).toEqual([]);
    expect(hits(line("punched", { name: "chun", target: "jin_su" }))).toEqual([]);
  });

  it("flashes a player's weapon hit on its target", () => {
    expect(hits(line("BLASTER_SUCCESSFUL_SHOT", { name: "chun", target: "hua", item: "blaster" }))).toEqual(["p3"]);
    expect(hits(line("KNIFE_INSTAGIB_BLED", { name: "chun", target: "hua", item: "knife" }))).toEqual(["p3"]);
  });

  it("flashes the hostile a hostileId names, not its twin", () => {
    expect(hits(line("punchedHostile", { name: "chun", hostile: "pirate", hostileId: "hostile:2" }))).toEqual(["npc:hostile:2"]);
    expect(hits(line("attackedHostile", { name: "chun", hostile: "pirate", hostileId: "hostile:1", item: "blaster" }))).toEqual(["npc:hostile:1"]);
    expect(hits(line("punchedHostile", { name: "chun", hostile: "pirate", hostileId: "hostile:9" }))).toEqual([]);
  });

  it("falls back to the only hostile of its kind when an old line has no hostileId, else flashes nothing", () => {
    expect(hits(line("punchCritHostile", { name: "chun", hostile: "vermin" }))).toEqual(["npc:hostile:3"]);
    expect(hits(line("punchedHostile", { name: "chun", hostile: "pirate" }))).toEqual([]);
    expect(hits(line("hostileBit", { hostile: "pirate", target: "hua" }))).toEqual(["p3"]);
  });

  it("flashes a hostile's target", () => {
    for (const key of ["hostilePunched", "hostilePunchCrit", "hostilePunchNose", "hostileBit"])
      expect(hits(line(key, { hostile: "pirate", hostileId: "hostile:1", target: "chun" }))).toEqual(["p2"]);
    expect(hits(line("hostileAttackHit", { hostile: "pirate", hostileId: "hostile:1", target: "chun", item: "blaster" }))).toEqual(["p2"]);
  });

  it("flashes the attacker too when its weapon hurts its user", () => {
    expect(hits(line("hostileAttackHit", { hostile: "pirate", hostileId: "hostile:1", target: "chun", item: "missile_launcher" }))).toEqual(["npc:hostile:1", "p2"]);
    expect(hits(line("attackedHostile", { name: "chun", hostile: "vermin", hostileId: "hostile:3", item: "missile_launcher" }))).toEqual(["npc:hostile:3", "p2"]);
  });

  it("flashes the whole room, its thrower included, for a grenade, and nothing for its dud", () => {
    expect(hits(line("GRENADE_SUCCESSFUL_THROW_SPLASH_DAMAGE_ALL", { name: "chun", item: "grenade" }))).toEqual(["npc:hostile:1", "npc:hostile:2", "npc:hostile:3", "p1", "p2", "p3"]);
    expect(hits(line("GRENADE_FAILURE_PLACEHOLDER", { name: "chun", item: "grenade" }))).toEqual([]);
  });

  it("flashes a hostile's area attack on the room, the hostile included", () => {
    expect(hits(line("hostileAttackArea", { hostile: "pirate", hostileId: "hostile:1", item: "grenade" }))).toEqual(["npc:hostile:1", "npc:hostile:2", "npc:hostile:3", "p1", "p2", "p3"]);
  });

  it("spares an area attack's attacker when its weapon doesn't hurt its user", () => {
    expect(hits(line("hostileAttackArea", { hostile: "pirate", hostileId: "hostile:1", item: "blaster" }))).toEqual(["npc:hostile:2", "npc:hostile:3", "p1", "p2", "p3"]);
  });

  it("keeps an earlier line's hit on an area attacker it spares", () => {
    const punch = line("punchedHostile", { name: "chun", hostile: "pirate", hostileId: "hostile:1" });
    const area = line("hostileAttackArea", { hostile: "pirate", hostileId: "hostile:1", item: "blaster" });
    expect(hits(punch, area)).toEqual(["npc:hostile:1", "npc:hostile:2", "npc:hostile:3", "p1", "p2", "p3"]);
  });

  it("flashes only the shooter when armour blocks a weapon that hurts its user", () => {
    expect(hits(line("attackArmor", { name: "chun", target: "hua", item: "missile_launcher" }))).toEqual(["p2"]);
    expect(hits(line("hostileAttackArmor", { hostile: "pirate", hostileId: "hostile:1", target: "hua", item: "missile_launcher" }))).toEqual(["npc:hostile:1"]);
  });

  it("flashes a rocket's splash on the room, and its backfire on the shooter", () => {
    const shot = "ROCKET_LAUNCHER_SUCCESSFUL_HIT_2_RANDOM_WOUNDS_4_ITEMS_6_SPLASH";
    expect(hits(line(shot, { name: "chun", target: "hua", item: "missile_launcher" }))).toEqual(["npc:hostile:1", "npc:hostile:2", "npc:hostile:3", "p1", "p2", "p3"]);
    expect(hits(line("ROCKET_LAUNCHER_FUMBLE_6_ITEMS_BACKFIRE_ROCKETTED", { name: "chun", item: "missile_launcher" }))).toEqual(["p2"]);
    expect(hits(line("ROCKET_LAUNCHER_FUMBLE_8_SPLASH_50_PERCENT_4_ITEMS", { name: "chun", item: "missile_launcher" }))).toEqual(["npc:hostile:1", "npc:hostile:2", "npc:hostile:3", "p1", "p3"]);
    expect(hits(line("ROCKET_LAUNCHER_MISS_10_ITEMS", { name: "chun", item: "missile_launcher" }))).toEqual([]);
  });

  it("ignores unrelated lines and unknown weapons", () => {
    expect(hits(line("chitchatted", { name: "chun" }), line("SOMETHING", { name: "chun", target: "hua", item: "spoon" }))).toEqual([]);
  });
});

describe("addFlashes", () => {
  it("counts a flash per id and merges hits closer than the gap", () => {
    const a = addFlashes(NO_FLASHES, ["p1", "p2"], 1000);
    expect(a.counts.get("p1")).toBe(1);
    expect(addFlashes(a, ["p1"], 1000 + FLASH_GAP_MS - 1)).toBe(a);
    const b = addFlashes(a, ["p1"], 1000 + FLASH_GAP_MS);
    expect(b.counts.get("p1")).toBe(2);
    expect(b.counts.get("p2")).toBe(1);
    expect(a.counts.get("p1")).toBe(1);
  });

  it("returns the same object when nothing is new", () => {
    expect(addFlashes(NO_FLASHES, [], 0)).toBe(NO_FLASHES);
  });
});

describe("flashStep", () => {
  const old = line("punched", { name: "chun", target: "hua" });
  const fresh = line("punchCrit", { name: "hua", target: "chun" });
  const first = flashStep(null, view([old]), false);

  it("flashes nothing for the history in the first view", () => {
    expect([...first.hit]).toEqual([]);
  });

  it("flashes a new line after that, once", () => {
    const next = flashStep(first.seen, view([old, fresh]), false);
    expect([...next.hit]).toEqual(["p2"]);
    expect([...flashStep(next.seen, view([old, fresh]), false).hit]).toEqual([]);
  });

  it("flashes nothing on a snap, and the line stays read", () => {
    const snapped = flashStep(first.seen, view([old, fresh]), true);
    expect([...snapped.hit]).toEqual([]);
    expect([...flashStep(snapped.seen, view([old, fresh]), false).hit]).toEqual([]);
  });

  it("flashes nothing after a Transfer to another body", () => {
    expect([...flashStep(first.seen, view([old, fresh], { id: "p3" }), false).hit]).toEqual([]);
  });

  it("flashes nothing when the room changed", () => {
    const there = line("punched", { name: "chun", target: "hua" }, { room: "B" });
    expect([...flashStep(first.seen, view([old, there], { room: "B" }), false).hit]).toEqual([]);
  });
});

describe("damagedBy without a you", () => {
  it("never flashes an observer's placeholder, even when its character is hit", () => {
    const punch = line("punched", { name: "chun", target: "kuan_ti" });
    expect([...damagedBy([punch], view(), true)]).toEqual([]);
    expect([...damagedBy([line("punched", { name: "chun", target: "hua" })], view(), true)]).toEqual(["p3"]);
  });
});
