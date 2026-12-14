import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { DEFAULT_CONFIG, PRESELECTION } from "../src/config.ts";
import { huntersFollow, huntersPerCyclePoints } from "../src/hunters.ts";
import { followingHuntersShare } from "../src/modifiers.ts";
import { joinShip, preselectionDeadline } from "../src/preselection.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { PROJECT_STATUS } from "../src/projects.ts";
import { RESEARCH_COMPLETE, researchStatus } from "../src/research.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameConfig, GameState } from "../src/types.ts";
import { clone, costOf, type DeepPartial, makeSeats, must, nextCycle, noHunters, offered, player, testConfig, noAlternates } from "./support.ts";

const TURRET_ROOM = "LASER_TURRET_A_0";
const TURRET = "LASER_TURRET_A_0:TURRET_COMMAND";
const shoot = (hunter: string, equipment = TURRET): Action => ({ type: "turret_attack", equipment, hunter });
const repair = (item: string): Action => ({ type: "repair_hull", item });
/** Why `id` can't do `action` (null if they can): `applyAction` only says "illegal_action". */
const refusal = (s: GameState, id: string, action: Action) => ACTIONS[action.type]!.check(s, player(s, id), action);
const wire = (action: unknown) => parseGameMessage(JSON.stringify({ type: "action", action }));

/** p0 and p1 at a turret, p2 in the laboratory, with one hunter on the field. `config` tunes the rules (no waves by default). */
function ship(config: DeepPartial<GameConfig> = {}): GameState {
  const s = createGame(makeSeats(3), testConfig(config), 3);
  player(s, "p0").room = player(s, "p1").room = TURRET_ROOM;
  player(s, "p2").room = "LABORATORY";
  s.hunters.list.push({ id: "h1", hp: s.config.hunters.types.hunter.hp, hitChance: s.config.hunters.types.hunter.hitChance, target: null, type: "hunter", countdown: null });
  return s;
}

const turrets = (overrides: Partial<GameConfig["turrets"]>) => ({ turrets: overrides });
const hullRepair = (overrides: Partial<GameConfig["hullRepair"]>) => ({ hullRepair: overrides });

describe("hunter numbers", () => {
  it("pins the opening wave count and pool growth (day + 6, +1 from day 5, +2 from day 10)", () => {
    expect(DEFAULT_CONFIG.hunters.openingWave).toBe(4);
    const s = ship();
    expect([1, 4, 5, 9, 10].map((day) => huntersPerCyclePoints(s, day))).toEqual([7, 10, 12, 16, 18]);
  });
});

describe("hunter waves", () => {
  it("spawns 4 opening hunters at creation without pre-selection, spending the 40 starting points", () => {
    const s = createGame(makeSeats(3), DEFAULT_CONFIG, 3);
    expect([s.hunters.points, s.hunters.since]).toEqual([0, s.cycle]);
    expect(s.hunters.list).toHaveLength(DEFAULT_CONFIG.hunters.openingWave);
    expect(s.hunters.list.every((h) => h.type === "hunter")).toBe(true);
    expect(s.chat.findLast((m) => m.channel === "announcements" && m.system?.key === "hunterWave")).toMatchObject({ from: null, system: { key: "hunterWave", params: { count: 4 } } });
  });

  it("spawns the opening wave when a pre-selection ship is created; waves roll and the crew can shoot, but hunters hold fire until Mush selection", () => {
    const preConfig: GameConfig = { ...DEFAULT_CONFIG, preselection: { ...PRESELECTION, seats: 4 }, hunters: { ...DEFAULT_CONFIG.hunters, waveChance: 1 }, startBrokenEquipment: [] };
    let pre = createGame([], noAlternates(preConfig), 1);
    const startedAt = pre.cycle;
    expect([pre.hunters.points, pre.hunters.since]).toEqual([0, startedAt]);
    expect(pre.hunters.list).toHaveLength(DEFAULT_CONFIG.hunters.openingWave);
    expect(pre.hunters.list.every((h) => h.type === "hunter")).toBe(true);
    expect(pre.chat.filter((m) => m.channel === "announcements" && m.system?.key === "hunterWave")).toHaveLength(1);

    const seats = makeSeats(4);
    for (const seat of seats.slice(0, 3)) pre = must(joinShip(pre, seat));
    expect(pre.hunters.list).toHaveLength(DEFAULT_CONFIG.hunters.openingWave);

    // Hunters aim but never fire, even when they can't miss; turrets and the shield recharge; the pool grows and rolls.
    for (const h of pre.hunters.list) h.hitChance = 1;
    pre.turrets[TURRET] = 2;
    pre.bios.plasma_shield = true;
    pre.ship.plasmaShield = 10;
    const gain1 = huntersPerCyclePoints(pre, 1);
    pre = nextCycle(pre);
    expect(pre.hunters.list.every((h) => h.target !== null)).toBe(true);
    expect(pre.turrets[TURRET]).toBe(3);
    expect(pre.ship.plasmaShield).toBe(15);
    expect(pre.hunters.points).toBe(gain1);
    pre.hunters.points = 10;
    const beforeRoll = pre.hunters.list.length;
    for (let i = 0; i < 4; i++) pre = nextCycle(pre);
    expect(pre.preselection).toBe(true);
    expect(pre.hunters.list.length).toBeGreaterThan(beforeRoll);
    expect(pre.ship.hull).toBe(DEFAULT_CONFIG.ship.hull.start);

    // A pre-selection player can shoot from a turret.
    const shooter = player(pre, seats[0]!.id);
    shooter.room = TURRET_ROOM;
    const target = pre.hunters.list[0]!.id;
    expect(refusal(pre, shooter.id, shoot(target))).toBeNull();

    // Filling the ship ends pre-selection without resetting the pool or spawning another opening wave; then they fire.
    const pointsBeforeFull = pre.hunters.points;
    const countBeforeFull = pre.hunters.list.length;
    pre = must(joinShip(pre, seats[3]!));
    expect(pre.preselection).toBe(false);
    expect([pre.hunters.points, pre.hunters.since]).toEqual([pointsBeforeFull, startedAt]);
    expect(pre.hunters.list).toHaveLength(countBeforeFull);
    expect(pre.chat.filter((m) => m.channel === "announcements" && m.system?.key === "hunterWave").length).toBeGreaterThan(0);
    pre.config = { ...pre.config, hunters: { ...pre.config.hunters, waveChance: 0 } };
    pre.bios.plasma_shield = false;
    pre = nextCycle(pre);
    expect(pre.ship.hull).toBeLessThan(DEFAULT_CONFIG.ship.hull.start);
  });

  it("starts the hunters at Mush selection for a stored pre-selection ship that has none yet", () => {
    const rules = { ...PRESELECTION, seats: 8, endsOn: { day: 1, cycle: 3 } };
    let pre = createGame([], noAlternates({ ...DEFAULT_CONFIG, preselection: rules }), 1);
    pre.hunters = { points: 0, since: null, list: [], nextId: 1 };
    for (const seat of makeSeats(3)) pre = must(joinShip(pre, seat));
    expect(pre.hunters.list).toEqual([]);
    const deadline = preselectionDeadline(pre, rules);
    while (pre.cycle < deadline) pre = nextCycle(pre);
    expect(pre.preselection).toBe(false);
    expect([pre.hunters.points, pre.hunters.since]).toEqual([0, pre.cycle]);
    expect(pre.hunters.list).toHaveLength(DEFAULT_CONFIG.hunters.openingWave);
  });

  it("on the first cycle change after Mush selection, the roll spends the pool, one hunter per 10, the rest kept, and NERON tells everyone", () => {
    let s = createGame(makeSeats(3), testConfig({ hunters: { waveChance: 1 } }), 3);
    const before = s.hunters.points + huntersPerCyclePoints(s, 1);
    s = nextCycle(s);
    const count = Math.floor(before / 10);
    expect(s.hunters.list).toHaveLength(count);
    expect(s.hunters.points).toBe(before % 10);
    expect(s.hunters.list[0]).toEqual({ id: "hunter-1", hp: 6, hitChance: 0.8, target: null, type: "hunter", countdown: null });
    // Found by key: other lines (a wandering drone's, #411) may come after it.
    const wave = s.chat.findLast((m) => m.channel === "announcements" && m.system?.key === "hunterWave");
    expect(wave).toMatchObject({ channel: "announcements", from: null, system: { key: "hunterWave", params: { count } } });
    for (const id of ["p0", "p1", "p2"]) expect(viewFor(s, id).hunters.count).toBe(count);
  });

  it("a failed roll keeps the pool growing", () => {
    let s = createGame(makeSeats(3), noHunters(DEFAULT_CONFIG), 3);
    for (let i = 0; i < 4; i++) s = nextCycle(s);
    expect(s.hunters.list).toEqual([]);
    expect(s.hunters.points).toBe(40 + 4 * huntersPerCyclePoints(s, 1));
  });
});

describe("a hunter's turn", () => {
  it("spends its first action picking the ship, then shoots; a hit does 2-4 through the shield and it picks again", () => {
    let s = ship();
    s.bios.plasma_shield = true;
    s.ship.plasmaShield = 50;
    s.hunters.list[0]!.hitChance = 1;
    s = nextCycle(s);
    expect(s.hunters.list[0]!.target).toEqual({ kind: "ship" });
    expect([s.ship.hull, s.ship.plasmaShield]).toEqual([100, 55]);
    s = nextCycle(s);
    const lost = 100 - s.ship.hull + (60 - s.ship.plasmaShield);
    expect(lost).toBeGreaterThanOrEqual(2);
    expect(lost).toBeLessThanOrEqual(4);
    expect(s.hunters.list[0]).toMatchObject({ target: null, hitChance: 0.8 });
    expect(s.log.some((e) => e.key.startsWith("hunter") && e.key !== "hunterWave")).toBe(false);
  });

  it("everyone sees how many hunters have a target, but never which ones or what they aim at", () => {
    let s = ship();
    s.hunters.list.push({ ...s.hunters.list[0]!, id: "hunter-extra" });
    for (const id of ["p0", "p1", "p2"]) expect(viewFor(s, id).hunters).toMatchObject({ count: 2, targeting: 0 });
    s = clone(s);
    s.hunters.list[0]!.target = { kind: "ship" };
    for (const id of ["p0", "p1", "p2"]) {
      const hunters = viewFor(s, id).hunters;
      expect(hunters).toMatchObject({ count: 2, targeting: 1 });
      expect(JSON.stringify(hunters)).not.toContain("target\"");
    }
  });

  it("each miss adds 10% to its next shot", () => {
    let s = ship();
    s.hunters.list[0]!.target = { kind: "ship" };
    s.hunters.list[0]!.hitChance = 0;
    s = nextCycle(s);
    expect(s.hunters.list[0]).toMatchObject({ target: { kind: "ship" }, hitChance: 0.1 });
    expect(s.ship.hull).toBe(100);
  });

  it("at 0 hull the Daedalus explodes and everyone dies", () => {
    let s = ship();
    s.ship.hull = 1;
    s.ship.plasmaShield = 0;
    Object.assign(s.hunters.list[0]!, { target: { kind: "ship" }, hitChance: 1 });
    s = nextCycle(s);
    expect(s.ship.hull).toBe(0);
    expect(s.players.every((p) => !p.alive)).toBe(true);
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "ship_destroyed"]);
    expect(s.chat.some((m) => m.channel === "announcements" && m.system?.key === "shipDestroyed")).toBe(true);
  });
});

describe("the cycle change", () => {
  it("recharges each turret by 1 up to 4, and the shield by 5 up to 100 while the emitter works and the BIOS has it on", () => {
    let s = ship();
    s.bios.plasma_shield = true;
    s.turrets[TURRET] = 2;
    s.ship.plasmaShield = 97;
    s = nextCycle(s);
    expect([s.turrets[TURRET], s.ship.plasmaShield]).toEqual([3, 100]);
    s = nextCycle(s);
    expect(s.turrets[TURRET]).toBeUndefined(); // full
    s.bios.plasma_shield = false;
    s.ship.plasmaShield = 40;
    s = nextCycle(s);
    expect(s.ship.plasmaShield).toBe(40);
    s.bios.plasma_shield = true;
    Object.values(s.equipment).flat().find((e) => e.type === "PLASMA_SHIELD")!.broken = true;
    s.ship.plasmaShield = 0;
    s = nextCycle(s);
    expect(s.ship.plasmaShield).toBe(0);
  });
});

describe("shooting from a turret", () => {
  it("is offered at a turret for each hunter, to anyone alive (Mush and dirty included), for 1 AP at 30%", () => {
    const s = ship();
    s.hunters.list.push({ id: "h2", hp: 6, hitChance: 0.8, target: null, type: "hunter", countdown: null });
    player(s, "p1").statuses.push("dirty");
    for (const id of ["p0", "p1"]) expect(offered(s, id).filter((a) => a.type === "turret_attack")).toEqual([shoot("h1"), shoot("h2")]);
    expect(offered(s, "p2").filter((a) => a.type === "turret_attack")).toEqual([]);
    expect(costOf(s, "p0", shoot("h1"))).toEqual({ ap: 1, mp: 0 });
    const o = viewFor(s, "p0").actions.find((a) => a.action.type === "turret_attack")!;
    expect(o.chance).toBeCloseTo(0.3);
  });

  it("a hit costs a charge, does 2-4 damage, resets the miss streak, and only the shooter is told", () => {
    let s = ship(turrets({ chance: 1 }));
    s.failureStreaks.p0 = { turret_attack: 2 };
    s = must(applyAction(s, "p0", shoot("h1")));
    expect(s.turrets[TURRET]).toBe(3);
    expect(s.hunters.list[0]!.hp).toBeGreaterThanOrEqual(2);
    expect(s.hunters.list[0]!.hp).toBeLessThanOrEqual(4);
    expect(s.failureStreaks.p0).toBeUndefined();
    expect(s.log.at(-1)).toMatchObject({ key: "turretHit", visibleTo: ["p0"], params: { damage: 6 - s.hunters.list[0]!.hp } });
  });

  it("a miss costs a charge too, and each miss in a row multiplies the next chance by 1.25", () => {
    let s = ship(turrets({ chance: 0 }));
    s = must(applyAction(s, "p0", shoot("h1")));
    expect([s.turrets[TURRET], s.failureStreaks.p0?.turret_attack, s.hunters.list[0]!.hp]).toEqual([3, 1, 6]);
    expect(s.log.at(-1)).toMatchObject({ key: "turretMiss", visibleTo: ["p0"] });
    const odds = ship();
    odds.failureStreaks.p0 = { turret_attack: 2 };
    expect(viewFor(odds, "p0").actions.find((a) => a.action.type === "turret_attack")!.chance).toBeCloseTo(0.3 * 1.25 ** 2);
  });

  it("a kill removes the hunter and is public in the turret room", () => {
    let s = ship(turrets({ chance: 1 }));
    s.hunters.list[0]!.hp = 1;
    s = must(applyAction(s, "p0", shoot("h1")));
    expect(s.hunters.list).toEqual([]);
    expect(s.log.filter((e) => e.key !== "gloryGained").at(-1)).toMatchObject({ key: "hunterDestroyed", room: TURRET_ROOM, visibleTo: "all", params: { name: player(s, "p0").character } });
    expect(viewFor(s, "p1").log.at(-1)?.key).toBe("hunterDestroyed");
    expect(viewFor(s, "p2").log.some((e) => e.key === "hunterDestroyed")).toBe(false);
  });

  it("is refused with no charges, at another room's turret, or at a gone hunter (allowed in pre-selection); the state stays as it was", () => {
    const s = ship();
    s.turrets[TURRET] = 0;
    const before = clone(s);
    expect(applyAction(s, "p0", shoot("h1"))).toEqual({ ok: false, error: "illegal_action" });
    expect(refusal(s, "p0", shoot("h1"))).toBe("no_charges");
    expect(refusal(s, "p0", shoot("h1", "LASER_TURRET_B_0:TURRET_COMMAND"))).toBe("cant_shoot");
    expect(refusal(s, "p0", shoot("nope"))).toBe("no_such_hunter");
    expect(s).toEqual(before);

    // Turret and patrol attacks are allowed during pre-selection so the crew can fight the opening wave.
    s.turrets[TURRET] = 1;
    s.preselection = true;
    expect(refusal(s, "p1", shoot("h1"))).toBeNull();
    player(s, "p2").room = "PATROL_SHIP_A_0";
    expect(refusal(s, "p2", { type: "patrol_attack", equipment: "PATROL_SHIP_A_0:PATROL_COMMAND", hunter: "h1" })).toBeNull();
  });

  it("each hunter's hp and the turrets' charges go only to the living in a turret room (or flying); the count to everyone", () => {
    const s = ship();
    s.turrets[TURRET] = 2;
    expect(viewFor(s, "p0").hunters).toEqual({
      count: 1,
      targeting: 0,
      list: [{ id: "h1", type: "hunter", hp: 6, countdown: null }],
      merchants: [],
      turrets: expect.objectContaining({ [TURRET]: 2, "LASER_TURRET_B_2:TURRET_COMMAND": 4 }),
      gunners: {},
      hostilesAboard: 0,
    });
    expect(Object.keys(viewFor(s, "p0").hunters.turrets!)).toHaveLength(6);
    expect(viewFor(s, "p2").hunters).toEqual({ count: 1, targeting: 0, list: null, merchants: null, turrets: null, gunners: null, hostilesAboard: 0 });
    player(s, "p1").alive = false;
    expect(viewFor(s, "p1").hunters).toEqual({ count: 1, targeting: 0, list: null, merchants: null, turrets: null, gunners: null, hostilesAboard: 0 });
  });

  it("gunners see who sits on each turret's chair, by character; someone standing at one, the dead and others' rooms see nothing", () => {
    const s = ship();
    const other = "LASER_TURRET_B_2:TURRET_COMMAND";
    player(s, "p1").room = "LASER_TURRET_B_2";
    player(s, "p1").spot = { kind: "occupancy", equipment: other, chair: 0 };
    player(s, "p0").spot = { kind: "occupancy", equipment: TURRET }; // standing: the chair is not taken
    expect(viewFor(s, "p0").hunters.gunners).toEqual({ [other]: player(s, "p1").character });
    expect(viewFor(s, "p1").hunters.gunners).toEqual({ [other]: player(s, "p1").character });
    expect(viewFor(s, "p2").hunters.gunners).toBeNull();
    player(s, "p1").alive = false;
    expect(viewFor(s, "p0").hunters.gunners).toEqual({});
  });

  it("parses from the wire", () => {
    expect(wire(shoot("h1"))).toEqual({ type: "action", action: shoot("h1") });
    expect(wire({ type: "turret_attack", equipment: TURRET })).toBeNull();
  });
});

describe("repairing the hull", () => {
  /** p2 in the laboratory with a scrap on the floor and one in hand, the hull at 90. */
  function damaged(config: DeepPartial<GameConfig> = {}): GameState {
    const s = ship(config);
    s.ship.hull = 90;
    s.items.push({ id: "floor", type: "metal_scraps", at: { kind: "room", id: "LABORATORY" } });
    s.items.push({ id: "hand", type: "metal_scraps", at: { kind: "player", id: "p2" } });
    return s;
  }

  it("is offered for each scrap in reach, anywhere, while the hull isn't full, for 1 AP at 25%", () => {
    const s = damaged();
    expect(offered(s, "p2").filter((a) => a.type === "repair_hull")).toEqual([repair("floor"), repair("hand")]);
    expect(offered(s, "p0").filter((a) => a.type === "repair_hull")).toEqual([]);
    expect(costOf(s, "p2", repair("hand"))).toEqual({ ap: 1, mp: 0 });
    expect(viewFor(s, "p2").actions.find((a) => a.action.type === "repair_hull")!.chance).toBeCloseTo(0.25);
    s.ship.hull = 100;
    expect(offered(s, "p2").filter((a) => a.type === "repair_hull")).toEqual([]);
    expect(refusal(s, "p2", repair("hand"))).toBe("hull_full");
  });

  it("a success adds 5 hull up to 100, uses up the scrap, and is public in the room", () => {
    let s = damaged(hullRepair({ chance: 1 }));
    s = must(applyAction(s, "p2", repair("hand")));
    expect(s.ship.hull).toBe(95);
    expect(s.items.some((i) => i.id === "hand")).toBe(false);
    expect(s.log.find((e) => e.key === "hullRepaired")).toMatchObject({ room: "LABORATORY", visibleTo: "all" });
    s.ship.hull = 98;
    s = must(applyAction(s, "p2", repair("floor")));
    expect(s.ship.hull).toBe(100);
  });

  it("a failure keeps the scrap and only the repairer is told", () => {
    let s = damaged(hullRepair({ chance: 0 }));
    s = must(applyAction(s, "p2", repair("hand")));
    expect(s.ship.hull).toBe(90);
    expect(s.items.some((i) => i.id === "hand")).toBe(true);
    expect(s.log.find((e) => e.key === "hullRepairFailed")).toMatchObject({ visibleTo: ["p2"] });
  });

  it("is refused for another room's scrap or a non-scrap", () => {
    const s = damaged();
    s.items.push({ id: "wrench", type: "wrench", at: { kind: "player", id: "p2" } });
    expect(refusal(s, "p0", repair("floor"))).toBe("cant_repair_hull");
    expect(refusal(s, "p2", repair("wrench"))).toBe("cant_repair_hull");
    expect(wire(repair("hand"))).toEqual({ type: "action", action: repair("hand") });
  });
});

describe("hunters following a jump", () => {
  const TERMINAL = "COMMAND_CENTER:PILOT_MODULE";
  const travel: Action = { type: "travel", equipment: TERMINAL };
  const leave: Action = { type: "leave_orbit", equipment: TERMINAL };

  /** p0, the Commander, at the Command terminal with fuel loaded, and `n` hunters with distinct hp, all aiming. */
  function jumpReady(n: number, config: DeepPartial<GameConfig> = {}): GameState {
    const s = ship(config);
    player(s, "p0").room = "COMMAND_CENTER";
    s.titles.commander = "p0";
    s.ship.combustion = 2;
    s.hunters.list = Array.from({ length: n }, (_, i) => ({ id: `h${i + 1}`, hp: i + 1, hitChance: 0.9, target: { kind: "ship" }, type: "hunter", countdown: null }));
    return s;
  }

  it("half the hunters, rounded up, follow a travel; they keep their hp and lose their aim", () => {
    for (const n of [1, 2, 3, 5]) {
      const s = jumpReady(n);
      const next = must(applyAction(s, "p0", travel));
      expect(next.hunters.list).toHaveLength(Math.ceil(n * DEFAULT_CONFIG.hunters.followShare));
      for (const h of next.hunters.list) {
        expect(h).toEqual({ id: h.id, hp: s.hunters.list.find((o) => o.id === h.id)!.hp, hitChance: s.config.hunters.types.hunter.hitChance, target: null, type: "hunter", countdown: null });
      }
      expect(next.hunters.points).toBe(s.hunters.points);
    }
  });

  it("which ones follow comes from the seed, and the followers keep their order", () => {
    const picks = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = jumpReady(4);
      s.rng = seed;
      const ids = must(applyAction(s, "p0", travel)).hunters.list.map((h) => h.id);
      expect(ids).toEqual([...ids].sort());
      expect(must(applyAction(s, "p0", travel)).hunters.list.map((h) => h.id)).toEqual(ids);
      picks.add(ids.join());
    }
    expect(picks.size).toBeGreaterThan(1);
  });

  it("leaving orbit is a jump too", () => {
    const s = jumpReady(4);
    s.navigation.orbit = "planet-x";
    expect(must(applyAction(s, "p0", leave)).hunters.list).toHaveLength(2);
  });

  it("a jump with no hunters around brings none, and one with no fuel loaded leaves them all", () => {
    expect(must(applyAction(jumpReady(0), "p0", travel)).hunters.list).toEqual([]);
    const dry = jumpReady(3);
    dry.ship.combustion = 0;
    expect(must(applyAction(dry, "p0", travel)).hunters.list).toEqual(dry.hunters.list);
    const stuck = jumpReady(3);
    stuck.ship.combustion = 0;
    stuck.navigation.orbit = "planet-x";
    expect(must(applyAction(stuck, "p0", leave)).hunters.list).toEqual(stuck.hunters.list);
  });

  it("the share is tunable, and living holders' crewFollowingHunters hooks fold it (Space Tactics' seam), kept within 0-1", () => {
    expect(must(applyAction(jumpReady(4, { hunters: { followShare: 0 } }), "p0", travel)).hunters.list).toEqual([]);
    const s = jumpReady(1);
    player(s, "p1").modifiers = ["tactics"];
    const registry = { tactics: { crewFollowingHunters: (share: number) => share * 0.66 } };
    expect(followingHuntersShare(0.5, s, registry)).toBeCloseTo(0.33);
    expect(followingHuntersShare(2, s, {})).toBe(1);
    player(s, "p1").alive = false;
    expect(followingHuntersShare(0.5, s, registry)).toBe(0.5);
  });

  it("Trail Reducer halves the following share (50% -> 25%) for share hunters on travel and leave orbit, leaving Trax unaffected", () => {
    expect(PROJECT_STATUS.TRAIL_REDUCER).toBe("full");
    expect(DEFAULT_CONFIG.project.trailReducer.followMultiplier).toBe(0.5);
    const partial = jumpReady(4);
    partial.projects.TRAIL_REDUCER = 99;
    expect(must(applyAction(partial, "p0", travel)).hunters.list).toHaveLength(2);

    const expectedShare = DEFAULT_CONFIG.hunters.followShare * DEFAULT_CONFIG.project.trailReducer.followMultiplier;
    for (const n of [1, 2, 4, 8]) {
      const s = jumpReady(n);
      s.projects.TRAIL_REDUCER = 100;
      expect(must(applyAction(s, "p0", travel)).hunters.list).toHaveLength(Math.ceil(n * expectedShare));
    }

    const orb = jumpReady(8);
    orb.projects.TRAIL_REDUCER = 100;
    orb.navigation.orbit = "planet-x";
    expect(must(applyAction(orb, "p0", leave)).hunters.list).toHaveLength(Math.ceil(8 * expectedShare));

    // Mix via travel (no Arack, which blocks travel): 4 plain -> 1 follows; 2 Trax -> both follow; 1 asteroid + 1 dice -> never follow.
    const mixedTravel = jumpReady(0);
    mixedTravel.projects.TRAIL_REDUCER = 100;
    mixedTravel.hunters.list = [
      { id: "h1", hp: 6, hitChance: 0.8, target: null, type: "hunter", countdown: null },
      { id: "h2", hp: 6, hitChance: 0.8, target: null, type: "hunter", countdown: null },
      { id: "h3", hp: 6, hitChance: 0.8, target: null, type: "hunter", countdown: null },
      { id: "h4", hp: 6, hitChance: 0.8, target: null, type: "hunter", countdown: null },
      { id: "t1", hp: 10, hitChance: 0.5, target: null, type: "trax", countdown: null },
      { id: "t2", hp: 10, hitChance: 0.5, target: null, type: "trax", countdown: null },
      { id: "a1", hp: 20, hitChance: 1, target: null, type: "asteroid", countdown: 6 },
      { id: "d1", hp: 30, hitChance: 0.6, target: null, type: "dice", countdown: null },
    ];
    const afterTravel = must(applyAction(mixedTravel, "p0", travel)).hunters.list;
    expect(afterTravel.filter((h) => h.type === "trax")).toHaveLength(2);
    expect(afterTravel.filter((h) => h.type === "hunter")).toHaveLength(1);
    expect(afterTravel.filter((h) => h.type === "asteroid" || h.type === "dice")).toHaveLength(0);

    // Aracks ("share") are also halved by Trail Reducer when huntersFollow runs.
    const withAracks = jumpReady(0);
    withAracks.projects.TRAIL_REDUCER = 100;
    withAracks.hunters.list = [
      { id: "s1", hp: 6, hitChance: 0.4, target: null, type: "spider", countdown: null },
      { id: "s2", hp: 6, hitChance: 0.4, target: null, type: "spider", countdown: null },
      { id: "s3", hp: 6, hitChance: 0.4, target: null, type: "spider", countdown: null },
      { id: "s4", hp: 6, hitChance: 0.4, target: null, type: "spider", countdown: null },
    ];
    huntersFollow(withAracks);
    expect(withAracks.hunters.list).toHaveLength(1);

    // Stacks with crewFollowingHunters hooks.
    const hooked = jumpReady(1);
    hooked.projects.TRAIL_REDUCER = 100;
    player(hooked, "p1").modifiers = ["tactics"];
    const registry = { tactics: { crewFollowingHunters: (share: number) => share * 0.66 } };
    expect(followingHuntersShare(0.5, hooked, registry)).toBeCloseTo(0.5 * 0.66 * 0.5);
  });
});

describe("an ignored battle", () => {
  it("waves arrive and shoot unopposed through the shield until the hull gives out and the Daedalus explodes", () => {
    // Nobody acts. Oxygen and incidents are switched off so the crew lives long enough for the hunters to finish the job.
    let s = createGame(makeSeats(3), testConfig({ hunters: { waveChance: DEFAULT_CONFIG.hunters.waveChance }, ship: { oxygen: { perCycle: 0 } } }), 3);
    const { plasmaShield, hull } = s.config.ship;
    expect([s.ship.plasmaShield, s.ship.hull]).toEqual([plasmaShield.start, hull.start]);
    let sawHunters = false;
    let hullHits = 0;
    let cycles = 0;
    while (s.phase === "playing") {
      expect(++cycles).toBeLessThan(500);
      const before = s.ship;
      s = nextCycle(s);
      sawHunters ||= s.hunters.list.length > 0;
      // Only the shield regenerates on its own: the hull never goes up, the shield by at most its regen.
      const regenerated = Math.min(plasmaShield.max, before.plasmaShield + plasmaShield.regen);
      expect(s.ship.hull).toBeLessThanOrEqual(before.hull);
      expect(s.ship.plasmaShield).toBeLessThanOrEqual(regenerated);
      if (s.ship.hull < before.hull) {
        hullHits++;
        // The shield takes its share of every hit while it has any left (visible unless regen tops it back up to max).
        if (before.plasmaShield > 0 && before.plasmaShield + plasmaShield.regen <= plasmaShield.max) expect(s.ship.plasmaShield).toBeLessThan(regenerated);
      }
    }
    expect(sawHunters).toBe(true);
    expect(hullHits).toBeGreaterThan(1);
    expect(s.ship.hull).toBe(0);
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "ship_destroyed"]);
  });
});

describe("Meridon scrambler (FUNGUS_SCRAMBLER)", () => {
  const scrambler = (chance: number): DeepPartial<GameConfig> => ({ hunters: { meridonScramblerChance: chance } });

  it("pins the 20% chance and marks FUNGUS_SCRAMBLER full", () => {
    expect(DEFAULT_CONFIG.hunters.meridonScramblerChance).toBe(0.2);
    expect(researchStatus("FUNGUS_SCRAMBLER")).toBe("full");
  });

  it("does nothing until FUNGUS_SCRAMBLER reaches 100%", () => {
    const s = ship(scrambler(1));
    s.research.FUNGUS_SCRAMBLER = RESEARCH_COMPLETE - 1;
    s.hunters.list.push({ id: "h2", hp: 6, hitChance: 1, target: { kind: "ship" }, type: "hunter", countdown: null });
    const next = nextCycle(s);
    expect(next.hunters.list.find((h) => h.id === "h1")?.target).toEqual({ kind: "ship" });
  });

  it("targets another shooting hunter (never self or an asteroid) and falls back when alone", () => {
    const solo = ship(scrambler(1));
    solo.research.FUNGUS_SCRAMBLER = RESEARCH_COMPLETE;
    solo.hunters.list.push({ id: "ast", hp: 20, hitChance: 1, target: null, type: "asteroid", countdown: 6 });
    expect(nextCycle(solo).hunters.list.find((h) => h.id === "h1")?.target).toEqual({ kind: "ship" });

    const pair = ship(scrambler(1));
    pair.research.FUNGUS_SCRAMBLER = RESEARCH_COMPLETE;
    pair.hunters.list.push({ id: "ast", hp: 20, hitChance: 1, target: null, type: "asteroid", countdown: 6 });
    pair.hunters.list.push({ id: "h2", hp: 6, hitChance: 1, target: { kind: "ship" }, type: "hunter", countdown: null });
    expect(nextCycle(pair).hunters.list.find((h) => h.id === "h1")?.target).toEqual({ kind: "hunter", id: "h2" });

    let teammatePicks = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const s = ship();
      s.rng = seed;
      s.research.FUNGUS_SCRAMBLER = RESEARCH_COMPLETE;
      s.hunters.list.push({ id: "h2", hp: 6, hitChance: 1, target: { kind: "ship" }, type: "hunter", countdown: null });
      if (nextCycle(s).hunters.list.find((h) => h.id === "h1")?.target?.kind === "hunter") teammatePicks++;
    }
    expect(teammatePicks).toBeGreaterThan(5);
    expect(teammatePicks).toBeLessThan(40);
  });

  it("damages the targeted teammate (respecting armor), drops debris on kill, clears its own target, and skips dead teammates' remaining actions", () => {
    const s = ship(scrambler(0));
    s.research.FUNGUS_SCRAMBLER = RESEARCH_COMPLETE;
    s.hunters.list = [
      { id: "h1", hp: 6, hitChance: 1, target: { kind: "hunter", id: "h2" }, type: "hunter", countdown: null },
      { id: "h2", hp: 2, hitChance: 1, target: { kind: "ship" }, type: "hunter", countdown: null },
      { id: "d1", hp: 30, hitChance: 1, target: { kind: "hunter", id: "h3" }, type: "hunter", countdown: null },
      { id: "h3", hp: 10, hitChance: 1, target: { kind: "ship" }, type: "dice", countdown: null },
    ];
    // Make h1 kill h2 (hp 2 <= min damage 2) before h2 can shoot the Daedalus; d1 hits dice h3 (armor 1 reduces 2..4 to 1..3).
    const logBefore = s.log.length;
    const hullBefore = s.ship.hull;
    const next = nextCycle(s);
    expect(next.hunters.list.some((h) => h.id === "h2")).toBe(false);
    expect(next.space.length).toBeGreaterThan(0);
    expect(next.hunters.list.find((h) => h.id === "h1")?.target).toBeNull();
    expect(next.hunters.list.find((h) => h.id === "d1")?.target).toBeNull();
    expect(next.hunters.list.find((h) => h.id === "h3")!.hp).toBeLessThan(10);
    expect(next.hunters.list.find((h) => h.id === "h3")!.hp).toBeGreaterThanOrEqual(7);
    // h2 never shot the Daedalus; only h3 (dice, 3 actions) shot the Daedalus.
    expect(next.log.slice(logBefore).some((e) => e.key.includes("hunter") || e.key.includes("Hunter"))).toBe(false);
    expect(next.ship.hull).toBeLessThan(hullBefore);
  });

  it("spends its action picking a new target when its targeted teammate was already destroyed", () => {
    const s = ship(scrambler(0));
    s.research.FUNGUS_SCRAMBLER = RESEARCH_COMPLETE;
    s.hunters.list = [{ id: "h1", hp: 6, hitChance: 1, target: { kind: "hunter", id: "gone" }, type: "hunter", countdown: null }];
    const hullBefore = s.ship.hull;
    const next = nextCycle(s);
    expect(next.hunters.list[0]!.target).toEqual({ kind: "ship" });
    expect(next.ship.hull).toBe(hullBefore);
  });
});

describe("shieldBreach announcement", () => {
  it("announces shieldBreach in global chat when hunters deplete an active plasma shield, not when already 0 or off in BIOS", () => {
    // Active shield depleted to 0 -> announces shieldBreach (no params).
    const s = ship();
    s.bios.plasma_shield = true;
    s.ship.plasmaShield = 1;
    s.hunters.list[0]!.target = { kind: "ship" };
    s.hunters.list[0]!.hitChance = 1;
    const chatBefore = s.chat.length;
    const next = nextCycle(s);
    const breaches = next.chat.slice(chatBefore).filter((m) => m.channel === "announcements" && m.system?.key === "shieldBreach");
    expect(breaches).toHaveLength(1);
    expect(breaches[0]!.system).toEqual({ key: "shieldBreach" });

    // Shield already at 0 -> no shieldBreach.
    const sZero = ship();
    sZero.bios.plasma_shield = true;
    sZero.ship.plasmaShield = 0;
    sZero.hunters.list[0]!.target = { kind: "ship" };
    sZero.hunters.list[0]!.hitChance = 1;
    const chatZero = sZero.chat.length;
    const nextZero = nextCycle(sZero);
    expect(nextZero.chat.slice(chatZero).some((m) => m.system?.key === "shieldBreach")).toBe(false);

    // Shield off in BIOS -> no shieldBreach.
    const sOff = ship();
    sOff.bios.plasma_shield = false;
    sOff.ship.plasmaShield = 1;
    sOff.hunters.list[0]!.target = { kind: "ship" };
    sOff.hunters.list[0]!.hitChance = 1;
    const chatOff = sOff.chat.length;
    const nextOff = nextCycle(sOff);
    expect(nextOff.chat.slice(chatOff).some((m) => m.system?.key === "shieldBreach")).toBe(false);
  });
});
