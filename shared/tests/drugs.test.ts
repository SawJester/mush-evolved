import { describe, expect, it } from "vitest";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState, PlayerId } from "../src/types.ts";
import { makeSeats, mustApply, nextCycle, offered, option, player, testConfig } from "./support.ts";
import { drawDrugs, MAX_TREATED, START_DRUG_EXTRAS, START_DRUG_TYPES } from "../src/drugs.ts";
import { DRUG_ITEMS } from "../src/itemIds.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";

describe("drawDrugs", () => {
  it("draws 12 drugs, each treating 1-4 diseases, and every disease is treated", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const diseases = Array.from({ length: 12 * MAX_TREATED }, (_, i) => `d${i}`);
      const config = { diseases: { ...DEFAULT_CONFIG.diseases, allDiseases: diseases } };
      for (const diseaseList of [DEFAULT_CONFIG.diseases.allDiseases, diseases]) {
        const drugs = drawDrugs({ rng: seed, config: { diseases: { ...config.diseases, allDiseases: diseaseList } } });
        expect(Object.keys(drugs)).toEqual([...DRUG_ITEMS]);
        for (const d of Object.values(drugs)) {
          expect(d.treats.length).toBeGreaterThanOrEqual(1);
          expect(d.treats.length).toBeLessThanOrEqual(MAX_TREATED);
          expect(new Set(d.treats).size).toBe(d.treats.length);
          expect([0, -2, 1, 2, 3]).toContain(d.morale);
          expect(d.ap === 0 || d.mp === 0).toBe(true);
        }
        expect(new Set(Object.values(drugs).flatMap((d) => d.treats))).toEqual(new Set(diseaseList));
      }
    }
  });
});

describe("the Medlab's stock", () => {
  it("starts as in eMush: 8 drug types once each, plus 4 extras drawn from those 8, all in the Medlab", () => {
    expect([START_DRUG_TYPES, START_DRUG_EXTRAS, DRUG_ITEMS.length]).toEqual([8, 4, 12]);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const drugs = createGame(makeSeats(3), DEFAULT_CONFIG, seed).items.filter((i) => DRUG_ITEMS.includes(i.type));
      expect(drugs).toHaveLength(START_DRUG_TYPES + START_DRUG_EXTRAS);
      expect(new Set(drugs.map((i) => i.type)).size).toBe(START_DRUG_TYPES);
      expect(drugs.every((i) => i.at.kind === "room" && i.at.id === "SICK_BAY")).toBe(true);
      for (const d of drugs) seen.add(d.type);
    }
    // Across seeds, any drug type can be among the 8.
    expect(seen.size).toBe(DRUG_ITEMS.length);
  });
});

describe("who sees the drugs' effects", () => {
  it("only living Biologists, Medics, Nurses and Mush", () => {
    const state = createGame(makeSeats(4), DEFAULT_CONFIG, 3);
    const [a, b, c, d] = state.players;
    for (const p of state.players) p.role = "human";
    a!.skills.push("biologist");
    b!.skills.push("medic");
    c!.skills.push("first_aid");
    d!.role = "mush";
    for (const p of state.players) expect(viewFor(state, p.id).drugEffects).toEqual(state.drugs);
    d!.role = "human";
    d!.skills.push("skilful");
    expect(viewFor(state, d!.id).drugEffects).toEqual(state.drugs);
    d!.skills.pop();
    d!.role = "mush";
    d!.role = "human";
    expect(viewFor(state, d!.id).drugEffects).toBeNull();
    a!.alive = false;
    expect(viewFor(state, a!.id).drugEffects).toBeNull();
  });
  it("is never in another player's view", () => {
    const state = createGame(makeSeats(3), DEFAULT_CONFIG, 3);
    for (const p of state.players) p.role = "human";
    state.players[0]!.skills.push("medic");
    expect(JSON.stringify(viewFor(state, state.players[1]!.id))).not.toContain('"treats"');
  });
});

describe("one drug per cycle (owner, 2026-12-14)", () => {
  const config = testConfig({ consume: { dirtyChance: 0 }, maxAp: 99, startAp: 50, moralePerDay: 0 });
  /** p0 is Mush, the rest human. */
  function ship(): GameState {
    const s = createGame(makeSeats(3), config, 3);
    s.ship.oxygen = 99;
    s.players.forEach((p, i) => (p.role = i === 0 ? "mush" : "human"));
    return s;
  }
  function give(s: GameState, id: PlayerId, type: string): string {
    const itemId = `t${s.items.length}`;
    s.items.push({ id: itemId, type, at: { kind: "player", id } });
    return itemId;
  }
  const [drugA, drugB] = [DRUG_ITEMS[0]!, DRUG_ITEMS[1]!];

  for (const id of ["p1", "p0"] as const) {
    it(`refuses a second drug in the same cycle, shown disabled, and allows one next cycle (${id === "p0" ? "Mush" : "human"})`, () => {
      const s = ship();
      const first = mustApply(s, id, { type: "consume", item: give(s, id, drugA) });
      const second = give(first, id, drugB);
      const consume = { type: "consume" as const, item: second };
      expect(applyAction(first, id, consume)).toEqual({ ok: false, error: "illegal_action" });
      expect(offered(first, id)).not.toContainEqual(consume);
      expect(option(first, id, consume)?.lacks).toEqual(["drugTaken"]);
      // Food is unaffected.
      const coffee = give(first, id, "coffee");
      expect(offered(first, id)).toContainEqual({ type: "consume", item: coffee });
      const next = nextCycle(first);
      expect(offered(next, id)).toContainEqual(consume);
      mustApply(next, id, consume);
    });
  }

  it("keeps the drug cycle private to its owner", () => {
    const s = ship();
    const after = mustApply(s, "p1", { type: "consume", item: give(s, "p1", drugA) });
    expect(player(after, "p1").drugCycle).toBe(after.cycle);
    expect(viewFor(after, "p1").you.drugCycle).toBe(after.cycle);
    expect(JSON.stringify(viewFor(after, "p2").players)).not.toContain("drugCycle");
  });
});
