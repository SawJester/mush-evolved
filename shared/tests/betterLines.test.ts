import { describe, expect, it } from "vitest";
import { addCurse, addDisease, statusCycleChange } from "../src/diseases.ts";
import type { DrugEffect } from "../src/drugs.ts";
import { DRUG_ITEMS } from "../src/itemIds.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameState, PlayerId } from "../src/types.ts";
import { makeSeats, mustApply, noCharacterModifiers, player, testConfig } from "./support.ts";

// #864: the private lines that tell a player a disease is over, or how a drug worked on them.

const LINES = ["diseaseEnded", "drugTreatsDisease", "drugNoEffect"];
const DRUG = DRUG_ITEMS[0]!;
const config = noCharacterModifiers(testConfig({ consume: { dirtyChance: 0 }, maxAp: 99, startAp: 50 }));

/** p0 Mush, the rest human, all together on the bridge and healthy. */
function ship(): GameState {
  const s = createGame(makeSeats(4), config, 1, { p0: "mush" });
  for (const p of s.players) Object.assign(p, { room: "BRIDGE", modifiers: [], skills: [] });
  return s;
}

/** The lines above in `id`'s own view, as [key, status]. */
const told = (s: GameState, id: PlayerId) => viewFor(s, id).log.filter((e) => LINES.includes(e.key)).map((e) => [e.key, e.params?.status]);

/** Only `id` is told, and exactly `lines`. */
function onlyTold(s: GameState, id: PlayerId, lines: unknown[][]): void {
  for (const p of s.players) expect(told(s, p.id), p.id).toEqual(p.id === id ? lines : []);
}

/** Runs out `name`'s countdown on `id` at the next status tick. */
function wearOff(s: GameState, id: PlayerId, name: string): void {
  player(s, id).statusCycles[name] = 1;
  statusCycleChange(s);
}

/** `id` takes a drug with exactly `effect`. */
function takeDrug(s: GameState, id: PlayerId, effect: Partial<DrugEffect>): GameState {
  s.drugs[DRUG] = { morale: 0, ap: 0, mp: 0, treats: ["flu_disease"], ...effect };
  s.items.push({ id: "drug", type: DRUG, at: { kind: "player", id } });
  return mustApply(s, id, { type: "consume", item: "drug" });
}

describe("a disease that ends", () => {
  it("is named to its holder when it wears off, human or Mush, and to nobody else in the room", () => {
    for (const id of ["p0", "p1"]) {
      const s = ship();
      addDisease(s, player(s, id), "flu_disease");
      onlyTold(s, id, []);
      wearOff(s, id, "flu_disease");
      expect(player(s, id).modifiers).toEqual([]);
      onlyTold(s, id, [["diseaseEnded", "flu_disease"]]);
    }
  });

  it("is named for each disease Ultraheal cures, not for injuries", () => {
    const s = ship();
    for (const name of ["flu_disease", "migraine_disease", "broken_nose_injury"]) addDisease(s, player(s, "p1"), name);
    s.items.push({ id: "oil", type: "alien_oil", at: { kind: "player", id: "p1" } });
    const after = mustApply(s, "p1", { type: "ultraheal", item: "oil" });
    onlyTold(after, "p1", [["diseaseEnded", "flu_disease"], ["diseaseEnded", "migraine_disease"]]);
  });

  it("says nothing when a curse ends, or when an injury ends or gets worse", () => {
    const s = ship();
    addCurse(s, player(s, "p1"), "bad_luck_curse");
    wearOff(s, "p1", "bad_luck_curse");
    addDisease(s, player(s, "p1"), "broken_nose_injury");
    wearOff(s, "p1", "broken_nose_injury");
    expect(player(s, "p1").modifiers).toEqual([]);
    for (let i = 0; i < 2; i++) addDisease(s, player(s, "p1"), "damaged_ears_injury");
    onlyTold(s, "p1", []);
  });
});

describe("taking a drug", () => {
  it("that treats a disease you have says so without naming it, once, whatever else it does", () => {
    const s = ship();
    addDisease(s, player(s, "p1"), "flu_disease");
    onlyTold(takeDrug(s, "p1", { ap: 1 }), "p1", [["drugTreatsDisease", undefined]]);
  });

  it("that changes nothing says you feel no difference, even if you have a disease it doesn't treat", () => {
    const s = ship();
    addDisease(s, player(s, "p1"), "migraine_disease");
    onlyTold(takeDrug(s, "p1", {}), "p1", [["drugNoEffect", undefined]]);
  });

  it("that only changes your AP, MP or morale, or calms Addiction, gets neither line", () => {
    for (const effect of [{ ap: 1 }, { mp: 2 }, { morale: -2 }]) {
      const s = ship();
      player(s, "p1").mp = 0;
      onlyTold(takeDrug(s, "p1", effect), "p1", []);
    }
    const s = ship();
    addDisease(s, player(s, "p1"), "sud_disorder");
    const after = takeDrug(s, "p1", {});
    expect(after.log.some((e) => e.key === "disorderCalmedDrug")).toBe(true);
    onlyTold(after, "p1", []);
  });

  it("whose gain is lost because you are full says you feel no difference", () => {
    const s = ship();
    player(s, "p1").mp = player(s, "p1").maxMp;
    onlyTold(takeDrug(s, "p1", { mp: 2 }), "p1", [["drugNoEffect", undefined]]);
  });

  it("says nothing to a Mush, whom a drug doesn't treat", () => {
    const s = ship();
    addDisease(s, player(s, "p0"), "flu_disease");
    onlyTold(takeDrug(s, "p0", {}), "p0", []);
  });
});
