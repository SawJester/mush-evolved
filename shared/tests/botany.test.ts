import { describe, expect, it } from "vitest";
import { botanyCycle, sickenPlants } from "../src/botany.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { PROJECT_COMPLETE, projectStatus } from "../src/projects.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { nextFloat } from "../src/rng.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameConfig, GameState, ItemState, PlantState } from "../src/types.ts";
import { costOf, makeSeats, must, mustApply, nextCycle, nextDay, offered, option, player, noIncidents, testConfig } from "./support.ts";

const GARDEN = "HYDROPONIC_CENTER";
const BANANA = "fruit_banana";
const cfg = DEFAULT_CONFIG.botany;
const adult = (over: Partial<PlantState> = {}): PlantState => ({ species: BANANA, age: null, thirst: 0, sick: false, ...over });

/** Three humans in the garden (p2 Mush when `mush`) and the default start items. */
function ship(config: Partial<GameConfig["botany"]> = {}, mush = false): GameState {
  const s = createGame(makeSeats(3), testConfig({ mushCount: mush ? 1 : 0, startItems: DEFAULT_CONFIG.startItems, botany: config }), 3, mush ? { p2: "mush" } : {});
  for (const p of s.players) p.room = GARDEN;
  return s;
}

const pots = (s: GameState) => s.items.filter((i) => i.type === "tree_pot");
const planted = (s: GameState) => pots(s).filter((i) => i.plant && i.at.kind === "room" && i.at.id === GARDEN);
const emptyPot = (s: GameState) => pots(s).find((i) => !i.plant && i.at.kind === "room" && i.at.id === GARDEN)!;
const bananas = (s: GameState) => s.items.filter((i) => i.type === BANANA);
const item = (s: GameState, id: string) => s.items.find((i) => i.id === id)!;

/** Moves the clock to the last cycle of the day, so the next cycle starts a new day. */
function lastCycleOfDay(s: GameState): GameState {
  s.cycle = s.config.cyclesPerDay;
  return s;
}

/** Gives p0 a banana and returns its id. */
function giveBanana(s: GameState, to = "p0"): string {
  const id = `item-${s.nextItemId++}`;
  s.items.push({ id, type: BANANA, at: { kind: "player", id: to } });
  return id;
}

describe("botany: the decided numbers and the start", () => {
  it("starts with an empty pot and two adult banana plants in the garden and four empty pots in storages (owner, 2026-12-15)", () => {
    const s = createGame(makeSeats(3), noIncidents(DEFAULT_CONFIG), 1);
    const where = (room: string) => pots(s).filter((p) => p.at.kind === "room" && p.at.id === room);
    const inStorages = pots(s).filter((p) => p.at.kind === "room" && DEFAULT_CONFIG.snoop.rooms.includes(p.at.id));
    expect(where(GARDEN).map((p) => p.plant ?? null)).toEqual([null, adult(), adult()]);
    expect(inStorages.map((p) => p.plant ?? null)).toEqual([null, null, null, null]);
    expect(pots(s)).toHaveLength(7);
  });

  it("starts with the Hydroponics center (PLANT_CONTROLLER) broken silently", () => {
    const s = createGame(makeSeats(3), DEFAULT_CONFIG, 1);
    const controller = (s.equipment[GARDEN] ?? []).find((e) => e.type === "PLANT_CONTROLLER")!;
    expect(controller.broken).toBe(true);
    expect(s.chat.some((m) => m.system?.key === "equipmentBroken")).toBe(false);
  });

  it("uses the decided AP costs (water 1, treat 1, sow 2)", () => {
    expect([cfg.water.cost.ap, cfg.treat.cost.ap, cfg.sow.cost.ap]).toEqual([1, 1, 2]);
  });

  it("a banana gives +1 AP, satiety, morale and HP when eaten", () => {
    const s = ship();
    const p = player(s, "p0");
    Object.assign(p, { ap: 3, satiety: 0, morale: 5, hp: 10 });
    const after = player(mustApply(s, "p0", { type: "consume", item: giveBanana(s) }), "p0");
    expect([after.ap, after.satiety, after.morale, after.hp]).toEqual([4, 1, 6, 11]);
  });
});

describe("botany: the day change", () => {
  it("each producing plant gives +1 oxygen and a banana beside it, then gets thirsty", () => {
    const s = lastCycleOfDay(ship());
    const oxygen = s.ship.oxygen;
    const next = nextCycle(s);
    expect(next.ship.oxygen).toBe(oxygen - s.config.ship.oxygen.perCycle + 2 * cfg.oxygenPerPlant);
    expect(bananas(next).map((b) => b.at)).toEqual([
      { kind: "room", id: GARDEN },
      { kind: "room", id: GARDEN },
    ]);
    expect(planted(next).map((p) => p.plant!.thirst)).toEqual([1, 1]);
    expect(next.log.filter((e) => e.key === "plantProduced")).toHaveLength(2);
    expect(next.log.find((e) => e.key === "plantProduced")).toMatchObject({ room: GARDEN, visibleTo: "all", params: { item: BANANA } });
  });

  it("never pushes oxygen past the ship's max", () => {
    const s = lastCycleOfDay(ship());
    s.ship.oxygen = s.config.ship.oxygen.max;
    expect(nextCycle(s).ship.oxygen).toBe(s.config.ship.oxygen.max);
  });

  it("thirsty, dried and sick plants make neither oxygen nor bananas", () => {
    for (const plant of [adult({ thirst: 1 }), adult({ thirst: 2 }), adult({ sick: true })]) {
      const s = lastCycleOfDay(ship());
      for (const p of planted(s)) p.plant = { ...plant };
      const next = nextCycle(s);
      expect(next.ship.oxygen).toBe(s.ship.oxygen - s.config.ship.oxygen.perCycle);
      expect(bananas(next)).toEqual([]);
    }
  });

  it("an unwatered plant goes thirsty, then dried, and stays dried (no death yet)", () => {
    let s = ship();
    s.ship.oxygen = 40;
    const id = planted(s)[0]!.id;
    const thirst: number[] = [];
    for (let day = 0; day < 4; day++) {
      s = nextDay(s);
      thirst.push(item(s, id).plant!.thirst);
    }
    expect(thirst).toEqual([1, 2, 2, 2]);
    expect(item(s, id).type).toBe("tree_pot");
  });

  it("a plant sown at cycle 1 that needs 8 cycles is adult and produces from cycle 1 of the next day", () => {
    let s = ship({ growCycles: { [BANANA]: 8 } });
    s.items = s.items.filter((i) => !i.plant);
    s = mustApply(s, "p0", { type: "sow", item: giveBanana(s) });
    const pot = planted(s)[0]!.id;
    expect(item(s, pot).plant).toEqual({ species: BANANA, age: 0, thirst: 0, sick: false });
    for (let c = 0; c < s.config.cyclesPerDay - 1; c++) s = nextCycle(s);
    expect(item(s, pot).plant!.age).toBe(7);
    s = nextCycle(s);
    expect(s.cycle).toBe(s.config.cyclesPerDay + 1);
    expect(item(s, pot).plant!.age).toBeNull();
    expect(bananas(s)).toHaveLength(1);
    expect(s.log.some((e) => e.key === "plantMatured" && e.room === GARDEN)).toBe(true);
  });

  it("young plants don't produce", () => {
    const s = lastCycleOfDay(ship());
    for (const p of planted(s)) p.plant = adult({ age: 0 });
    expect(bananas(nextCycle(s))).toEqual([]);
  });

  it("plants grow and produce outside the garden without adding oxygen, and a carried plant's banana goes to its carrier", () => {
    const s = lastCycleOfDay(ship());
    const [a, b] = planted(s);
    a!.at = { kind: "room", id: "REFECTORY" };
    b!.at = { kind: "player", id: "p0" };
    player(s, "p0").room = "LABORATORY";
    const beforeO2 = s.ship.oxygen;
    const next = nextCycle(s);
    expect(next.ship.oxygen).toBe(beforeO2 - s.config.ship.oxygen.perCycle);
    expect(bananas(next).map((i) => i.at)).toEqual([
      { kind: "room", id: "REFECTORY" },
      { kind: "player", id: "p0" },
    ]);
    // The no-oxygen line: a fruit only.
    expect(next.log.find((e) => e.key === "plantProducedFruit" && e.room === "LABORATORY")).toMatchObject({ visibleTo: "all", params: { item: BANANA } });
    expect(next.log.some((e) => e.key === "plantProduced")).toBe(false);
  });

  it("a named plant outside the garden logs the named no-oxygen line", () => {
    const s = lastCycleOfDay(ship());
    const [pot] = planted(s);
    pot!.at = { kind: "room", id: "REFECTORY" };
    pot!.customName = "Audrey";
    const next = nextCycle(s);
    expect(next.log.find((e) => e.key === "namedPlantProducedFruit")).toMatchObject({ room: "REFECTORY", params: { plant: "Audrey" } });
    expect(next.log.some((e) => e.key === "namedPlantProduced")).toBe(false);
  });

  it("adds +1 oxygen only for producing plants in the garden (floor or carried there), while outside plants still bear fruit", () => {
    const s = lastCycleOfDay(ship());
    const [inGardenPot, labPot] = planted(s);
    labPot!.at = { kind: "room", id: "LABORATORY" };
    const beforeO2 = s.ship.oxygen;
    const next = nextCycle(s);
    expect(next.ship.oxygen).toBe(beforeO2 - s.config.ship.oxygen.perCycle + cfg.oxygenPerPlant);
    expect(bananas(next).map((i) => i.at)).toEqual([
      { kind: "room", id: GARDEN },
      { kind: "room", id: "LABORATORY" },
    ]);

    // Carried pot in the garden produces oxygen; carried pot in the lab does not.
    const carried = lastCycleOfDay(ship());
    const [a, b] = planted(carried);
    a!.at = { kind: "player", id: "p0" };
    b!.at = { kind: "player", id: "p1" };
    player(carried, "p0").room = GARDEN;
    player(carried, "p1").room = "LABORATORY";
    const carriedO2 = carried.ship.oxygen;
    const afterCarried = nextCycle(carried);
    expect(afterCarried.ship.oxygen).toBe(carriedO2 - carried.config.ship.oxygen.perCycle + cfg.oxygenPerPlant);
    expect(bananas(afterCarried).map((i) => i.at)).toEqual([
      { kind: "player", id: "p0" },
      { kind: "player", id: "p1" },
    ]);
    expect(inGardenPot).toBeDefined();
  });

  it("a carrier with a full inventory finds the banana on the floor of their room", () => {
    const s = lastCycleOfDay(ship());
    const pot = planted(s)[0]!;
    pot.at = { kind: "player", id: "p0" };
    player(s, "p0").room = "LABORATORY";
    for (let n = 0; n < s.config.inventorySlots; n++) giveBanana(s);
    const before = bananas(s).length;
    const fresh = bananas(nextCycle(s)).slice(before);
    expect(fresh.map((i) => i.at)).toContainEqual({ kind: "room", id: "LABORATORY" });
  });

  it("plants never fall sick on their own; the plant disease incident sickens young ones too; sick plants still get thirsty", () => {
    const never = nextCycle(ship());
    expect(planted(never).some((p) => p.plant!.sick)).toBe(false);
    const s = lastCycleOfDay(ship());
    planted(s)[0]!.plant = adult({ age: 0 });
    sickenPlants(s);
    const later = nextCycle(s);
    expect(planted(later).map((p) => p.plant!.sick)).toEqual([true, true]);
    expect(planted(later).map((p) => p.plant!.thirst)).toEqual([1, 1]);
  });
});

describe("botany: dying of disease", () => {
  it("is eMush's 4 cycles", () => {
    expect(cfg.diseaseDeathCycles).toBe(4);
  });

  it("counts down for the Botanist role only, then the plant dies at the next cycle change, leaving an empty pot and a public line", () => {
    let s = ship();
    player(s, "p0").skills.push("botanic");
    const [pot, other] = planted(s);
    other!.plant!.sick = true;
    other!.plant!.sickCycles = 1;
    sickenPlants(s);
    const left = (g: GameState, id: string) => viewFor(g, "p0").roomItems.find((i) => i.id === id)!.plant!.cyclesLeft;
    for (let n = cfg.diseaseDeathCycles; n >= 1; n--) {
      expect(left(s, pot!.id), `${n} left`).toBe(n);
      expect(viewFor(s, "p1").roomItems.find((i) => i.id === pot!.id)!.plant!.cyclesLeft).toBeUndefined();
      if (n > 1) s = nextCycle(s);
    }
    const logBefore = s.log.length;
    const dead = nextCycle(s);
    expect(item(dead, pot!.id).plant).toBeUndefined();
    expect(item(dead, pot!.id).type).toBe("tree_pot");
    expect(item(dead, other!.id).plant).toBeUndefined();
    const lines = dead.log.slice(logBefore).filter((e) => e.key === "plantDied");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ room: GARDEN, visibleTo: "all", params: { item: BANANA } });
  });

  it("is stopped by treating, even on the last cycle", () => {
    let s = ship();
    player(s, "p0").skills.push("botanic");
    const [pot] = planted(s);
    sickenPlants(s);
    for (let n = 1; n < cfg.diseaseDeathCycles; n++) s = nextCycle(s);
    expect(viewFor(s, "p0").roomItems.find((i) => i.id === pot!.id)!.plant!.cyclesLeft).toBe(1);
    s = mustApply(s, "p0", { type: "treat", item: pot!.id });
    s = nextCycle(s);
    expect(item(s, pot!.id).plant).toMatchObject({ species: BANANA, sick: false });
  });

  it("kills a carried plant too, logged in its carrier's room", () => {
    let s = ship();
    const [pot] = planted(s);
    pot!.at = { kind: "player", id: "p1" };
    player(s, "p1").room = "LABORATORY";
    sickenPlants(s);
    const logBefore = s.log.length;
    for (let n = 0; n < cfg.diseaseDeathCycles; n++) s = nextCycle(s);
    expect(item(s, pot!.id).plant).toBeUndefined();
    expect(s.log.slice(logBefore).find((e) => e.key === "plantDied")).toMatchObject({ room: "LABORATORY", params: { item: BANANA } });
  });
});

describe("botany: water", () => {
  it("is offered only on a thirsty or dried plant, costs 1 AP, makes it healthy, and is public", () => {
    const s = ship();
    const [a, b] = planted(s);
    expect(offered(s, "p0").some((x) => x.type === "water")).toBe(false);
    a!.plant!.thirst = 1;
    b!.plant!.thirst = 2;
    expect(offered(s, "p0").filter((x) => x.type === "water")).toEqual([
      { type: "water", item: a!.id },
      { type: "water", item: b!.id },
    ]);
    const ap = player(s, "p0").ap;
    const next = mustApply(s, "p0", { type: "water", item: b!.id });
    expect(item(next, b!.id).plant!.thirst).toBe(0);
    expect(player(next, "p0").ap).toBe(ap - cfg.water.cost.ap);
    expect(next.log.find((e) => e.key === "wateredPlant")).toMatchObject({ room: GARDEN, visibleTo: "all", params: { name: player(s, "p0").character, item: BANANA } });
  });

  it("refuses a healthy plant and a plant out of reach, leaving the state unchanged", () => {
    const s = ship();
    const pot = planted(s)[0]!;
    expect(applyAction(s, "p0", { type: "water", item: pot.id }).ok).toBe(false);
    pot.plant!.thirst = 1;
    player(s, "p0").room = "LABORATORY";
    expect(applyAction(s, "p0", { type: "water", item: pot.id }).ok).toBe(false);
  });
});

describe("botany: treat and hidden sickness", () => {
  it("a non-Botanist is offered every plant; treating a healthy one costs and reads the same as a sick one", () => {
    const s = ship();
    const [sick, healthy] = planted(s);
    sick!.plant!.sick = true;
    expect(offered(s, "p0").filter((x) => x.type === "treat")).toEqual([
      { type: "treat", item: sick!.id },
      { type: "treat", item: healthy!.id },
    ]);
    expect(costOf(s, "p0", { type: "treat", item: sick!.id })).toEqual(costOf(s, "p0", { type: "treat", item: healthy!.id }));
    const onSick = mustApply(s, "p0", { type: "treat", item: sick!.id });
    const onHealthy = mustApply(s, "p0", { type: "treat", item: healthy!.id });
    expect(item(onSick, sick!.id).plant!.sick).toBe(false);
    expect(item(onHealthy, healthy!.id).plant!.sick).toBe(false);
    expect(player(onSick, "p0").ap).toBe(player(s, "p0").ap - cfg.treat.cost.ap);
    expect(player(onHealthy, "p0").ap).toBe(player(onSick, "p0").ap);
    const line = (r: GameState) => {
      const { key, room, visibleTo, params } = r.log.find((e) => e.key === "treatedPlant")!;
      return { key, room, visibleTo, params };
    };
    expect(line(onHealthy)).toEqual(line(onSick));
    expect(line(onSick)).toMatchObject({ visibleTo: "all", room: GARDEN });
  });

  it("the Botanist role (Botanist or Skilful) is offered only sick plants and refused on a healthy one", () => {
    for (const skill of ["botanic", "skilful"]) {
      const s = ship();
      player(s, "p0").skills.push(skill);
      const [sick, healthy] = planted(s);
      sick!.plant!.sick = true;
      expect(offered(s, "p0").filter((x) => x.type === "treat")).toEqual([{ type: "treat", item: sick!.id }]);
      expect(applyAction(s, "p0", { type: "treat", item: healthy!.id }).ok).toBe(false);
      expect(item(mustApply(s, "p0", { type: "treat", item: sick!.id }), sick!.id).plant!.sick).toBe(false);
    }
  });

  it("sickness is in the views of the Botanist role only: not anyone else's, a Mush's included", () => {
    const s = ship({}, true);
    player(s, "p1").skills.push("skilful");
    const [sick] = planted(s);
    sick!.plant!.sick = true;
    const plantsIn = (id: string) => viewFor(s, id).roomItems.filter((i) => i.plant).map((i) => i.plant!);
    expect(plantsIn("p0")).toEqual([
      { species: BANANA, age: null, thirst: 0 },
      { species: BANANA, age: null, thirst: 0 },
    ]);
    expect(JSON.stringify(viewFor(s, "p0"))).not.toMatch(/"sick"/);
    expect(JSON.stringify(viewFor(s, "p2"))).not.toMatch(/"sick"/);
    expect(player(s, "p2").role).toBe("mush");
    expect(plantsIn("p1").map((p) => p.sick)).toEqual([true, false]);
  });

  it("a Botanist who becomes Mush still sees sickness, in the room and carried", () => {
    const s = ship({}, true);
    player(s, "p2").skills.push("botanic");
    const [sick] = planted(s);
    sick!.plant!.sick = true;
    sick!.at = { kind: "player", id: "p2" };
    expect(viewFor(s, "p2").inventory.find((i) => i.id === sick!.id)!.plant!.sick).toBe(true);
  });
  it("marks plants outside the garden with outsideGarden equally for every seat, and never on garden plants", () => {
    const s = ship({}, true);
    player(s, "p1").skills.push("botanic");
    const [adultPot, youngPot] = planted(s);
    youngPot!.plant = adult({ age: 0 });
    // In the garden (floor and carried): outsideGarden is absent for all seats.
    adultPot!.at = { kind: "player", id: "p0" };
    for (const viewer of ["p0", "p1", "p2"]) {
      const v = viewFor(s, viewer);
      const roomYoung = v.roomItems.find((i) => i.id === youngPot!.id)!.plant!;
      expect(roomYoung.outsideGarden).toBeUndefined();
    }
    expect(viewFor(s, "p0").inventory.find((i) => i.id === adultPot!.id)!.plant!.outsideGarden).toBeUndefined();

    // Outside the garden (floor young plant and carried adult plant): outsideGarden is true for every seat.
    for (const p of s.players) p.room = "LABORATORY";
    youngPot!.at = { kind: "room", id: "LABORATORY" };
    for (const viewer of ["p0", "p1", "p2"]) {
      const v = viewFor(s, viewer);
      const roomYoung = v.roomItems.find((i) => i.id === youngPot!.id)!.plant!;
      expect(roomYoung.outsideGarden).toBe(true);
    }
    expect(viewFor(s, "p0").inventory.find((i) => i.id === adultPot!.id)!.plant!.outsideGarden).toBe(true);
  });
});

describe("botany: sow", () => {
  it("needs a reachable fruit and an empty pot in reach, uses the fruit up, and is public", () => {
    const s = ship();
    expect(offered(s, "p0").some((x) => x.type === "sow")).toBe(false);
    const fruit = giveBanana(s);
    const pot = emptyPot(s).id;
    expect(offered(s, "p0")).toContainEqual({ type: "sow", item: fruit });
    const ap = player(s, "p0").ap;
    const next = mustApply(s, "p0", { type: "sow", item: fruit });
    expect(item(next, pot).plant).toEqual({ species: BANANA, age: 0, thirst: 0, sick: false });
    expect(next.items.some((i) => i.id === fruit)).toBe(false);
    expect(player(next, "p0").ap).toBe(ap - cfg.sow.cost.ap);
    expect(next.log.find((e) => e.key === "sowedPlant")).toMatchObject({ room: GARDEN, visibleTo: "all" });
  });

  it("can sow a fruit on the floor, preferring a floor pot over a carried pot", () => {
    const s = ship();
    const fruit = giveBanana(s);
    item(s, fruit).at = { kind: "room", id: GARDEN };
    s.items.push({ id: "carried-pot", type: "tree_pot", at: { kind: "player", id: "p0" } });
    const pot = emptyPot(s).id;
    expect(offered(s, "p0")).toContainEqual({ type: "sow", item: fruit });
    const next = mustApply(s, "p0", { type: "sow", item: fruit });
    expect(item(next, pot).plant).toEqual({ species: BANANA, age: 0, thirst: 0, sick: false });
    expect(item(next, "carried-pot").plant).toBeUndefined();
    expect(next.items.some((i) => i.id === fruit)).toBe(false);
  });

  it("refuses when no empty pot is in reach, someone else's fruit, or a non-fruit", () => {
    const s = ship();
    const fruit = giveBanana(s);
    expect(applyAction(s, "p1", { type: "sow", item: fruit }).ok).toBe(false);
    item(s, emptyPot(s).id).at = { kind: "room", id: "LABORATORY" };
    expect(applyAction(s, "p0", { type: "sow", item: fruit }).ok).toBe(false);
    expect(applyAction(s, "p0", { type: "sow", item: planted(s)[0]!.id }).ok).toBe(false);
  });
});

describe("botany: garden points", () => {
  it("the Botanist gains 2 a day up to 4; the Skilful gains none", () => {
    let s = ship();
    player(s, "p0").skills.push("botanic");
    player(s, "p1").skills.push("skilful");
    s = nextDay(s);
    expect(player(s, "p0").resources.garden).toBe(cfg.pointsPerDay);
    s = nextDay(nextDay(s));
    expect(player(s, "p0").resources.garden).toBe(cfg.capPoints);
    expect(player(s, "p1").resources.garden).toBe(0);
  });

  it("pay for water, treat, sow and graft on a plant anywhere (in or outside the garden, floor or carried)", () => {
    // Water and treat on a lab floor plant, sow in the lab, and graft on a carried lab plant.
    const s = ship({ dirtyChance: 0 });
    const p = player(s, "p0");
    p.skills.push("botanic");
    p.room = "LABORATORY";
    p.resources.garden = 4;

    const pot: ItemState = planted(s)[0]!;
    pot.at = { kind: "room", id: "LABORATORY" };
    pot.plant = adult({ thirst: 1, sick: true });

    // Water outside the garden
    expect(option(s, "p0", { type: "water", item: pot.id })!.cost).toEqual({ ap: 0, mp: 0, paidBy: "garden" });
    const watered = mustApply(s, "p0", { type: "water", item: pot.id });
    expect([player(watered, "p0").resources.garden, player(watered, "p0").ap]).toEqual([3, p.ap]);

    // Treat outside the garden
    expect(option(watered, "p0", { type: "treat", item: pot.id })!.cost).toEqual({ ap: 0, mp: 0, paidBy: "garden" });
    const treated = mustApply(watered, "p0", { type: "treat", item: pot.id });
    expect([player(treated, "p0").resources.garden, player(treated, "p0").ap]).toEqual([2, p.ap]);

    // Sow outside the garden
    const empty = emptyPot(treated);
    empty.at = { kind: "room", id: "LABORATORY" };
    const banana = giveBanana(treated);
    expect(option(treated, "p0", { type: "sow", item: banana })!.cost).toEqual({ ap: 0, mp: 0, paidBy: "garden" });
    const sown = mustApply(treated, "p0", { type: "sow", item: banana });
    expect([player(sown, "p0").resources.garden, player(sown, "p0").ap]).toEqual([1, p.ap]);

    // Graft on a carried alien plant outside the garden
    const alienPot = item(sown, pot.id);
    alienPot.at = { kind: "player", id: "p0" };
    alienPot.plant = { species: "fruit05", age: null, thirst: 0, sick: false };
    const alienFruit = `item-${sown.nextItemId++}`;
    sown.items.push({ id: alienFruit, type: "fruit01", at: { kind: "player", id: "p0" } });
    expect(costOf(sown, "p0", { type: "graft", item: alienPot.id })).toEqual({ ap: 0, mp: 0, paidBy: "garden" });
    const grafted = mustApply(sown, "p0", { type: "graft", item: alienPot.id, fruit: alienFruit });
    expect([player(grafted, "p0").resources.garden, player(grafted, "p0").ap]).toEqual([0, p.ap]);

    // Without a garden point, Treat costs 1 AP.
    item(grafted, alienPot.id).plant!.sick = true;
    expect(costOf(grafted, "p0", { type: "treat", item: alienPot.id })).toEqual({ ap: 1, mp: 0 });
  });
});

describe("botany: protocol", () => {
  it("parses water, treat and sow, and rejects a sow without an item", () => {
    for (const action of [{ type: "water", item: "i" }, { type: "treat", item: "i" }, { type: "sow", item: "i" }]) {
      expect(parseGameMessage(JSON.stringify({ type: "action", action }))).toEqual({ type: "action", action });
    }
    expect(parseGameMessage(JSON.stringify({ type: "action", action: { type: "sow" } }))).toBeNull();
  });

  it("an illegal action leaves the state unchanged", () => {
    const s = ship();
    const before = JSON.stringify(s);
    applyAction(s, "p0", { type: "treat", item: "nope" });
    expect(JSON.stringify(s)).toBe(before);
    expect(must(applyAction(s, "p0", { type: "treat", item: planted(s)[0]!.id }))).not.toBe(s);
  });
});

describe("botany: heat lamps", () => {
  function heatShip(extraFruitChance = DEFAULT_CONFIG.project.heatLamp.extraFruitChance, progress = PROJECT_COMPLETE): GameState {
    const s = createGame(
      makeSeats(3),
      testConfig({ mushCount: 0, startItems: DEFAULT_CONFIG.startItems, project: { heatLamp: { extraFruitChance } } }),
      3,
    );
    s.projects.HEAT_LAMP = progress;
    return lastCycleOfDay(s);
  }

  it("uses the confirmed config values and project status", () => {
    expect(DEFAULT_CONFIG.project.heatLamp).toEqual({ extraFruitChance: 0.5 });
    expect(projectStatus("HEAT_LAMP")).toBe("full");
  });

  it("produces an extra fruit and logs plantExtraFruit for floor and carried plants in the garden", () => {
    const s = heatShip(1);
    const [floorPot, carriedPot] = planted(s);
    // Free p0's inventory so both produced fruits fit instead of overflowing onto the garden floor.
    s.items = s.items.filter((i) => !(i.at.kind === "player" && i.at.id === "p0"));
    carriedPot!.at = { kind: "player", id: "p0" };
    player(s, "p0").room = GARDEN;

    const next = nextCycle(s);
    expect(bananas(next).filter((b) => b.at.kind === "room" && b.at.id === GARDEN)).toHaveLength(2);
    expect(bananas(next).filter((b) => b.at.kind === "player" && b.at.id === "p0")).toHaveLength(2);
    expect(next.log.filter((e) => e.key === "plantProduced")).toHaveLength(2);
    expect(next.log.filter((e) => e.key === "plantExtraFruit")).toHaveLength(2);
    expect(next.log.find((e) => e.key === "plantExtraFruit")).toMatchObject({
      room: GARDEN,
      visibleTo: "all",
      params: { item: BANANA },
    });
  });

  it("does not apply outside the garden or to non-producing plants", () => {
    const s = heatShip(1);
    const [labPot, sickPot] = planted(s);
    labPot!.at = { kind: "room", id: "LABORATORY" };
    sickPot!.plant!.sick = true;

    const next = nextCycle(s);
    expect(bananas(next)).toHaveLength(1);
    expect(bananas(next)[0]!.at).toEqual({ kind: "room", id: "LABORATORY" });
    expect(next.log.filter((e) => e.key === "plantExtraFruit")).toHaveLength(0);
  });

  it("does nothing before Heat lamps is complete, when extraFruitChance is 0, or when the Hydroponics center is broken", () => {
    const incomplete = nextCycle(heatShip(1, PROJECT_COMPLETE - 1));
    expect(bananas(incomplete)).toHaveLength(2);
    expect(incomplete.log.filter((e) => e.key === "plantExtraFruit")).toHaveLength(0);

    const zeroChance = nextCycle(heatShip(0, PROJECT_COMPLETE));
    expect(bananas(zeroChance)).toHaveLength(2);
    expect(zeroChance.log.filter((e) => e.key === "plantExtraFruit")).toHaveLength(0);

    const brokenShip = heatShip(1, PROJECT_COMPLETE);
    (brokenShip.equipment[GARDEN] ?? []).find((e) => e.type === "PLANT_CONTROLLER")!.broken = true;
    const broken = nextCycle(brokenShip);
    expect(bananas(broken)).toHaveLength(2);
    expect(broken.log.filter((e) => e.key === "plantExtraFruit")).toHaveLength(0);
  });

  it("rolls the 50% chance deterministically per plant", () => {
    let minCount = Infinity;
    let maxCount = -Infinity;
    for (let seed = 1; seed <= 12; seed++) {
      const s = createGame(
        makeSeats(3),
        testConfig({ mushCount: 0, startItems: DEFAULT_CONFIG.startItems }),
        seed,
      );
      s.projects.HEAT_LAMP = PROJECT_COMPLETE;
      const next = nextCycle(lastCycleOfDay(s));
      const count = bananas(next).length;
      minCount = Math.min(minCount, count);
      maxCount = Math.max(maxCount, count);
    }
    expect(minCount).toBe(2);
    expect(maxCount).toBeGreaterThan(2);
  });
});

describe("Hydroponic incubator", () => {
  function incubatorShip(progress = PROJECT_COMPLETE, broken = false): GameState {
    const s = ship();
    s.projects.HYDROPONIC_INCUBATOR = progress;
    const [floorPot, carriedPot] = planted(s);
    floorPot!.plant = { species: BANANA, age: 0, thirst: 0, sick: false };
    carriedPot!.plant = { species: BANANA, age: 0, thirst: 0, sick: false };
    carriedPot!.at = { kind: "player", id: "p0" };
    if (broken) {
      const controller = (s.equipment[GARDEN] ?? []).find((e) => e.type === "PLANT_CONTROLLER")!;
      controller.broken = true;
    }
    return s;
  }

  it("uses the confirmed config values and project status", () => {
    expect(DEFAULT_CONFIG.project.hydroponicIncubator).toEqual({ growthMultiplier: 2 });
    expect(projectStatus("HYDROPONIC_INCUBATOR")).toBe("full");
  });

  it("doubles young plant aging for floor and carried pots in the garden and matures at day start", () => {
    const s = incubatorShip();
    const growCycles = s.config.botany.growCycles[BANANA]!;
    const [floorPot, carriedPot] = pots(s).filter((p) => p.plant);
    floorPot!.plant!.age = growCycles - 2;

    // Mid-day cycle: +2 reaches growCycles, but maturation waits for day start.
    const midDay = nextCycle(s);
    expect(item(midDay, floorPot!.id).plant!.age).toBe(growCycles);
    expect(item(midDay, carriedPot!.id).plant!.age).toBe(s.config.project.hydroponicIncubator.growthMultiplier);

    // Day start: floor pot ages again (+2) and matures; carried pot ages +2 more.
    const dayStart = nextCycle(lastCycleOfDay(midDay));
    expect(item(dayStart, floorPot!.id).plant!.age).toBeNull();
    expect(dayStart.log.filter((e) => e.key === "plantMatured")).toHaveLength(1);
    expect(item(dayStart, carriedPot!.id).plant!.age).toBe(s.config.project.hydroponicIncubator.growthMultiplier * 2);
  });

  it("does not speed up young plants outside the garden or adult plants", () => {
    const s = incubatorShip();
    const [floorPot, carriedPot] = pots(s).filter((p) => p.plant);
    floorPot!.at = { kind: "room", id: "LABORATORY" };
    player(s, "p0").room = "LABORATORY";
    const adultPot = emptyPot(s);
    adultPot.plant = adult();

    const next = nextCycle(s);
    expect(item(next, floorPot!.id).plant!.age).toBe(1);
    expect(item(next, carriedPot!.id).plant!.age).toBe(1);
    expect(item(next, adultPot.id).plant!.age).toBeNull();
  });

  it("does nothing while the project is incomplete or the Hydroponics center is broken", () => {
    const incomplete = nextCycle(incubatorShip(PROJECT_COMPLETE - 1));
    for (const pot of pots(incomplete).filter((p) => p.plant)) {
      expect(pot.plant!.age).toBe(1);
    }

    const broken = nextCycle(incubatorShip(PROJECT_COMPLETE, true));
    for (const pot of pots(broken).filter((p) => p.plant)) {
      expect(pot.plant!.age).toBe(1);
    }
  });
});

describe("Nano ladybugs", () => {
  function ladybugsShip(progress = PROJECT_COMPLETE, broken = false): GameState {
    const s = createGame(
      makeSeats(3),
      testConfig({ mushCount: 0, startItems: DEFAULT_CONFIG.startItems }),
      3,
    );
    s.projects.PARASITE_ELIM = progress;
    if (broken) {
      (s.equipment[GARDEN] ?? []).find((e) => e.type === "PLANT_CONTROLLER")!.broken = true;
    }
    return s;
  }

  it("marks PARASITE_ELIM as full", () => {
    expect(projectStatus("PARASITE_ELIM")).toBe("full");
  });

  it("prevents healthy floor and carried plants in the garden from falling sick, without curing sick ones", () => {
    const s = ladybugsShip();
    const [floorPot, carriedPot] = planted(s);
    floorPot!.plant = { species: BANANA, age: 0, thirst: 0, sick: false };
    carriedPot!.plant = { species: BANANA, age: null, thirst: 0, sick: false };
    carriedPot!.at = { kind: "player", id: "p0" };
    player(s, "p0").room = GARDEN;

    const alreadySick = emptyPot(s);
    alreadySick.plant = { species: BANANA, age: null, thirst: 0, sick: true };

    sickenPlants(s);
    const next = s;
    expect(item(next, floorPot!.id).plant!.sick).toBe(false);
    expect(item(next, carriedPot!.id).plant!.sick).toBe(false);
    expect(item(next, alreadySick.id).plant!.sick).toBe(true);
  });

  it("still lets plants outside the garden fall sick", () => {
    const s = ladybugsShip();
    const [labFloorPot, labCarriedPot] = planted(s);
    labFloorPot!.at = { kind: "room", id: "LABORATORY" };
    labCarriedPot!.at = { kind: "player", id: "p0" };
    player(s, "p0").room = "LABORATORY";

    sickenPlants(s);
    const next = s;
    expect(item(next, labFloorPot!.id).plant!.sick).toBe(true);
    expect(item(next, labCarriedPot!.id).plant!.sick).toBe(true);
  });

  it("does nothing while the project is incomplete or the Hydroponics center is broken", () => {
    const incomplete = ladybugsShip(PROJECT_COMPLETE - 1);
    sickenPlants(incomplete);
    for (const pot of planted(incomplete)) {
      expect(pot.plant!.sick).toBe(true);
    }

    const broken = ladybugsShip(PROJECT_COMPLETE, true);
    sickenPlants(broken);
    for (const pot of planted(broken)) {
      expect(pot.plant!.sick).toBe(true);
    }
  });

  it("announces plantDiseased once in global chat with no params when plants fall sick, and not when none do", () => {
    const s = ladybugsShip(PROJECT_COMPLETE - 1);
    const chatBefore = s.chat.length;
    sickenPlants(s);
    const next = s;
    const alerts = next.chat.slice(chatBefore).filter((m) => m.channel === "announcements" && m.system?.key === "plantDiseased");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.system).toEqual({ key: "plantDiseased" });

    // With every plant already sick, it does not announce again.
    const chatNext = next.chat.length;
    sickenPlants(next);
    expect(next.chat.slice(chatNext).some((m) => m.system?.key === "plantDiseased")).toBe(false);
  });
});

describe("botany: Green Thumb (owner, 2026-12-15)", () => {
  const LAB = "LABORATORY";
  const thumb = (s: GameState, id: string, room: string = LAB) => {
    player(s, id).skills.push("green_thumb");
    player(s, id).room = room as never;
  };

  it("uses the decided numbers: 25% graft head start, 10% recovery chance", () => {
    expect([DEFAULT_CONFIG.greenThumb.graftHeadStart, DEFAULT_CONFIG.greenThumb.recoverChance]).toEqual([0.25, 0.1]);
  });

  it("plants in a living Green Thumb's room make oxygen outside the garden, floor or carried, and lose the no-oxygen mark", () => {
    const s = lastCycleOfDay(ship());
    const [floorPot, carriedPot] = planted(s);
    floorPot!.at = { kind: "room", id: LAB };
    carriedPot!.at = { kind: "player", id: "p1" };
    player(s, "p1").room = LAB;
    thumb(s, "p0");
    for (const viewer of ["p0", "p1"]) {
      expect(viewFor(s, viewer).roomItems.find((i) => i.id === floorPot!.id)!.plant!.outsideGarden).toBeUndefined();
    }
    const next = nextCycle(s);
    expect(next.ship.oxygen).toBe(s.ship.oxygen - s.config.ship.oxygen.perCycle + 2 * cfg.oxygenPerPlant);
    expect(next.log.filter((e) => e.key === "plantProduced")).toHaveLength(2);
    expect(next.log.some((e) => e.key === "plantProducedFruit")).toBe(false);
  });

  it("does nothing for oxygen from another room or when the Green Thumb is dead", () => {
    const s = lastCycleOfDay(ship());
    const [a, b] = planted(s);
    a!.at = { kind: "room", id: LAB };
    b!.at = { kind: "room", id: "REFECTORY" };
    thumb(s, "p0", "REFECTORY");
    player(s, "p0").alive = false;
    thumb(s, "p1", "BRIDGE");
    const next = nextCycle(s);
    expect(next.ship.oxygen).toBe(s.ship.oxygen - s.config.ship.oxygen.perCycle);
  });

  it("a sick plant in a Green Thumb's room can recover at the cycle change, told privately to the Green Thumbs there", () => {
    const s = ship({}, false);
    s.config = { ...s.config, greenThumb: { ...s.config.greenThumb, recoverChance: 1 } };
    const [here, elsewhere] = planted(s);
    here!.at = { kind: "room", id: LAB };
    sickenPlants(s);
    thumb(s, "p0");
    thumb(s, "p1");
    const logBefore = s.log.length;
    const next = nextCycle(s);
    expect(item(next, here!.id).plant).toMatchObject({ sick: false });
    expect(item(next, here!.id).plant!.sickCycles).toBeUndefined();
    expect(item(next, elsewhere!.id).plant).toMatchObject({ sick: true, sickCycles: 2 });
    const lines = next.log.slice(logBefore).filter((e) => e.key === "plantRecovered");
    expect(lines.map((e) => e.visibleTo)).toEqual([["p0"], ["p1"]]);
    expect(lines[0]).toMatchObject({ kind: "private", params: { item: BANANA } });
    expect(viewFor(next, "p2").log.some((e) => e.key === "plantRecovered")).toBe(false);
  });

  it("recovers even on the plant's last cycle (rolled before the death check)", () => {
    let s = ship();
    const [pot] = planted(s);
    sickenPlants(s);
    for (let n = 1; n < cfg.diseaseDeathCycles; n++) s = nextCycle(s);
    s.config = { ...s.config, greenThumb: { ...s.config.greenThumb, recoverChance: 1 } };
    thumb(s, "p0", GARDEN);
    s = nextCycle(s);
    expect(item(s, pot!.id).plant).toMatchObject({ species: BANANA, sick: false });
  });

  it("gives one roll per living Green Thumb in the room (they stack)", () => {
    // An RNG state whose first draw misses 50% and whose second hits it.
    let rng = 1;
    while (!(nextFloat(rng)[0] >= 0.5 && nextFloat(nextFloat(rng)[1])[0] < 0.5)) rng++;
    const run = (thumbs: number) => {
      const s = ship();
      s.config = { ...s.config, greenThumb: { ...s.config.greenThumb, recoverChance: 0.5 } };
      const [pot] = planted(s);
      pot!.at = { kind: "room", id: LAB };
      sickenPlants(s);
      for (let i = 0; i < thumbs; i++) thumb(s, `p${i}`);
      s.rng = rng;
      botanyCycle(s);
      return item(s, pot!.id).plant!.sick;
    };
    expect(run(1)).toBe(true);
    expect(run(2)).toBe(false);
  });

  it("never recovers with no living Green Thumb in the room", () => {
    const s = ship();
    s.config = { ...s.config, greenThumb: { ...s.config.greenThumb, recoverChance: 1 } };
    const [pot] = planted(s);
    sickenPlants(s);
    thumb(s, "p0", GARDEN);
    player(s, "p0").alive = false;
    const next = nextCycle(s);
    expect(item(next, pot!.id).plant).toMatchObject({ sick: true });
  });
});
