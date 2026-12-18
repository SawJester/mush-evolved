// view.consumeEffects (#734): the numbers a human with no personal modifiers gets from each consumable type, ship-wide
// bonuses included, drug and fruit effects only where the viewer may know them, and the same numbers for Mush.

import { describe, expect, it } from "vitest";
import { DRUG_ITEMS } from "../src/itemIds.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { RESEARCH_COMPLETE } from "../src/research.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState, ItemTypeId } from "../src/types.ts";
import { makeSeats, must, player, testConfig } from "./support.ts";

const DRUG = DRUG_ITEMS[0]!;
const FRUIT = "fruit01" as ItemTypeId;

function game(): GameState {
  const s = createGame(makeSeats(3), testConfig(), 11, { p0: "human", p1: "human", p2: "mush" });
  for (const p of s.players) p.skills = [];
  s.drugs[DRUG] = { ap: 2, mp: 0, morale: -2, treats: s.drugs[DRUG]!.treats };
  s.fruits[FRUIT] = { ...s.fruits[FRUIT]!, ap: 1, morale: 2, hp: 1 };
  return s;
}

describe("view.consumeEffects", () => {
  it("adds Guarana Cappuccino's AP to coffee once the research is complete, for everyone", () => {
    const s = game();
    const base = ITEM_TYPES.coffee!.consume!;
    expect(viewFor(s, "p0").consumeEffects.coffee).toEqual({ ap: base.ap, satiety: base.satiety });
    s.research.GUARANA_CAPUCCINO = RESEARCH_COMPLETE - 1;
    expect(viewFor(s, "p0").consumeEffects.coffee?.ap).toBe(base.ap);
    s.research.GUARANA_CAPUCCINO = RESEARCH_COMPLETE;
    for (const id of ["p0", "p1", "p2"]) expect(viewFor(s, id).consumeEffects.coffee?.ap).toBe(base.ap + s.config.research.guaranaExtraAp);
    expect(viewFor(s, "p0").consumeEffects.cooked_ration?.ap).toBe(ITEM_TYPES.cooked_ration!.consume!.ap);
  });

  it("shows a drug's and an alien fruit's effects only to a viewer they are revealed to", () => {
    const s = game();
    const drugBase = ITEM_TYPES[DRUG]!.consume!;
    const fruitBase = ITEM_TYPES[FRUIT]!.consume!;
    // A human without the lore skills: the item table only.
    expect(viewFor(s, "p0").consumeEffects[DRUG]).toEqual(drugBase.ap === 0 ? {} : { ap: drugBase.ap });
    expect(viewFor(s, "p0").consumeEffects[FRUIT]?.ap).toBe(fruitBase.ap);
    expect(viewFor(s, "p0").consumeEffects[FRUIT]?.hp).toBeUndefined();
    // A Medic sees the drug, a Chef the fruit.
    player(s, "p0").skills = ["medic"];
    player(s, "p1").skills = ["cook"];
    expect(viewFor(s, "p0").consumeEffects[DRUG]).toMatchObject({ ap: drugBase.ap + 2, morale: -2 });
    expect(viewFor(s, "p0").consumeEffects[FRUIT]?.hp).toBeUndefined();
    expect(viewFor(s, "p1").consumeEffects[FRUIT]).toMatchObject({ ap: fruitBase.ap + 1, morale: (fruitBase.morale ?? 0) + 2, hp: 1 });
    expect(viewFor(s, "p1").consumeEffects[DRUG]?.morale).toBeUndefined();
  });

  it("gives a Mush the human numbers, drugs and fruits included", () => {
    const s = game();
    s.research.GUARANA_CAPUCCINO = RESEARCH_COMPLETE;
    player(s, "p0").skills = ["medic", "cook"];
    const human = viewFor(s, "p0").consumeEffects;
    expect(viewFor(s, "p2").consumeEffects).toEqual(human);
  });

  it("leaves out personal adjustments: Tapeworm still shows the full meal AP", () => {
    const s = game();
    player(s, "p0").modifiers.push("tapeworm_disease");
    expect(viewFor(s, "p0").consumeEffects.cooked_ration?.ap).toBe(ITEM_TYPES.cooked_ration!.consume!.ap);
  });

  it("is empty for a comatose viewer", () => {
    const s = game();
    expect(s.phase).toBe("playing");
    player(s, "p0").comaUntil = s.cycle + 2;
    expect(viewFor(s, "p0").consumeEffects).toEqual({});
  });

  it("matches what eating does for a human with no personal modifiers", () => {
    for (const type of ["coffee", "cooked_ration", DRUG, FRUIT] as ItemTypeId[]) {
      const s = game();
      s.research.GUARANA_CAPUCCINO = RESEARCH_COMPLETE;
      const p = player(s, "p0");
      p.skills = ["medic", "cook"];
      p.modifiers = [];
      p.ap = 0;
      p.mp = 0;
      p.morale = 5;
      p.hp = 5;
      p.satiety = -10;
      p.maxAp = 99;
      p.maxMp = 99;
      p.maxHp = 99;
      p.maxMorale = 99;
      s.items.push({ id: "eat-me", type, at: { kind: "player", id: "p0" } });
      const shown = viewFor(s, "p0").consumeEffects[type]!;
      const after = player(must(applyAction(s, "p0", { type: "consume", item: "eat-me" })), "p0");
      expect({ type, ap: after.ap, mp: after.mp, morale: after.morale - 5, hp: after.hp - 5, satiety: after.satiety + 10 }).toEqual({
        type,
        ap: shown.ap ?? 0,
        mp: shown.mp ?? 0,
        morale: shown.morale ?? 0,
        hp: shown.hp ?? 0,
        satiety: shown.satiety ?? 0,
      });
    }
  });
});

describe("view.consumeEffects and graft hybrids", () => {
  it("lists a graft hybrid only for a viewer whose fruitEffects reveal it", () => {
    const s = game();
    const hybrid = "graft_fruit01_fruit02" as ItemTypeId;
    expect(viewFor(s, "p1").consumeEffects[hybrid]).toBeUndefined();
    s.fruits[hybrid] = { ...s.fruits[FRUIT]!, ap: 2, morale: 0, hp: 0 };
    player(s, "p1").skills = ["cook"];
    expect(viewFor(s, "p1").consumeEffects[hybrid]?.ap).toBe(ITEM_TYPES[hybrid]!.consume!.ap + 2);
    expect(viewFor(s, "p0").consumeEffects[hybrid]).toBeUndefined();
  });
});
