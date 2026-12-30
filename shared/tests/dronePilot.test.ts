// The Pilot drone (#415): taking off, shooting, landing, jumps, being shot down, and what players see of it.
import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { hasUpgrade } from "../src/drones.ts";
import { startFire } from "../src/fire.ts";
import { destroyPatrolShip, newHunter } from "../src/hunters.ts";
import { SUPPORT_DRONE_ITEM } from "../src/itemIds.ts";
import { arriveMerchant } from "../src/merchants.ts";
import { normalizeDrone } from "../src/normalizeState.ts";
import { interfaceId, PATROL_SHIPS, type PatrolShip } from "../src/patrol.ts";
import { patrolShotDamage } from "../src/patrolFlight.ts";
import { applyInput } from "../src/replay.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { Action, GameConfig, GameState, HunterType, ItemState } from "../src/types.ts";
import { clone, makeSeats, must, mustApply, nextCycle, player, rebelCallAt, testConfig } from "./support.ts";

const BAY = "SPACESHIP_BAY_A";
const [LONGANE, JUJUBE, TAMARIN] = PATROL_SHIPS.filter((p) => p.bay === BAY) as [PatrolShip, PatrolShip, PatrolShip];
const PILOT = DEFAULT_CONFIG.drones.pilot;
const TERMINAL = "COMMAND_CENTER:PILOT_MODULE";
const JUMPS: Action[] = [{ type: "travel", equipment: TERMINAL }, { type: "leave_orbit", equipment: TERMINAL }];

/** Hunters that never hit and no waves; the drone's shots always hit (`accuracy` 1) or always miss (0). */
function config(accuracy?: 0 | 1, turboChance = 1): GameConfig {
  const base = testConfig();
  const types = Object.fromEntries(Object.entries(base.hunters.types).map(([k, v]) => [k, { ...v, hitChance: 0 }])) as GameConfig["hunters"]["types"];
  return {
    ...base,
    hunters: { ...base.hunters, waveChance: 0, missBonus: 0, types },
    drones: { ...base.drones, turboChance, ...(accuracy === 1 && { maxChance: 1 }) },
    patrol: { ...base.patrol, shot: { ...base.patrol.shot, ...(accuracy !== undefined && { chance: accuracy === 1 ? 10 : 0 }) } },
  };
}

/** p1 in Bay Alpha, p0 on the bridge as commander, p2 in the laboratory; nothing broken, no hunters, no items. */
function ship(c: GameConfig = config(0)): GameState {
  const s = createGame(makeSeats(3), { ...c, mushCount: 1, startItems: [], startSkills: [] }, 3);
  player(s, "p0").room = "COMMAND_CENTER";
  player(s, "p1").room = BAY;
  player(s, "p2").room = "LABORATORY";
  s.titles.commander = "p0";
  s.ship.combustion = 5;
  s.hunters.list = [];
  for (const list of Object.values(s.equipment)) for (const e of list) delete e.broken;
  return s;
}

function addDrone(s: GameState, upgrades: string[] = ["pilot"], at: ItemState["at"] = { kind: "room", id: BAY }): string {
  const id = `drone-${s.nextItemId++}`;
  s.items.push({ id, type: SUPPORT_DRONE_ITEM, at, drone: { name: "Robbie", serial: 42, upgrades, failures: { repair: 0, extinguish: 0, shoot: 0 } } });
  return id;
}

function addHunters(s: GameState, count: number, type: HunterType = "hunter"): void {
  for (let i = 0; i < count; i++) s.hunters.list.push(newHunter(s, type));
}

const find = (s: GameState, id: string) => s.items.find((i) => i.id === id);
const roomOf = (s: GameState, id: string) => find(s, id)?.at.id;
const lines = (s: GameState, key: string) => s.log.filter((e) => e.key === key);
const announced = (s: GameState, key: string) => s.chat.filter((m) => m.system?.key === key);

/** A drone that took off in Longane with `hunters` around. */
function flying(c?: GameConfig, hunters = 1, upgrades?: string[]): { s: GameState; id: string } {
  const start = ship(c);
  const id = addDrone(start, upgrades);
  addHunters(start, hunters);
  const s = nextCycle(start);
  expect(roomOf(s, id)).toBe(LONGANE.id);
  return { s, id };
}

describe("Pilot drone: the numbers and the upgrade", () => {
  it("has the owner's numbers", () => {
    expect(PILOT).toEqual({ accuracyFactor: 1.2, takeoffCharges: 6, landingArmor: 4, crowd: { hunters: 8, cycles: 2 }, swarm: 30 });
    expect(DEFAULT_CONFIG.patrol.shot.chance * PILOT.accuracyFactor).toBeCloseTo(0.48);
  });

  it("is fitted by Upgrade like the others, and survives a save", () => {
    const s = ship();
    const id = addDrone(s, []);
    player(s, "p1").skills = ["robotics"];
    player(s, "p1").ap = 10;
    for (const n of [1, 2]) s.items.push({ id: `scrap-${n}`, type: "metal_scraps", at: { kind: "room", id: BAY } });
    expect(ACTIONS.upgrade_drone.check(s, player(s, "p1"), { type: "upgrade_drone", item: id, upgrade: "pilot" })).toBeNull();
    const after = mustApply(s, "p1", { type: "upgrade_drone", item: id, upgrade: "pilot" });
    expect(hasUpgrade(find(after, id)!, "pilot")).toBe(true);
    expect(player(after, "p1").ap).toBe(10 - s.config.drones.upgrade.cost.ap);
    const { s: out, id: flier } = flying();
    const { drone } = find(out, flier)!;
    expect(normalizeDrone(clone(drone!))).toEqual(drone);
  });
});

describe("Pilot drone: taking off", () => {
  it("takes the whole turn, cleanly, whatever NERON's crew lock says", () => {
    const start = ship();
    start.config = { ...start.config, patrol: { ...start.config.patrol, cleanChance: 0 } };
    expect(start.bios.crew_lock).toBe("piloting");
    const id = addDrone(start);
    addHunters(start, 1);
    const s = nextCycle(start);
    expect(roomOf(s, id)).toBe(LONGANE.id);
    expect(s.patrolShips[LONGANE.id]).toMatchObject({ out: true, armor: 10, charges: 10 });
    expect(s.ship.hull).toBe(start.ship.hull);
    expect(find(s, id)!.drone!.flight).toEqual({ ship: LONGANE.id, since: s.cycle });
  });

  it("needs hunters, the Pilot upgrade, a working drone and a bay with a patrol ship", () => {
    const stays = (setup: (s: GameState) => string) => {
      const s = ship();
      const id = setup(s);
      const after = nextCycle(s);
      expect(PATROL_SHIPS.some((p) => after.patrolShips[p.id]!.out)).toBe(false);
      return { after, id };
    };
    stays((s) => addDrone(s));
    stays((s) => (addHunters(s, 1), addDrone(s, ["turbo", "sensor"])));
    stays((s) => (addHunters(s, 1), addDrone(s, ["pilot"], { kind: "room", id: "LABORATORY" })));
    const { after, id } = stays((s) => {
      addHunters(s, 1);
      const drone = addDrone(s);
      find(s, drone)!.broken = true;
      return drone;
    });
    expect(roomOf(after, id)).toBe(BAY);
  });

  it("a drone someone carries in the bay leaves their inventory to take off", () => {
    const s = ship();
    const id = addDrone(s, ["pilot"], { kind: "player", id: "p1" });
    addHunters(s, 1);
    expect(find(nextCycle(s), id)!.at).toEqual({ kind: "room", id: LONGANE.id });
  });

  /** Docked ships gain charges before the drones act, so these are set for no recharge. */
  const noRecharge = (): GameState => {
    const c = config(0);
    return ship({ ...c, patrol: { ...c.patrol, rechargePerCycle: 0 } });
  };

  it("picks the ship with the fewest charges, 6 at least, ties by ship order", () => {
    const s = noRecharge();
    const id = addDrone(s);
    addHunters(s, 1);
    s.patrolShips[LONGANE.id]!.charges = PILOT.takeoffCharges - 1;
    s.patrolShips[JUJUBE.id]!.charges = 9;
    s.patrolShips[TAMARIN.id]!.charges = PILOT.takeoffCharges;
    expect(roomOf(nextCycle(s), id)).toBe(TAMARIN.id);
    s.patrolShips[TAMARIN.id]!.charges = 9;
    expect(roomOf(nextCycle(s), id)).toBe(JUJUBE.id);
    for (const p of [JUJUBE, TAMARIN]) s.patrolShips[p.id]!.charges = 5;
    expect(PATROL_SHIPS.some((p) => nextCycle(s).patrolShips[p.id]!.out)).toBe(false);
  });

  it("needs more than 4 armor, and never takes a ship that is out or destroyed", () => {
    const s = noRecharge();
    const id = addDrone(s);
    addHunters(s, 1);
    s.patrolShips[LONGANE.id]!.armor = PILOT.landingArmor;
    s.patrolShips[JUJUBE.id]!.destroyed = true;
    s.patrolShips[TAMARIN.id]!.armor = PILOT.landingArmor + 1;
    expect(roomOf(nextCycle(s), id)).toBe(TAMARIN.id);
    s.patrolShips[TAMARIN.id]!.out = true;
    expect(nextCycle(s).patrolShips[LONGANE.id]!.out).toBe(false);
  });

  it("never the Pasiphae", () => {
    const s = noRecharge();
    addDrone(s, ["pilot"], { kind: "room", id: "SPACESHIP_BAY_AA" });
    addHunters(s, 1);
    s.patrolShips.PATROL_SHIP_AA_0!.destroyed = true;
    s.patrolShips.PATROL_SHIP_AA_1!.charges = 10;
    expect(nextCycle(s).patrolShips.PATROL_SHIP_AA_1!.out).toBe(false);
  });

  it("never with 30 shooting hunters out; asteroids and pirate ships don't count", () => {
    const s = ship();
    addDrone(s);
    addHunters(s, PILOT.swarm);
    expect(nextCycle(s).patrolShips[LONGANE.id]!.out).toBe(false);
    s.hunters.list.pop();
    addHunters(s, 5, "asteroid");
    addHunters(s, 5, "pirate_ship");
    expect(nextCycle(s).patrolShips[LONGANE.id]!.out).toBe(true);
  });

  it("not while the Daedalus travels: only once it has arrived, and never on its last journey", () => {
    const s = ship();
    const id = addDrone(s);
    addHunters(s, 1);
    s.navigation.arriving = { planet: null };
    // It arrives at the cycle change, before the drones' turn.
    expect(roomOf(nextCycle(s), id)).toBe(LONGANE.id);
    s.launched = { destination: "sol", by: "p0" };
    expect(nextCycle(s).patrolShips[LONGANE.id]!.out).toBe(false);
  });

  it("puts out a fire and repairs first", () => {
    const base = config(0);
    const sure = { ...base, drones: { ...base.drones, maxChance: 1 }, extinguish: { ...base.extinguish, chance: 1 }, repair: { ...base.repair, chance: { ...base.repair.chance, DOOR: 1, CAMERA: 1 } } };
    const s = ship({ ...sure, fire: { ...sure.fire, spreadChance: 0, breakChance: 0, hullChance: 0 } });
    const id = addDrone(s, ["pilot", "firefighter"]);
    addHunters(s, 1);
    s.fires.push(BAY);
    s.items.push({ id: "mw", type: "microwave", at: { kind: "room", id: BAY }, broken: true });
    const doused = nextCycle(s);
    expect([doused.fires.includes(BAY), find(doused, "mw")!.broken, roomOf(doused, id)]).toEqual([false, true, BAY]);
    // One repair try (it may miss), and still no takeoff while the item is broken.
    expect(roomOf(nextCycle(doused), id)).toBe(BAY);
    delete find(doused, "mw")!.broken;
    expect(roomOf(nextCycle(doused), id)).toBe(LONGANE.id);
  });
});

describe("Pilot drone: shooting", () => {
  it("one shot a turn at the oldest hunter, one charge, hit or miss", () => {
    for (const accuracy of [0, 1] as const) {
      const { s, id } = flying(config(accuracy), 3);
      for (const h of s.hunters.list) h.hp = 100;
      const after = nextCycle(s);
      expect(after.patrolShips[LONGANE.id]!.charges).toBe(9);
      expect(after.hunters.list.map((h) => h.hp < 100)).toEqual([accuracy === 1, false, false]);
      expect(find(after, id)!.drone!.failures.shoot).toBe(1 - accuracy);
      expect(roomOf(after, id)).toBe(LONGANE.id);
    }
  });

  it("each miss in a row raises its chance x1.25, up to 99%, and a hit resets the count", () => {
    const { s, id } = flying(config());
    s.hunters.list[0]!.hp = 1_000_000;
    s.patrolShips[LONGANE.id]!.charges = 1_000_000;
    // At a high count the chance is the cap, so nearly every shot hits; from 0 it's 48%.
    const rate = (failures: number) => {
      let hits = 0;
      for (let i = 0; i < 400; i++) {
        const t = clone(s);
        t.rng = i * 7919 + 1;
        find(t, id)!.drone!.failures.shoot = failures;
        const after = nextCycle(t);
        const now = find(after, id)!.drone!.failures.shoot;
        expect([0, failures + 1]).toContain(now);
        if (now === 0) hits++;
      }
      return hits / 400;
    };
    expect(rate(0)).toBeGreaterThan(0.4);
    expect(rate(0)).toBeLessThan(0.56);
    expect(rate(2)).toBeGreaterThan(0.67);
    expect(rate(2)).toBeLessThan(0.83);
    expect(rate(20)).toBeGreaterThan(0.96);
  }, 30_000);

  it("does a human's patrol damage: 3 to 6, with the Blaster gun and Cygni bonuses", () => {
    const { s } = flying(config(1));
    s.hunters.list[0]!.hp = 100;
    const [min, max] = s.config.patrol.shot.damage;
    const plain = 100 - nextCycle(s).hunters.list[0]!.hp;
    expect(plain).toBeGreaterThanOrEqual(min);
    expect(plain).toBeLessThanOrEqual(max);
    s.projects.PATROLSHIP_BLASTER_GUN = 100;
    const blaster = 100 - nextCycle(s).hunters.list[0]!.hp;
    expect(blaster).toBe(plain + s.config.project.patrolShipBlasterGun.extraDamage);
    // Cygni's bonus, from the function a player's shot uses too.
    const [plainShot, cygni] = [clone(s), clone(s)];
    cygni.config = { ...cygni.config, comms: { ...cygni.config.comms, rebel: { ...cygni.config.comms.rebel, cygniPatrolDamage: 50 } } };
    rebelCallAt(cygni, "CYGNI", 100);
    expect(patrolShotDamage(cygni)).toBe(patrolShotDamage(plainShot) + 50);
  });

  it("a kill's line stays in the ship's own room: the crew only sees the count drop", () => {
    const { s } = flying(config(1), 2);
    s.hunters.list[0]!.hp = 1;
    const after = nextCycle(s);
    expect(after.hunters.list).toHaveLength(1);
    expect(lines(after, "dronePatrolKill")).toMatchObject([{ room: LONGANE.id, params: { drone: "Robbie", serial: 42, hunter: "hunter" } }]);
    for (const p of after.players) {
      const view = viewFor(after, p.id);
      expect(view.log.some((e) => e.key === "dronePatrolKill")).toBe(false);
      expect(view.hunters).toMatchObject({ count: 1, list: null });
      expect(view.patrolShip).toBeNull();
    }
  });

  it("never at merchants: with one around and no hunters it lands", () => {
    const { s, id } = flying();
    s.hunters.list = [];
    arriveMerchant(s, "transport");
    const before = clone(s.signals.list.filter((m) => m.merchant));
    expect(before).toHaveLength(1);
    const after = nextCycle(s);
    expect(roomOf(after, id)).toBe(BAY);
    expect(after.patrolShips[LONGANE.id]!.charges).toBe(s.patrolShips[LONGANE.id]!.charges);
    for (const m of before) expect(after.signals.list.find((n) => n.id === m.id)?.merchant?.hp).toBe(m.merchant!.hp);
  });

  it("Turbo can give a second: takeoff then a shot, then two shots", () => {
    const { s } = flying(config(0), 1, ["pilot", "turbo"]);
    expect(s.patrolShips[LONGANE.id]!.charges).toBe(9);
    expect(nextCycle(s).patrolShips[LONGANE.id]!.charges).toBe(7);
    const { s: unlucky } = flying(config(0, 0), 1, ["pilot", "turbo"]);
    expect(nextCycle(unlucky).patrolShips[LONGANE.id]!.charges).toBe(9);
  });
});

describe("Pilot drone: landing", () => {
  const landed = (s: GameState, id: string) => {
    expect(find(s, id)!.at).toEqual({ kind: "room", id: BAY });
    expect(find(s, id)!.drone!.flight).toBeUndefined();
    expect(s.patrolShips[LONGANE.id]).toMatchObject({ out: false, destroyed: false });
  };

  it("lands cleanly with no hunters left, or no charges left", () => {
    for (const setup of [(s: GameState) => void (s.hunters.list = []), (s: GameState) => void (s.patrolShips[LONGANE.id]!.charges = 0)]) {
      const { s, id } = flying();
      s.config = { ...s.config, patrol: { ...s.config.patrol, cleanChance: 0 } };
      setup(s);
      for (const h of s.hunters.list) h.target = { kind: "patrol", id: LONGANE.id };
      const after = nextCycle(s);
      landed(after, id);
      expect([after.ship.hull, after.patrolShips[LONGANE.id]!.armor]).toEqual([s.ship.hull, 10]);
      for (const h of after.hunters.list) expect(h.target).toEqual({ kind: "ship" });
    }
  });

  it("with 8 shooting hunters, stays out for the first cycle change after its takeoff and lands at the second", () => {
    const { s, id } = flying(config(0), PILOT.crowd.hunters);
    const first = nextCycle(s);
    expect([roomOf(first, id), first.patrolShips[LONGANE.id]!.charges]).toEqual([LONGANE.id, 9]);
    landed(nextCycle(first), id);
    // One fewer, however many asteroids and pirate ships there are, and it keeps shooting.
    first.hunters.list.pop();
    addHunters(first, 3, "asteroid");
    addHunters(first, 3, "pirate_ship");
    expect(nextCycle(first).patrolShips[LONGANE.id]).toMatchObject({ out: true, charges: 8 });
  });

  it("with 30 shooting hunters, or a ship at 4 armor or less, lands at its next turn", () => {
    const { s, id } = flying();
    const swarm = clone(s);
    addHunters(swarm, PILOT.swarm - 1);
    landed(nextCycle(swarm), id);
    const hurt = clone(s);
    hurt.patrolShips[LONGANE.id]!.armor = PILOT.landingArmor;
    landed(nextCycle(hurt), id);
    hurt.patrolShips[LONGANE.id]!.armor = PILOT.landingArmor + 1;
    expect(roomOf(nextCycle(hurt), id)).toBe(LONGANE.id);
  });
});

describe("Pilot drone: the Daedalus moves", () => {
  it("docks every drone-flown ship first, free and clean, with or without Magnetic net", () => {
    for (const net of [0, 100]) {
      for (const jump of JUMPS) {
        const { s, id } = flying();
        s.projects.MAGNETIC_NET = net;
        if (jump.type === "leave_orbit") s.navigation.orbit = "planet-x";
        const after = mustApply(s, "p0", jump);
        expect(after.patrolShips[LONGANE.id]).toEqual({ ...s.patrolShips[LONGANE.id], out: false });
        expect(roomOf(after, id)).toBe(BAY);
        expect(lines(after, "droneLanded")).toHaveLength(1);
        expect(announced(after, "patrolLost")).toEqual([]);
      }
    }
  });

  it("a player's ship beside it, even with a Pilot drone aboard, is still lost without the net and pulled in with it", () => {
    for (const net of [0, 100]) {
      const { s, id } = flying();
      player(s, "p1").skills = ["pilot"];
      player(s, "p1").ap = 10;
      const carried = addDrone(s, ["pilot"], { kind: "player", id: "p1" });
      const out = mustApply(s, "p1", { type: "takeoff", equipment: interfaceId(JUJUBE) });
      out.projects.MAGNETIC_NET = net;
      const after = mustApply(out, "p0", JUMPS[0]!);
      expect(roomOf(after, id)).toBe(BAY);
      expect(after.patrolShips[JUJUBE.id]!.destroyed).toBe(net === 0);
      expect(player(after, "p1").alive).toBe(net === 100);
      if (net === 0) expect(find(after, carried)).toBeUndefined();
    }
  });
});

describe("Pilot drone: in flight", () => {
  it("its ship can be aimed at and destroyed, and the drone is gone for good, not debris", () => {
    const { s, id } = flying();
    s.config = { ...s.config, hunters: { ...s.config.hunters, patrolTargetChance: 1 } };
    s.hunters.list[0]!.target = null;
    const aimed = nextCycle(s);
    expect(aimed.hunters.list[0]!.target).toEqual({ kind: "patrol", id: LONGANE.id });
    aimed.hunters.list[0]!.hitChance = 1;
    aimed.patrolShips[LONGANE.id]!.armor = 1;
    const after = nextCycle(aimed);
    expect(after.patrolShips[LONGANE.id]).toMatchObject({ destroyed: true, out: true });
    expect(announced(after, "patrolDestroyed")).toHaveLength(1);
    expect(find(after, id)).toBeUndefined();
    expect(after.space.some((i) => i.type === SUPPORT_DRONE_ITEM)).toBe(false);
  });

  it("a drone in a player's ship does nothing, carried or dropped, and floats off as debris if the ship is destroyed", () => {
    const s = ship();
    player(s, "p1").skills = ["pilot"];
    player(s, "p1").ap = 10;
    const id = addDrone(s, ["pilot", "turbo"], { kind: "player", id: "p1" });
    addHunters(s, 1);
    const out = mustApply(s, "p1", { type: "takeoff", equipment: interfaceId(LONGANE) });
    for (const at of [{ kind: "player", id: "p1" }, { kind: "room", id: LONGANE.id }] as const) {
      const t = clone(out);
      find(t, id)!.at = at;
      const after = nextCycle(t);
      expect(find(after, id)!.at).toEqual(at);
      expect(after.patrolShips[LONGANE.id]).toMatchObject({ out: true, charges: 10 });
      destroyPatrolShip(t, LONGANE, "patrolDestroyed");
      expect(t.space.some((i) => i.id === id)).toBe(true);
    }
  });

  it("an empty ship with a dropped drone, left by its pilot, isn't flown by it", () => {
    const s = ship();
    s.patrolShips[LONGANE.id]!.out = true;
    const id = addDrone(s, ["pilot"], { kind: "room", id: LONGANE.id });
    addHunters(s, 1);
    expect(nextCycle(s).patrolShips[LONGANE.id]).toMatchObject({ out: true, charges: 10 });
    expect(mustApply(s, "p0", JUMPS[0]!).patrolShips[LONGANE.id]!.destroyed).toBe(true);
    expect(roomOf(s, id)).toBe(LONGANE.id);
  });
});

describe("Sensor + Pilot drone: heading for a patrol ship (#924)", () => {
  const FROM = "CORRIDOR_A";
  const BOTH = ["sensor", "pilot"];

  /** A drone in Alpha's corridor, one hunter out, no Turbo. */
  function corridor(upgrades = BOTH, seed = 3): { s: GameState; id: string } {
    const s = ship(config(0, 0));
    s.rng = createGame(makeSeats(3), testConfig(), seed).rng;
    const id = addDrone(s, upgrades, { kind: "room", id: FROM });
    addHunters(s, 1);
    return { s, id };
  }

  /** The rooms the drone steps to over many seeds: one for a chosen step, several for a random one. */
  function steps(setup: (s: GameState) => void = () => {}, upgrades = BOTH): Set<string> {
    const rooms = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const { s, id } = corridor(upgrades, seed);
      setup(s);
      rooms.add(roomOf(nextCycle(s), id)!);
    }
    return rooms;
  }

  const eachPatrolShip = (s: GameState, change: Partial<GameState["patrolShips"][string]>) => {
    for (const p of PATROL_SHIPS) if (p.kind === "patrol") Object.assign(s.patrolShips[p.id]!, change);
  };

  it("walks to the nearest bay, then takes off", () => {
    expect(steps()).toEqual(new Set(["CORRIDOR_B"]));
    const { s, id } = corridor();
    const near = nextCycle(s);
    const inBay = nextCycle(near);
    const bay = roomOf(inBay, id)!;
    expect(PATROL_SHIPS.map((p) => p.bay)).toContain(bay);
    const out = nextCycle(inBay);
    expect(PATROL_SHIPS.find((p) => p.id === roomOf(out, id))?.bay).toBe(bay);
  });

  it("moves at random without Pilot, without hunters, or with no ship it would take off in", () => {
    const random = (...args: Parameters<typeof steps>) => expect(steps(...args).size).toBeGreaterThan(1);
    random(undefined, ["sensor"]);
    random((s) => (s.hunters.list = []));
    random((s) => addHunters(s, PILOT.swarm));
    // Docked ships recharge before the drone acts, so start well short.
    random((s) => eachPatrolShip(s, { charges: 0 }));
    random((s) => eachPatrolShip(s, { armor: PILOT.landingArmor }));
    random((s) => eachPatrolShip(s, { out: true }));
    random((s) => eachPatrolShip(s, { destroyed: true }));
  });

  it("moves at random without Sensor", () => {
    expect(steps(undefined, ["pilot"]).size).toBeGreaterThan(1);
  });

  it("skips a bay with no ship fit to fly for a farther one", () => {
    const { s, id } = corridor();
    find(s, id)!.at = { kind: "room", id: BAY };
    for (const p of [LONGANE, JUJUBE, TAMARIN]) s.patrolShips[p.id]!.charges = 0;
    for (const p of PATROL_SHIPS) if (p.bay === "SPACESHIP_BAY_AA") s.patrolShips[p.id]!.out = true;
    let after = s;
    for (let i = 0; i < 4 && find(after, id)!.drone!.flight === undefined; i++) after = nextCycle(after);
    expect(PATROL_SHIPS.find((p) => p.id === roomOf(after, id))?.bay).toBe("SPACESHIP_BAY_B");
  });

  it("puts fires (with Firefighter), then repairs, first", () => {
    const breakLab = (s: GameState) => (s.equipment.LABORATORY![0]!.broken = true);
    expect(steps(breakLab)).toEqual(new Set(["LABORATORY"]));
    const burnBridge = (s: GameState) => {
      breakLab(s);
      s.config = { ...s.config, fire: { ...s.config.fire, spreadChance: 0, breakChance: 0, hullChance: 0 } };
      startFire(s, "COMMAND_CENTER");
    };
    expect(steps(burnBridge, [...BOTH, "firefighter"])).toEqual(new Set(["COMMAND_CENTER"]));
    expect(steps(burnBridge)).toEqual(new Set(["LABORATORY"]));
  });

  it("breaks ties by door order", () => {
    const { s, id } = corridor();
    find(s, id)!.at = { kind: "room", id: "CORRIDOR_B" };
    const bays = s.config.rooms.CORRIDOR_B!.filter((r) => PATROL_SHIPS.some((p) => p.kind === "patrol" && p.bay === r));
    expect(bays.length).toBeGreaterThan(1);
    expect(roomOf(nextCycle(s), id)).toBe(bays[0]);
    s.config = { ...s.config, rooms: { ...s.config.rooms, CORRIDOR_B: [...s.config.rooms.CORRIDOR_B!].reverse() } };
    expect(roomOf(nextCycle(s), id)).toBe(bays.at(-1));
  });

  it("shows only its usual public movement lines, and only in the rooms it passes", () => {
    const { s } = corridor();
    player(s, "p1").room = FROM;
    const after = nextCycle(s);
    const droneLines = (id: string) => viewFor(after, id).log.filter((e) => e.key.startsWith("drone"));
    expect(droneLines("p1").map((e) => [e.key, e.params])).toEqual([["droneLeft", { drone: "Robbie", serial: 42, room: "CORRIDOR_B" }]]);
    expect(droneLines("p0")).toEqual([]);
    expect(droneLines("p2")).toEqual([]);
  });
});

describe("Pilot drone: what players see", () => {
  it("takeoff and landing are public lines in the bay, naming the ship only to a Tracker, and the ship shows as out", () => {
    const { s } = flying();
    const line = (t: GameState, id: string, key: string) => viewFor(t, id).log.find((e) => e.key === key)?.params;
    expect(line(s, "p1", "droneTakeoffShip")).toEqual({ drone: "Robbie", serial: 42 });
    expect(line(s, "p1", "droneTakeoff")).toBeUndefined();
    expect(line(s, "p2", "droneTakeoffShip")).toBeUndefined();
    const bay = viewFor(s, "p1").roomEquipment.find((e) => e.id === interfaceId(LONGANE));
    expect(bay).toMatchObject({ out: true });
    expect(bay).not.toHaveProperty("armor");
    expect(bay).not.toHaveProperty("charges");
    s.hunters.list = [];
    const back = nextCycle(s);
    expect(line(back, "p1", "droneLandedShip")).toEqual({ drone: "Robbie", serial: 42 });
    expect(line(back, "p2", "droneLandedShip")).toBeUndefined();
    player(back, "p1").skills = ["hunt"];
    expect(line(back, "p1", "droneLanded")).toEqual({ drone: "Robbie", serial: 42, room: LONGANE.id });
  });

  it("nobody's view holds the drone in flight, its flight or its failures", () => {
    const { s, id } = flying();
    const after = nextCycle(s);
    for (const p of after.players) {
      const json = JSON.stringify(viewFor(after, p.id));
      expect(json).not.toContain(`"${id}"`);
      expect(json).not.toContain('"flight"');
    }
    // Its fields stay server-side even to someone in the room with it.
    const t = clone(after);
    player(t, "p1").room = LONGANE.id;
    expect(viewFor(t, "p1").roomItems.find((i) => i.id === id)!.drone).toEqual({ name: "Robbie", serial: 42, upgrades: ["pilot"] });
  });
});

describe("Pilot drone: replay", () => {
  it("the same state and inputs give the same flights, through JSON", () => {
    const start = ship({ ...DEFAULT_CONFIG, hunters: { ...DEFAULT_CONFIG.hunters, patrolTargetChance: 1 } });
    for (let i = 0; i < 3; i++) addDrone(start, ["pilot", "turbo"]);
    addHunters(start, 6);
    const run = (s: GameState) => {
      const seen = new Set<string>();
      for (let i = 0; i < 12 && s.phase === "playing"; i++) {
        s = must(applyInput(s, { type: "cycle" } as Parameters<typeof applyInput>[1]));
        for (const e of s.log) seen.add(e.key);
      }
      expect(seen.has("droneTakeoff")).toBe(true);
      return s;
    };
    expect(run(JSON.parse(JSON.stringify(start)) as GameState)).toEqual(run(clone(start)));
  });
});
