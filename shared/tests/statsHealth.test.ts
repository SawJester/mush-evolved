// Wiring tests for the v2 health, medical, disease, disorder and sanity stats (#754, part of #562).

import { describe, expect, it } from "vitest";
import { gainMorale } from "../src/adjustStats.ts";
import { killPlayer } from "../src/death.ts";
import { addCurse, addDisease, itchy, rumble, sneeze, spreadAtCycle, spreadByTouch, spreadOnEncounter, vomit } from "../src/diseases.ts";
import { swapMinds } from "../src/mind.ts";
import { DRUG_ITEMS, SPORE_SUCKER_ITEM } from "../src/itemIds.ts";
import { rabiesBite, SPACE_RABIES } from "../src/rabiesBite.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { endGame } from "../src/victory.ts";
import type { GameState, ItemState, RoomId } from "../src/types.ts";
import { makeSeats, mustApply, nextCycle, noCharacterModifiers, player, testConfig, withoutDrugs } from "./support.ts";

/** p0 Mush, p1–p3 human, no character modifiers so costs and chances are predictable. */
function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  return withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" }));
}

function give(s: GameState, id: string, itemId: string, type: string, extra: Partial<ItemState> = {}): void {
  s.items.push({ id: itemId, type, at: { kind: "player", id }, ...extra } as ItemState);
}

function findEquip(s: GameState, type: string): { room: RoomId; id: string } {
  for (const [room, list] of Object.entries(s.equipment)) {
    const eq = list.find((e) => e.type === type);
    if (eq) return { room, id: eq.id };
  }
  throw new Error(`No equipment of type ${type}`);
}

describe("Health, Medical, Diseases, Disorders & Sanity stats (v2)", () => {
  it("counts morale lost and gained by actual delta, including First Time fill", () => {
    let s = ship();
    const p1 = player(s, "p1");
    p1.morale = 3;
    p1.maxMorale = 10;
    gainMorale(s, p1, -5); // clamped at 0 -> lost 3
    expect(p1.stats.morale_lost).toBe(3);
    expect(s.shipStats.morale_lost).toBe(3);
    gainMorale(s, p1, 4); // 0 -> 4 -> gained 4
    expect(p1.stats.morale_gained).toBe(4);
    gainMorale(s, p1, 20); // 4 -> 10 -> gained 6 more (total 10)
    expect(p1.stats.morale_gained).toBe(10);
    expect(s.shipStats.morale_gained).toBe(10);

    // Derek's First Time trait fills remaining morale on STT.
    const p2 = player(s, "p2");
    p1.room = "BRIDGE";
    p2.room = "BRIDGE";
    player(s, "p0").room = "LABORATORY";
    player(s, "p3").room = "LABORATORY";
    p1.morale = 2;
    p1.modifiers.push("first_time");
    s.bonds[p1.id] = [p2.id];
    s.bonds[p2.id] = [p1.id];
    const beforeGain = p1.stats.morale_gained ?? 0;
    s = mustApply(s, "p1", { type: "stt", target: "p2" });
    // STT gives share.effect.morale, then First Time fills the rest to maxMorale (total +8 from 2 -> 10).
    expect(player(s, "p1").stats.morale_gained).toBe(beforeGain + (p1.maxMorale - 2));
  });

  it("counts sanity lost and deaths witnessed on crew deaths", () => {
    const s = ship();
    const { deathLoss, witnessLoss, killLoss } = s.config.sanity;
    player(s, "p1").room = "SICK_BAY";
    player(s, "p2").room = "SICK_BAY";
    player(s, "p3").room = "BRIDGE";
    player(s, "p0").room = "SICK_BAY";

    // Human p1 killed by Mush p0 in SICK_BAY; p2 witnesses, p3 is elsewhere.
    killPlayer(s, player(s, "p1"), "assassinated", player(s, "p0"));
    expect(player(s, "p0").stats.sanity_lost).toBe(deathLoss + witnessLoss + killLoss);
    expect(player(s, "p2").stats.sanity_lost).toBe(deathLoss + witnessLoss);
    expect(player(s, "p3").stats.sanity_lost).toBe(deathLoss);
    expect(player(s, "p0").stats.deaths_witnessed).toBe(1);
    expect(player(s, "p2").stats.deaths_witnessed).toBe(1);
    expect(player(s, "p3").stats.deaths_witnessed).toBeUndefined();
    expect(s.shipStats.deaths_witnessed).toBe(2);

    // Mush death in SICK_BAY: still witnessed by roommate p2, no sanity loss.
    const p2SanityBefore = player(s, "p2").stats.sanity_lost;
    killPlayer(s, player(s, "p0"), "injury");
    expect(player(s, "p2").stats.deaths_witnessed).toBe(2);
    expect(player(s, "p2").stats.sanity_lost).toBe(p2SanityBefore);

    // Traded death: not witnessed.
    player(s, "p3").room = "SICK_BAY";
    killPlayer(s, player(s, "p3"), "traded");
    expect(player(s, "p2").stats.deaths_witnessed).toBe(2);
  });

  it("counts self_heals, bandages_used and ultraheals_used", () => {
    let s = ship();
    player(s, "p1").room = "SICK_BAY";
    player(s, "p2").room = "SICK_BAY";
    give(s, "p1", "b1", "bandage");
    give(s, "p1", "oil1", "alien_oil");

    s = mustApply(s, "p1", { type: "self_heal" });
    s = mustApply(s, "p1", { type: "use_bandage", target: "p2" });
    s = mustApply(s, "p1", { type: "ultraheal", item: "oil1" });

    expect(player(s, "p1").stats.self_heals).toBe(1);
    expect(player(s, "p1").stats.bandages_used).toBe(1);
    expect(player(s, "p1").stats.ultraheals_used).toBe(1);
    expect(s.shipStats.self_heals).toBe(1);
    expect(s.shipStats.bandages_used).toBe(1);
    expect(s.shipStats.ultraheals_used).toBe(1);
  });

  it("counts drugs_dispensed and drugs_taken for both humans and Mush", () => {
    let s = ship();
    s.equipment.SICK_BAY.push({ id: "disp1", type: "DRUG_DISP", broken: false });
    s.drugDispenser = { list: [...DRUG_ITEMS], used: false };
    player(s, "p1").room = "SICK_BAY";
    player(s, "p0").room = "SICK_BAY";
    const drugType = s.drugDispenser.list[0]!;
    s = mustApply(s, "p1", { type: "dispense_drug", equipment: "disp1", drug: drugType });
    expect(player(s, "p1").stats.drugs_dispensed).toBe(1);

    const dispensed = s.items.find((i) => i.type === drugType && i.at.kind === "player" && i.at.id === "p1")!;
    s = mustApply(s, "p1", { type: "consume", item: dispensed.id });
    expect(player(s, "p1").stats.drugs_taken).toBe(1);

    // Mush taking a drug also counts.
    give(s, "p0", "d2", drugType);
    s = mustApply(s, "p0", { type: "consume", item: "d2" });
    expect(player(s, "p0").stats.drugs_taken).toBe(1);
    expect(s.shipStats.drugs_taken).toBe(2);
  });

  it("counts vaccinations_given", () => {
    let s = ship();
    player(s, "p1").room = "SICK_BAY";
    player(s, "p0").room = "SICK_BAY";
    give(s, "p1", "ser1", "anti_mush_serum");
    s = mustApply(s, "p1", { type: "vaccinate", target: "p0" });
    expect(player(s, "p1").stats.vaccinations_given).toBe(1);
    expect(s.shipStats.vaccinations_given).toBe(1);
  });

  it("counts spores_removed from Spore Sucker, Super Soap and Mycologist only when spores are actually removed", () => {
    let s = ship();
    player(s, "p1").room = "SICK_BAY";
    player(s, "p2").room = "SICK_BAY";
    player(s, "p1").skills.push("mycologist");
    player(s, "p1").modifiers.push("mycologist");

    // Clean patient: Mycologist heal removes 0 spores.
    s = mustApply(s, "p1", { type: "heal", target: "p2" });
    expect(player(s, "p1").stats.spores_removed).toBeUndefined();

    // Contaminated patient: Mycologist heal removes 1 spore, credited to Mycologist (p1).
    s.contamination.p2 = 1;
    s = mustApply(s, "p1", { type: "heal", target: "p2" });
    expect(player(s, "p1").stats.spores_removed).toBe(1);
    expect(player(s, "p2").stats.spores_removed).toBeUndefined();

    // Spore Sucker on contaminated p2 (p3 is Chun with Immunity): credited to p2.
    s.contamination.p2 = 1;
    give(s, "p2", "suck1", SPORE_SUCKER_ITEM);
    s = mustApply(s, "p2", { type: "remove_spore", item: "suck1" });
    expect(player(s, "p2").stats.spores_removed).toBe(1);

    // Super Soap shower on contaminated p1: credited to p1.
    const shower = findEquip(s, "SHOWER");
    player(s, "p1").room = shower.room;
    s.contamination.p1 = 1;
    give(s, "p1", "soap1", "super_soap");
    s = mustApply(s, "p1", { type: "shower", equipment: shower.id });
    expect(player(s, "p1").stats.spores_removed).toBe(2);
    expect(s.shipStats.spores_removed).toBe(3);
  });

  it("counts diseases_spread across touch, cycle, encounter and rabies bite only when newly caught", () => {
    const base = noCharacterModifiers(testConfig());
    const s = withoutDrugs(
      createGame(
        makeSeats(4),
        {
          ...base,
          diseases: {
            ...base.diseases,
            allDiseaseStats: base.diseases.allDiseaseStats.map((d) =>
              d.label === "cold_disease" ? { ...d, spreadByDTT: true, cycleSpread: 1, roomSpread: 1 } : d,
            ),
          },
          spaceRabies: {
            ...base.spaceRabies,
            biteChance: 1,
            bite: { ...base.spaceRabies.bite, accuracy: 1, hitRabiesChance: 1 },
          },
        },
        1,
        { p0: "mush" },
      ),
    );

    player(s, "p1").room = "BRIDGE";
    player(s, "p2").room = "BRIDGE";
    player(s, "p3").room = "BRIDGE";
    player(s, "p0").room = "LABORATORY";
    addDisease(s, player(s, "p1"), "cold_disease");

    // Touch spread: p1 -> p2
    spreadByTouch(s, player(s, "p1"), player(s, "p2"));
    expect(player(s, "p1").stats.diseases_spread).toBe(1);
    // Touching again when p2 already has it does not increment.
    spreadByTouch(s, player(s, "p1"), player(s, "p2"));
    expect(player(s, "p1").stats.diseases_spread).toBe(1);

    // Cycle spread: p1 -> p3
    spreadAtCycle(s, player(s, "p1"));
    expect(player(s, "p1").stats.diseases_spread).toBe(2);

    // Encounter spread: p1 -> p0
    spreadOnEncounter(s, player(s, "p1"), player(s, "p0"));
    expect(player(s, "p1").stats.diseases_spread).toBe(3);

    // Rabies bite spread: p2 -> p3
    player(s, "p1").room = "LABORATORY";
    player(s, "p0").room = "LABORATORY";
    addDisease(s, player(s, "p2"), SPACE_RABIES);
    rabiesBite(s, player(s, "p2"));
    expect(player(s, "p2").stats.diseases_spread).toBe(1);
    expect(s.shipStats.diseases_spread).toBe(4);
  });

  it("counts disorders_calmed from Shrink Comfort and Addiction drug", () => {
    let s = ship();
    player(s, "p1").room = "BRIDGE";
    player(s, "p2").room = "BRIDGE";
    player(s, "p1").skills.push("shrink");
    player(s, "p1").modifiers.push("shrink");

    // Comfort without any disorder does not count.
    s = mustApply(s, "p1", { type: "comfort", target: "p2" });
    expect(player(s, "p1").stats.disorders_calmed).toBeUndefined();

    // Comfort with an active disorder credits the Shrink.
    addDisease(s, player(s, "p2"), "depression_disorder");
    s = mustApply(s, "p1", { type: "comfort", target: "p2" });
    expect(player(s, "p1").stats.disorders_calmed).toBe(1);

    // Addiction calmed by taking a drug credits the Addict.
    addDisease(s, player(s, "p3"), "sud_disorder");
    const drugType = DRUG_ITEMS[0]!;
    give(s, "p3", "d1", drugType);
    s = mustApply(s, "p3", { type: "consume", item: "d1" });
    expect(player(s, "p3").stats.disorders_calmed).toBe(1);
    expect(s.shipStats.disorders_calmed).toBe(2);
  });

  it("counts curses_suffered on new curse and refresh", () => {
    const s = ship();
    addCurse(s, player(s, "p1"), "bad_luck_curse");
    expect(player(s, "p1").stats.curses_suffered).toBe(1);
    addCurse(s, player(s, "p1"), "bad_luck_curse");
    expect(player(s, "p1").stats.curses_suffered).toBe(2);
    expect(s.shipStats.curses_suffered).toBe(2);
  });

  it("counts vomits, sneezes, stomach_rumbles and itches when symptoms show", () => {
    const s = ship();
    vomit(s, player(s, "p1"));
    sneeze(s, player(s, "p1"));
    rumble(s, player(s, "p1"));
    itchy(s, player(s, "p1"));
    expect(player(s, "p1").stats.vomits).toBe(1);
    expect(player(s, "p1").stats.sneezes).toBe(1);
    expect(player(s, "p1").stats.stomach_rumbles).toBe(1);
    expect(player(s, "p1").stats.itches).toBe(1);

    // A normal Mush doesn't show symptoms; a Bacteriophilia Mush showing symptoms does.
    vomit(s, player(s, "p0"));
    expect(player(s, "p0").stats.vomits).toBeUndefined();
    player(s, "p0").mushSkills.push("bacterial_contact");
    vomit(s, player(s, "p0"));
    expect(player(s, "p0").stats.vomits).toBe(1);
  });

  it("counts pyromania_compulsions_resisted and pyromania_fires_lit", () => {
    let s = ship({ manualCycles: true });
    addDisease(s, player(s, "p1"), "pyromania_disorder");
    player(s, "p1").compelledCycles = 1;
    s = nextCycle(s);
    expect(player(s, "p1").stats.pyromania_compulsions_resisted).toBe(1);
    expect(player(s, "p1").stats.pyromania_fires_lit).toBeUndefined();

    // Igniting while compelled counts pyromania_fires_lit (and fires_started).
    player(s, "p1").room = "BRIDGE";
    player(s, "p1").compelledCycles = 2;
    player(s, "p1").ap = 4;
    s = mustApply(s, "p1", { type: "ignite" });
    expect(player(s, "p1").stats.pyromania_fires_lit).toBe(1);
    expect(player(s, "p1").stats.fires_started).toBe(1);

    // Normal Pyromaniac skill ignite without compulsion does not count pyromania_fires_lit.
    player(s, "p2").skills.push("pyromane");
    player(s, "p2").room = "LABORATORY";
    player(s, "p2").ap = 4;
    s = mustApply(s, "p2", { type: "ignite" });
    expect(player(s, "p2").stats.fires_started).toBe(1);
    expect(player(s, "p2").stats.pyromania_fires_lit).toBeUndefined();
  });

  it("follows the mind on Transfer, counts in pre-selection and stays hidden until game end", () => {
    // Transfer: p1 self-heals, then swaps minds with p0; p0's body now carries p1's mind and stats.
    let s = ship();
    player(s, "p1").room = "SICK_BAY";
    s = mustApply(s, "p1", { type: "self_heal" });
    expect(player(s, "p1").stats.self_heals).toBe(1);
    // Hidden while playing.
    expect(viewFor(s, "p1").shipStats).toBeNull();
    swapMinds(s, player(s, "p1"), player(s, "p0"));
    expect(player(s, "p0").stats.self_heals).toBe(1);
    expect(player(s, "p1").stats.self_heals).toBeUndefined();
    // Revealed once ended.
    endGame(s, "human", "returned_to_sol");
    const endedView = viewFor(s, "p0");
    expect(endedView.shipStats?.self_heals).toBe(1);
    expect(endedView.crew?.find((c) => c.id === "p0")?.stats.self_heals).toBe(1);

    // Pre-selection counts too.
    let pre = ship();
    pre.preselection = true;
    player(pre, "p1").room = "SICK_BAY";
    pre = mustApply(pre, "p1", { type: "self_heal" });
    expect(player(pre, "p1").stats.self_heals).toBe(1);
    expect(pre.shipStats.self_heals).toBe(1);
  });
});
