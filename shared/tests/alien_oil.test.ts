import { describe, expect, it } from "vitest";
import { addDisease } from "../src/diseases.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, mustApply, offered, option, player, testConfig } from "./support.ts";

// Jar of Alien Oil (owner, 2026-11-28): Ultraheal, or 5 fuel into a tank or the combustion chamber.
const TANK = "STORAGE_A_1:FUEL_TANK";
const CHAMBER = "MOTOR_ROOM:COMBUSTION_CHAMBER_ACCESS";

function ship(room: string, jars = 1): GameState {
  const s = createGame(makeSeats(3), testConfig(), 5);
  for (const p of s.players) p.room = room;
  for (let n = 0; n < jars; n++) s.items.push({ id: `oil${n}`, type: "alien_oil", at: { kind: "player", id: "p0" } });
  return s;
}
const jars = (s: GameState) => s.items.filter((i) => i.type === "alien_oil").length;

describe("Jar of Alien Oil", () => {
  it("pins the owner's numbers", () => {
    const c = testConfig();
    expect([c.alienOil.ultraheal.cost.ap, c.alienOil.ultraheal.dirtyChance, c.alienOil.fuel]).toEqual([0, 1, 5]);
  });

  it("Ultraheal: full HP, every injury and disease gone, disorders kept, jar used up, public line", () => {
    const s = ship("LABORATORY");
    const p0 = player(s, "p0");
    addDisease(s, p0, "flu_disease");
    addDisease(s, p0, "broken_nose_injury");
    addDisease(s, p0, "depression_disorder");
    p0.hp = 1;
    expect(option(s, "p0", { type: "ultraheal" })).toMatchObject({ cost: { ap: 0, mp: 0 } });
    expect(offered(s, "p1").some((a) => a.type === "ultraheal")).toBe(false); // self only: p1 has no jar

    const after = mustApply(s, "p0", { type: "ultraheal", item: "oil0" });
    const healed = player(after, "p0");
    expect(healed.hp).toBe(healed.maxHp);
    expect(healed.statuses).toContain("dirty");
    expect(healed.modifiers).not.toContain("flu_disease");
    expect(healed.modifiers).not.toContain("broken_nose_injury");
    expect(healed.modifiers).toContain("depression_disorder");
    expect(healed.diseaseTrackers.map((t) => t.name)).toEqual(["depression_disorder"]);
    expect([jars(after), healed.ap]).toEqual([0, p0.ap]);
    expect(after.log.find((e) => e.key === "ultrahealed")).toMatchObject({ room: "LABORATORY", visibleTo: "all" });
    expect(viewFor(after, "p1").log.some((e) => e.key === "ultrahealed")).toBe(true);
  });

  it("Ultraheal works on a Mush too", () => {
    const s = ship("LABORATORY");
    const p0 = player(s, "p0");
    p0.role = "mush";
    addDisease(s, p0, "cold_disease");
    p0.hp = 2;
    const healed = player(mustApply(s, "p0", { type: "ultraheal", item: "oil0" }), "p0");
    expect([healed.hp, healed.modifiers.includes("cold_disease")]).toEqual([healed.maxHp, false]);
  });

  it("refuses a jar you don't carry, or a broken one, leaving state unchanged", () => {
    const s = ship("LABORATORY");
    s.items[s.items.length - 1]!.at = { kind: "room", id: "LABORATORY" };
    expect(applyAction(s, "p0", { type: "ultraheal", item: "oil0" }).ok).toBe(false);
    const broken = ship("LABORATORY");
    broken.items[broken.items.length - 1]!.broken = true;
    expect(offered(broken, "p0").some((a) => a.type === "ultraheal" || a.type === "inject_fuel")).toBe(false);
  });

  it("Inject fuel adds 5 to a tank, or to the chamber, capped at max, priced like a capsule, secret", () => {
    const s = ship("STORAGE_A_1");
    s.ship.fuel = 10;
    for (const id of ["p1", "p2"]) player(s, id).room = "LABORATORY"; // unwitnessed: a secret line stays the actor's
    expect(option(s, "p0", { type: "inject_fuel", equipment: TANK })).toMatchObject({ cost: { ap: s.config.fuel.cost.ap } });
    const tank = mustApply(s, "p0", { type: "inject_fuel", equipment: TANK });
    expect([tank.ship.fuel, jars(tank)]).toEqual([10 + s.config.alienOil.fuel, 0]);
    expect(tank.log.find((e) => e.key === "injectedFuelTank")?.visibleTo).toEqual(["p0"]);

    const nearlyFull = ship("STORAGE_A_1");
    nearlyFull.ship.fuel = nearlyFull.config.ship.fuel.max - 2;
    expect(mustApply(nearlyFull, "p0", { type: "inject_fuel", equipment: TANK }).ship.fuel).toBe(nearlyFull.config.ship.fuel.max);
    nearlyFull.ship.fuel = nearlyFull.config.ship.fuel.max;
    expect(applyAction(nearlyFull, "p0", { type: "inject_fuel", equipment: TANK }).ok).toBe(false);

    const engine = ship("MOTOR_ROOM");
    engine.ship.combustion = engine.config.ship.combustion.max - 3;
    const chamber = mustApply(engine, "p0", { type: "inject_fuel", equipment: CHAMBER });
    expect(chamber.ship.combustion).toBe(engine.config.ship.combustion.max);
    expect(chamber.log.find((e) => e.key === "injectedFuelChamber")?.params).toMatchObject({ level: engine.config.ship.combustion.max, max: engine.config.ship.combustion.max });
    expect(applyAction(engine, "p0", { type: "inject_fuel", equipment: TANK }).ok).toBe(false); // no tank in the engine room
  });
});
