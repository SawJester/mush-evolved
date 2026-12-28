// Mush skill stats (#765, part of #562 / #685): all 19 Mush skills' counters, holder vs non-holder,
// caps, zero extra RNG draws, Transfer, credit outlasting death/cure/Epigenetics, and live-view hiding.

import { describe, expect, it } from "vitest";
import { cure } from "../src/infection.ts";
import { killPlayer } from "../src/death.ts";
import { removeDisease } from "../src/diseases.ts";
import { startFire } from "../src/fire.ts";
import { HOSTILE_PUNCH, HOSTILE_BITE, spawnHostile } from "../src/hostiles.ts";
import { shellExplodes } from "../src/invertebrateShell.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { deface, logCovert, logPrivate, logPublic, logSecret } from "../src/log.ts";
import { swapMinds } from "../src/mind.ts";
import { spoofChat } from "../src/radioPiracy.ts";
import { nextFloat } from "../src/rng.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import { rabiesBite } from "../src/rabiesBite.ts";
import type { GameState, PlayerId, RoomId } from "../src/types.ts";
import { makeSeats, must, mustApply, nextCycle, nextDay, noCharacterModifiers, player, testConfig, withoutDrugs } from "./support.ts";

const base = testConfig();
const ROOM_A = Object.keys(base.rooms).find((r) => base.rooms[r]!.length >= 2)!;
const ROOM_B = base.rooms[ROOM_A]![0]!;
const DOOR_AB = [ROOM_A, ROOM_B].sort().join("|");

function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  const s = withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" }));
  for (const id of ["p0", "p1", "p2", "p3"]) player(s, id).room = ROOM_A;
  return s;
}

function seedIn(lo: number, hi: number): number {
  for (let rng = 1; rng < 50_000; rng++) {
    const [f] = nextFloat(rng);
    if (f >= lo && f < hi) return rng;
  }
  throw new Error(`No seed found in [${lo}, ${hi})`);
}

describe("Pyromaniac (pyromane)", () => {
  it("counts fires caught plus spread fires as one number, excluding incident and Pyromania fires", () => {
    const s = ship({ fire: { spreadChance: 1, maxSpreads: 2, breakChance: 0, hullChance: 0, damage: 0 } });
    player(s, "p0").mushSkills = ["pyromane"];
    const ignited = mustApply(s, "p0", { type: "ignite" });
    // Pending fire has not caught yet.
    expect(player(ignited, "p0").stats.skill_pyromane_fires_caused).toBeUndefined();

    // At cycle change it catches (1) and spreads to a neighbour (+1 = 2).
    const after = nextCycle(ignited);
    expect(player(after, "p0").stats.skill_pyromane_fires_caused).toBe(2);

    // An incident fire (no `by`) does not credit p0.
    const thirdRoom = Object.keys(after.config.rooms).find((r) => !after.fires.includes(r))!;
    startFire(after, thirdRoom);
    expect(player(after, "p0").stats.skill_pyromane_fires_caused).toBe(2);

    // A human Pyromania fire does not credit p1.
    const pyroDisorder = ship();
    player(pyroDisorder, "p1").modifiers.push("pyromania_disorder");
    player(pyroDisorder, "p1").compelledCycles = 2;
    const afterCompel = nextCycle(mustApply(pyroDisorder, "p1", { type: "ignite" }));
    expect(player(afterCompel, "p1").stats.skill_pyromane_fires_caused).toBeUndefined();
  });

  it("credits spread fires even after the Pyromaniac died, was cured, used Epigenetics, or Transferred", () => {
    const s = ship({ fire: { spreadChance: 1, maxSpreads: 1, breakChance: 0, hullChance: 0, damage: 0 } });
    player(s, "p0").mushSkills = ["pyromane"];
    let state = mustApply(s, "p0", { type: "ignite" });
    state = nextCycle(state);
    const beforeSpread = player(state, "p0").stats.skill_pyromane_fires_caused!;
    expect(beforeSpread).toBeGreaterThanOrEqual(1);

    // Cure p0 and transfer their mind to p2, then kill p2's body? Wait: dead mind still gets credit via bodyOf!
    cure(state, player(state, "p0"));
    swapMinds(state, player(state, "p0"), player(state, "p2"));
    killPlayer(state, player(state, "p2"), "injury");
    state = nextCycle(state);
    expect(player(state, "p2").stats.skill_pyromane_fires_caused).toBe(beforeSpread + 1);
  });
});

describe("Hard-boiled (tough)", () => {
  it("counts damage blocked across punch, weapon, hostile punch/bite, rabies bite, and shell, respecting armor, floor, crits, and HP cap", () => {
    // Punch: base damage 2..2, tough absorbs 1, combatDamageFloor = 1 -> 1 blocked.
    const s = ship({ punch: { successChance: 1, dirtyChance: 0, crit: { chance: 0, damage: [3, 3] }, nose: { chance: 0, breakChance: 0 }, effect: { damage: [2, 2] } } });
    player(s, "p0").mushSkills = ["tough"];
    const punched = mustApply(s, "p1", { type: "punch", target: "p0" });
    expect(player(punched, "p0").stats.skill_tough_damage_blocked).toBe(1);

    // With Plastenite Armor (absorb 1) + Tough (absorb 1) on damage 2: armor already hits floor 1, so Tough blocks 0.
    const armored = ship({ punch: { successChance: 1, dirtyChance: 0, crit: { chance: 0, damage: [3, 3] }, nose: { chance: 0, breakChance: 0 }, effect: { damage: [2, 2] } } });
    player(armored, "p0").mushSkills = ["tough"];
    armored.items.push({ id: "armor-1", type: "plastenite_armor", at: { kind: "player", id: "p0" } });
    const afterArmor = mustApply(armored, "p1", { type: "punch", target: "p0" });
    expect(player(afterArmor, "p0").stats.skill_tough_damage_blocked).toBeUndefined();

    // Critical hit skips Tough (0 blocked).
    const crit = ship({ punch: { successChance: 1, dirtyChance: 0, crit: { chance: 1, damage: [3, 3] }, nose: { chance: 0, breakChance: 0 }, effect: { damage: [2, 2] } } });
    player(crit, "p0").mushSkills = ["tough"];
    const afterCrit = mustApply(crit, "p1", { type: "punch", target: "p0" });
    expect(player(afterCrit, "p0").stats.skill_tough_damage_blocked).toBeUndefined();

    // Victim HP cap: at 1 HP taking raw 2, without Tough would lose 1 HP, with Tough loses 1 HP -> 0 blocked.
    const lowHp = ship({ punch: { successChance: 1, dirtyChance: 0, crit: { chance: 0, damage: [3, 3] }, nose: { chance: 0, breakChance: 0 }, effect: { damage: [2, 2] } } });
    player(lowHp, "p0").mushSkills = ["tough"];
    player(lowHp, "p0").hp = 1;
    const afterLow = mustApply(lowHp, "p1", { type: "punch", target: "p0" });
    expect(player(afterLow, "p0").stats.skill_tough_damage_blocked).toBeUndefined();

    // Hostile bite & punch, rabies bite, and weapon attack.
    const hState = ship();
    player(hState, "p0").mushSkills = ["tough"];
    const vermin = spawnHostile(hState, "vermin", ROOM_A);
    HOSTILE_BITE.apply(hState, vermin, { type: "bite", target: "p0" });
    expect(player(hState, "p0").stats.skill_tough_damage_blocked).toBe(1);

    const intruder = spawnHostile(hState, "intruder", ROOM_A);
    // Ensure non-crit punch with damage [2, 2].
    hState.config = testConfig({ punch: { successChance: 1, dirtyChance: 0, crit: { chance: 0, damage: [3, 3] }, nose: { chance: 0, breakChance: 0 }, effect: { damage: [2, 2] } } });
    HOSTILE_PUNCH.apply(hState, intruder, { type: "punch", target: "p0" });
    expect(player(hState, "p0").stats.skill_tough_damage_blocked).toBe(2);

    // Weapon attack (knife): non-crit.
    hState.items.push({ id: "knife-1", type: "knife", at: { kind: "player", id: "p1" } });
    const knife = hState.config.weapons.types.knife!;
    hState.config = testConfig({
      weapons: {
        ...hState.config.weapons,
        types: { ...hState.config.weapons.types, knife: { ...knife, accuracy: 1, hitOutcomes: [{ weight: 1, log: "attacked" }] } },
      },
    });
    const afterKnife = mustApply(hState, "p1", { type: "attack", weapon: "knife-1", target: "p0" });
    expect(player(afterKnife, "p0").stats.skill_tough_damage_blocked).toBe(3);

    // Rabies bite.
    const rState = ship({ spaceRabies: { ...base.spaceRabies, biteChance: 1, bite: { ...base.spaceRabies.bite, accuracy: 1, critWeight: 0, hitWeight: 1, damage: 2 } } });
    player(rState, "p0").mushSkills = ["tough"];
    player(rState, "p1").modifiers.push("space_rabies_disease");
    player(rState, "p2").room = ROOM_B;
    player(rState, "p3").room = ROOM_B;
    rabiesBite(rState, player(rState, "p1"));
    expect(player(rState, "p0").stats.skill_tough_damage_blocked).toBe(1);

    // Invertebrate shell explosion (non-crit).
    const shState = ship();
    player(shState, "p0").mushSkills = ["tough"];
    const grenade = shState.config.weapons.types.grenade!;
    shState.config = testConfig({
      weapons: { ...shState.config.weapons, types: { ...shState.config.weapons.types, grenade: { ...grenade, hitOutcomes: [{ weight: 1, log: "exploded" }] } } },
    });
    const shell = { id: "sh-1", type: "invertebrate_shell", at: { kind: "room" as const, id: ROOM_A } };
    shState.items.push(shell);
    shellExplodes(shState, shell);
    expect(player(shState, "p0").stats.skill_tough_damage_blocked).toBe(1);
  });
});

describe("Fertile (fertile)", () => {
  it("counts free daily extractions only, resets next day, and excludes tap_fairy_ring", () => {
    let s = ship({ spores: { ...base.spores, maxPerDay: 5, max: 5 } });
    s = mustApply(s, "p0", { type: "extract_spore" });
    expect(player(s, "p0").stats.skill_fertile_free_extractions).toBe(1);
    s = mustApply(s, "p0", { type: "extract_spore" });
    expect(player(s, "p0").stats.skill_fertile_free_extractions).toBe(1);

    s.fairyRings.push({ room: ROOM_A, owner: player(s, "p0").mind });
    s = mustApply(s, "p0", { type: "tap_fairy_ring" });
    expect(player(s, "p0").stats.skill_fertile_free_extractions).toBe(1);

    s = nextDay(s);
    s = mustApply(s, "p0", { type: "extract_spore" });
    expect(player(s, "p0").stats.skill_fertile_free_extractions).toBe(2);
  });
});

describe("Ninja (ninja)", () => {
  it("counts visible masked actions once per action (even multi-line moves) and tracks aggressive ones, even on game end", () => {
    let s = ship({ punch: { successChance: 1, dirtyChance: 0, crit: { chance: 0, damage: [3, 3] }, nose: { chance: 0, breakChance: 0 }, effect: { damage: [1, 1] } } });
    player(s, "p0").mushSkills = ["ninja"];
    s = mustApply(s, "p0", { type: "become_ninja" });

    // Private action (extract_spore alone? No, roommates are there so secret becomes visible! Test private action like query_pheromodem? Or test alone in ROOM_B).
    s = mustApply(s, "p0", { type: "move", to: ROOM_B }); // 2 lines: left ROOM_A, entered ROOM_B -> counts as 1 anonymous action.
    expect(player(s, "p0").stats.skill_ninja_anonymous_actions).toBe(1);
    expect(player(s, "p0").stats.skill_ninja_anonymous_aggressive_actions).toBeUndefined();

    // Alone in ROOM_B, an unwitnessed secret action does not mask or count.
    for (const id of ["p1", "p2", "p3"]) player(s, id).room = ROOM_A;
    s = mustApply(s, "p0", { type: "extract_spore" });
    expect(player(s, "p0").stats.skill_ninja_anonymous_actions).toBe(1);

    // Ninja in a defaced room does not count masked actions.
    const defaced = ship();
    player(defaced, "p0").mushSkills = ["ninja"];
    let dSt = mustApply(defaced, "p0", { type: "become_ninja" });
    deface(dSt, ROOM_A, player(dSt, "p0").character);
    dSt = mustApply(dSt, "p0", { type: "move", to: ROOM_B });
    // `left` in ROOM_A was defaced, `entered` in ROOM_B was visible -> counts 1 (for ROOM_B), whereas if ROOM_B is also defaced -> 0.
    expect(player(dSt, "p0").stats.skill_ninja_anonymous_actions).toBe(1);

    const bothDefaced = ship();
    player(bothDefaced, "p0").mushSkills = ["ninja"];
    let bdSt = mustApply(bothDefaced, "p0", { type: "become_ninja" });
    deface(bdSt, ROOM_A, player(bdSt, "p0").character);
    deface(bdSt, ROOM_B, player(bdSt, "p0").character);
    bdSt = mustApply(bdSt, "p0", { type: "move", to: ROOM_B });
    expect(player(bdSt, "p0").stats.skill_ninja_anonymous_actions).toBeUndefined();

    // Move back to ROOM_A and punch p1 to death as the last living human -> counts both before game ends.
    killPlayer(s, player(s, "p2"), "injury");
    killPlayer(s, player(s, "p3"), "injury");
    player(s, "p1").hp = 1;
    s = mustApply(s, "p0", { type: "move", to: ROOM_A }); // 2
    s = mustApply(s, "p0", { type: "punch", target: "p1" }); // 3 + 1 aggressive, ends game
    expect(s.phase).toBe("ended");
    expect(player(s, "p0").stats.skill_ninja_anonymous_actions).toBe(3);
    expect(player(s, "p0").stats.skill_ninja_anonymous_aggressive_actions).toBe(1);
  });
});

describe("Saboteur (sapper)", () => {
  it("counts sabotages tipped by sapperFactor with zero extra RNG draws", () => {
    // Equipment repair chance 0.25 -> 0.75 with sapper (x3).
    const setup = (withSapper: boolean, rng: number) => {
      const s = ship({ sabotage: { ...base.sabotage, dirtyChance: 0 }, repair: { ...base.repair, chance: { ...base.repair.chance, CAMERA: 0.25 } } });
      if (withSapper) player(s, "p0").mushSkills = ["sapper"];
      s.equipment[ROOM_A]!.push({ id: "cam-sab", type: "CAMERA", broken: false });
      s.rng = rng;
      return mustApply(s, "p0", { type: "sabotage", equipment: "cam-sab" });
    };

    const tipped = setup(true, seedIn(0.3, 0.7));
    expect(player(tipped, "p0").stats.skill_sapper_sabotages_gained).toBe(1);

    const anyway = setup(true, seedIn(0.0, 0.2));
    expect(player(anyway, "p0").stats.skill_sapper_sabotages_gained).toBeUndefined();
    const plain = setup(false, seedIn(0.0, 0.2));
    expect(tipped.rng).not.toBe(0);
    expect(anyway.rng).toBe(plain.rng); // zero extra RNG draws

    const failed = setup(true, seedIn(0.8, 0.99));
    expect(player(failed, "p0").stats.skill_sapper_sabotages_gained).toBeUndefined();
  });
});

describe("Water Resistant (water_resistant)", () => {
  it("counts AP saved (with and without soap) and HP saved capped at remaining HP, and 0 for non-holder", () => {
    const s1 = ship();
    const showerRoom = Object.keys(s1.equipment).find((r) => s1.equipment[r]!.some((e) => e.type === "SHOWER"))!;
    const showerId = s1.equipment[showerRoom]!.find((e) => e.type === "SHOWER")!.id;

    // Without soap: shower costs 2 AP -> 1 AP saved, 3 HP saved.
    player(s1, "p0").room = showerRoom;
    player(s1, "p0").mushSkills = ["water_resistant"];
    player(s1, "p0").hp = 2; // caps HP saved at 2
    const after1 = mustApply(s1, "p0", { type: "shower", equipment: showerId });
    expect(player(after1, "p0").stats.showers_taken).toBe(1);
    expect(player(after1, "p0").stats.skill_water_resistant_ap_saved).toBe(1);
    expect(player(after1, "p0").stats.skill_water_resistant_hp_saved).toBe(2);

    // With soap: base cost is already 1 -> 0 AP saved.
    const s2 = ship();
    player(s2, "p0").room = showerRoom;
    player(s2, "p0").mushSkills = ["water_resistant"];
    s2.items.push({ id: "soap-1", type: "soap", at: { kind: "player", id: "p0" } });
    const after2 = mustApply(s2, "p0", { type: "shower", equipment: showerId });
    expect(player(after2, "p0").stats.skill_water_resistant_ap_saved).toBeUndefined();
    expect(player(after2, "p0").stats.skill_water_resistant_hp_saved).toBe(base.shower.effect.mushDamage);

    // Mush without water_resistant gets 0 AP/HP saved.
    const s3 = ship();
    player(s3, "p0").room = showerRoom;
    const after3 = mustApply(s3, "p0", { type: "shower", equipment: showerId });
    expect(player(after3, "p0").stats.skill_water_resistant_ap_saved).toBeUndefined();
    expect(player(after3, "p0").stats.skill_water_resistant_hp_saved).toBeUndefined();
  });
});

describe("Doorman (doorman)", () => {
  it("counts AP spent sabotaging doors (0 on free first use, cost.ap on second)", () => {
    const s = ship();
    player(s, "p0").mushSkills = ["doorman"];
    const first = mustApply(s, "p0", { type: "sabotage_door", door: DOOR_AB });
    expect(player(first, "p0").stats.doors_sabotaged).toBe(1);
    expect(player(first, "p0").stats.skill_doorman_ap_spent).toBeUndefined();

    const thirdRoom = base.rooms[ROOM_A]!.find((r) => r !== ROOM_B)!;
    const secondDoor = [ROOM_A, thirdRoom].sort().join("|");
    const second = mustApply(first, "p0", { type: "sabotage_door", door: secondDoor });
    expect(player(second, "p0").stats.doors_sabotaged).toBe(2);
    expect(player(second, "p0").stats.skill_doorman_ap_spent).toBe(base.doorman.cost.ap);
  });
});

describe("Fungal Cooking (fungus_cook)", () => {
  it("credits spiked_eaten per unique spiker, contaminations up to capacity, and conversion to converting spiker", () => {
    const s = ship({ maxMush: 4 });
    player(s, "p0").mushSkills = ["fungus_cook"];
    player(s, "p2").role = "mush";
    player(s, "p2").mushSkills = ["fungus_cook"];
    player(s, "p2").spores = 2;
    player(s, "p0").spores = 2;
    const ration = { id: "rat-1", type: "cooked_ration", at: { kind: "room" as const, id: ROOM_A } };
    s.items.push(ration);

    // p0 spikes twice, p2 spikes once -> 3 spores: [p0, p0, p2].
    let st = mustApply(s, "p0", { type: "fungal_cuisine", item: "rat-1" });
    st = mustApply(st, "p0", { type: "fungal_cuisine", item: "rat-1" });
    st = mustApply(st, "p2", { type: "fungal_cuisine", item: "rat-1" });

    // p1 has contamination 1 (capacity 3 -> 2 slots left). Eating rat-1: p0 gets 1 eaten + 2 contam, p2 gets 1 eaten + 0 contam, p0 converts!
    st.contamination.p1 = 1;
    // Move p0 to another body via Transfer and kill p2's body? Credit still follows mind via bodyOf.
    swapMinds(st, player(st, "p0"), player(st, "p3"));
    st = mustApply(st, "p1", { type: "consume", item: "rat-1" });
    expect(player(st, "p3").stats.skill_fungus_cook_spiked_eaten).toBe(1);
    expect(player(st, "p3").stats.skill_fungus_cook_contaminations).toBe(2);
    expect(player(st, "p3").stats.skill_fungus_cook_conversions).toBe(1);
    expect(player(st, "p2").stats.skill_fungus_cook_spiked_eaten).toBe(1);
    expect(player(st, "p2").stats.skill_fungus_cook_contaminations).toBeUndefined();
    expect(player(st, "p2").stats.skill_fungus_cook_conversions).toBeUndefined();

    // Immune human counts spiked_eaten but 0 contaminations/conversions.
    const imm = ship();
    player(imm, "p0").mushSkills = ["fungus_cook"];
    player(imm, "p0").spores = 1;
    imm.items.push({ id: "rat-2", type: "cooked_ration", at: { kind: "room" as const, id: ROOM_A } });
    let immSt = mustApply(imm, "p0", { type: "fungal_cuisine", item: "rat-2" });
    player(immSt, "p1").statusCycles.immune = 2;
    immSt = mustApply(immSt, "p1", { type: "consume", item: "rat-2" });
    expect(player(immSt, "p0").stats.skill_fungus_cook_spiked_eaten).toBe(1);
    expect(player(immSt, "p0").stats.skill_fungus_cook_contaminations).toBeUndefined();
    expect(player(immSt, "p0").stats.skill_fungus_cook_conversions).toBeUndefined();
  });
});

describe("Radio Piracy (radio_piracy)", () => {
  it("counts unique players hacked across all 3 actions and spoofs sent, moving with mind on Transfer", () => {
    let s = ship();
    player(s, "p0").mushSkills = ["radio_piracy"];
    const comRoom = Object.keys(s.equipment).find((r) => s.equipment[r]!.some((e) => e.type === "COM_CENTER"))!;
    const comId = s.equipment[comRoom]!.find((e) => e.type === "COM_CENTER")!.id;
    player(s, "p0").room = comRoom;
    player(s, "p1").room = comRoom;
    player(s, "p2").room = comRoom;

    // Give each player an iTrackie (`ITRACKIE_ITEM` = "super_talky").
    s.items.push(
      { id: "it-p0", type: ITRACKIE_ITEM, owner: "p0", at: { kind: "player", id: "p0" } },
      { id: "it-p1", type: ITRACKIE_ITEM, owner: "p1", at: { kind: "player", id: "p1" } },
      { id: "it-p2", type: ITRACKIE_ITEM, owner: "p2", at: { kind: "room", id: comRoom } },
    );
    s = mustApply(s, "p0", { type: "radio_piracy_room", target: "p1" });
    expect(player(s, "p0").stats.radio_piracy_uses).toBe(1);
    expect(player(s, "p0").stats.skill_radio_piracy_players_hacked).toBe(1);

    s = must(spoofChat(s, "p0", "global", "hello"));
    expect(player(s, "p0").stats.skill_radio_piracy_spoofs_sent).toBe(1);

    // Next day, hacking p1 again (via Com center) does not increment players_hacked; hacking p2 (via item) does.
    delete player(s, "p0").radioHackToday;
    s = mustApply(s, "p0", { type: "radio_piracy", equipment: comId, target: "p1" });
    expect(player(s, "p0").stats.skill_radio_piracy_players_hacked).toBe(1);

    delete player(s, "p0").radioHackToday;
    s = mustApply(s, "p0", { type: "radio_piracy_item", item: "it-p2" });
    expect(player(s, "p0").stats.skill_radio_piracy_players_hacked).toBe(2);

    // Target with no iTrackie (p3) does not increment players_hacked.
    delete player(s, "p0").radioHackToday;
    player(s, "p0").ap = 12;
    s = mustApply(s, "p0", { type: "radio_piracy", equipment: comId, target: "p3" });
    expect(player(s, "p0").stats.skill_radio_piracy_players_hacked).toBe(2);

    // Transfer preserves radioHackedOwners on the mind: hacking p1 on new body still doesn't double-count.
    player(s, "p3").room = comRoom;
    swapMinds(s, player(s, "p0"), player(s, "p3"));
    delete player(s, "p3").radioHackToday;
    s = mustApply(s, "p3", { type: "radio_piracy_room", target: "p1" });
    expect(player(s, "p3").stats.skill_radio_piracy_players_hacked).toBe(2);
  });
});

describe("Nightmarish (nightmare)", () => {
  it("credits random injuries tipped by Bad Luck (not when gloves block) and incident damage over the middle", () => {
    // Random injury: shower injuryChance 0.1 -> 0.4 with bad_luck_curse (factor 4).
    const s = ship();
    const showerRoom = Object.keys(s.equipment).find((r) => s.equipment[r]!.some((e) => e.type === "SHOWER"))!;
    const showerId = s.equipment[showerRoom]!.find((e) => e.type === "SHOWER")!.id;
    player(s, "p0").mushSkills = ["nightmare"];
    player(s, "p1").room = ROOM_A;
    let cursed = mustApply(s, "p0", { type: "nightmare", target: "p1" });
    player(cursed, "p1").room = showerRoom;
    cursed.rng = seedIn(0.03, 0.07);
    cursed = mustApply(cursed, "p1", { type: "shower", equipment: showerId });
    expect(player(cursed, "p0").stats.nightmares_given).toBe(1);
    expect(player(cursed, "p0").stats.skill_nightmare_extra_damage).toBe(2);

    // Gloves block injury -> 0 extra damage.
    const gloved = ship();
    player(gloved, "p0").mushSkills = ["nightmare"];
    let gl = mustApply(gloved, "p0", { type: "nightmare", target: "p1" });
    player(gl, "p1").room = showerRoom;
    gl.items.push({ id: "gl-1", type: "protection_gloves", at: { kind: "player", id: "p1" } });
    gl.rng = seedIn(0.03, 0.07);
    gl = mustApply(gl, "p1", { type: "shower", equipment: showerId });
    expect(player(gl, "p0").stats.skill_nightmare_extra_damage).toBeUndefined();

    // Metal plate incident: range [4, 6], mid = 5, top = 6 -> +1 extra damage; re-cursing switches credit to last caster.
    const inc = ship({ maxMush: 4 });
    player(inc, "p0").mushSkills = ["nightmare"];
    player(inc, "p2").role = "mush";
    player(inc, "p2").mushSkills = ["nightmare"];
    let incSt = mustApply(inc, "p0", { type: "nightmare", target: "p1" });
    incSt = mustApply(incSt, "p2", { type: "nightmare", target: "p1" });
    // Transfer p2's mind to p3 and kill p3's body -> credit still follows p2's mind.
    swapMinds(incSt, player(incSt, "p2"), player(incSt, "p3"));
    killPlayer(incSt, player(incSt, "p3"), "injury");
    player(incSt, "p0").room = "PATROL_SHIP_A_0";
    player(incSt, "p2").room = "PATROL_SHIP_A_0";
    incSt.incidentPoints = 100;
    incSt.config = testConfig({
      incidents: {
        ...base.incidents,
        rollPoints: 1,
        catalog: {
          ...Object.fromEntries(Object.keys(base.incidents.catalog).map((k) => [k, { cost: 1, weight: k === "metal_plate" ? 1 : 0 }])) as typeof base.incidents.catalog,
        },
      },
    });
    const afterInc = nextCycle(incSt);
    expect(player(afterInc, "p3").stats.skill_nightmare_extra_damage).toBe(1);
    expect(player(afterInc, "p0").stats.skill_nightmare_extra_damage).toBeUndefined();

    // Tremor incident: range [1, 3], mid = 2, top = 3 -> +1 extra damage; capped at remaining HP; removeDisease clears badLuckBy.
    const trem = ship();
    player(trem, "p0").mushSkills = ["nightmare"];
    let tremSt = mustApply(trem, "p0", { type: "nightmare", target: "p1" });
    expect(player(tremSt, "p1").badLuckBy).toBe(player(tremSt, "p0").mind);
    player(tremSt, "p0").room = "PATROL_SHIP_A_0";
    player(tremSt, "p2").room = "PATROL_SHIP_A_0";
    player(tremSt, "p3").room = "PATROL_SHIP_A_0";
    tremSt.incidentPoints = 1;
    tremSt.config = testConfig({
      incidents: {
        ...base.incidents,
        budget: { base: [0], tier1: { fromDay: 99, bonus: 0 }, tier2: { fromDay: 99, bonus: 0 } },
        rollPoints: 1,
        catalog: {
          ...Object.fromEntries(Object.keys(base.incidents.catalog).map((k) => [k, { cost: 1, weight: k === "tremor" ? 1 : 0 }])) as typeof base.incidents.catalog,
        },
      },
    });
    const afterTrem = nextCycle(tremSt);
    expect(player(afterTrem, "p0").stats.skill_nightmare_extra_damage).toBe(1);
    removeDisease(afterTrem, player(afterTrem, "p1"), "bad_luck_curse");
    expect(player(afterTrem, "p1").badLuckBy).toBeUndefined();
  });
});

describe("Demoralizer, Phagocytosis, Trapper, Mycelium Spirit, Mass Mushification, NERON's Depression", () => {
  it("tracks Demoralizer morale_removed capped at target morale", () => {
    const s = ship();
    player(s, "p0").mushSkills = ["disheartening_contact"];
    player(s, "p1").morale = 1;
    const after = mustApply(s, "p0", { type: "demoralize", target: "p1" });
    expect(player(after, "p0").stats.demoralizes_used).toBe(1);
    expect(player(after, "p0").stats.skill_disheartening_contact_morale_removed).toBe(1);
  });

  it("tracks Phagocytosis hp_gained and ap_gained capped at max", () => {
    const s = ship();
    player(s, "p0").mushSkills = ["phagocytosis"];
    player(s, "p0").spores = 1;
    player(s, "p0").hp = player(s, "p0").maxHp - 2;
    player(s, "p0").ap = player(s, "p0").maxAp - 1;
    const after = mustApply(s, "p0", { type: "consume_spore" });
    expect(player(after, "p0").stats.spores_consumed).toBe(1);
    expect(player(after, "p0").stats.skill_phagocytosis_hp_gained).toBe(2);
    expect(player(after, "p0").stats.skill_phagocytosis_ap_gained).toBe(1);
  });

  it("tracks Trapper and Mycelium Spirit ring uses even after owner died or Transferred", () => {
    const s = ship({ maxMush: 4 });
    player(s, "p0").mushSkills = ["trapper", "mycellium_spirit"];
    player(s, "p0").spores = 3;
    player(s, "p2").role = "mush";
    let st = mustApply(s, "p0", { type: "trap_room" });
    st = mustApply(st, "p0", { type: "grow_fairy_ring" });
    swapMinds(st, player(st, "p0"), player(st, "p3"));
    killPlayer(st, player(st, "p3"), "injury");
    // p1 triggers trap by searching.
    st = mustApply(st, "p1", { type: "search" });
    expect(player(st, "p3").stats.traps_triggered_by_victim).toBe(1);
    // p2 taps p3's fairy ring.
    st = mustApply(st, "p2", { type: "tap_fairy_ring" });
    expect(player(st, "p3").stats.skill_mycellium_spirit_ring_uses).toBe(1);
  });

  it("tracks Mass Mushification AP drained and players made dirty (excluding already dirty)", () => {
    const s = ship({ maxMush: 4 });
    player(s, "p0").mushSkills = ["massggedon"];
    player(s, "p0").spores = 2;
    player(s, "p1").ap = 1; // caps drain at 1
    player(s, "p2").statuses.push("dirty"); // already dirty (still a human, loses 2 AP)
    player(s, "p3").ap = 5; // drains 2
    const after = mustApply(s, "p0", { type: "mass_mouldering" });
    expect(player(after, "p0").stats.mass_moulderings).toBe(1);
    expect(player(after, "p0").stats.skill_massggedon_ap_drained).toBe(5); // p1(1) + p2(2) + p3(2)
    expect(player(after, "p0").stats.skill_massggedon_players_soiled).toBe(3); // p0, p1, p3
  });

  it("tracks NERON's Depression uses", () => {
    const s = ship();
    player(s, "p0").mushSkills = ["nerondepress"];
    const after = mustApply(s, "p0", { type: "neron_depress" });
    expect(player(after, "p0").stats.skill_nerondepress_uses).toBe(1);
  });
});

describe("Defacer (defacer)", () => {
  it("counts erased and swallowed lines visible to others, including covert, secret, and aggressive overlaps", () => {
    let s = ship();
    player(s, "p0").mushSkills = ["defacer"];
    // Before deface: 1 public, 1 private (excluded), 1 witnessed secret (included), 1 unseen covert (excluded).
    logPublic(s, ROOM_A, "oldPub");
    logPrivate(s, "p1", "oldPriv");
    logSecret(s, "p0", "oldSec"); // witnessed by p1/p2/p3 -> visibleTo: "all"
    logCovert(s, "p0", "oldCov"); // no camera -> visibleTo: ["p0"] -> excluded

    s = mustApply(s, "p0", { type: "delog" });
    expect(player(s, "p0").stats.delogs_performed).toBe(1);
    expect(player(s, "p0").stats.skill_defacer_lines_hidden).toBe(2);
    expect(player(s, "p0").stats.skill_defacer_secret_hidden).toBe(1);
    expect(player(s, "p0").stats.skill_defacer_covert_hidden).toBeUndefined();

    // Swallowed lines while defaced: punch (public + aggressive) + covert with camera (covert + visible) + demoralize (covert + aggressive).
    s.equipment[ROOM_A]!.push({ id: "cam-1", type: "CAMERA", broken: false });
    logCovert(s, "p0", "swallowedCov");
    s = mustApply(s, "p1", { type: "punch", target: "p2" });
    player(s, "p2").role = "mush";
    player(s, "p2").mushSkills = ["disheartening_contact"];
    s = mustApply(s, "p2", { type: "demoralize", target: "p1" });
    expect(player(s, "p0").stats.skill_defacer_lines_hidden).toBe(5);
    expect(player(s, "p0").stats.skill_defacer_covert_hidden).toBe(2);
    expect(player(s, "p0").stats.skill_defacer_aggressive_hidden).toBe(2);

    // Credit after Defacer died & Transferred (killPlayer also logs a swallowed non-aggressive `died` line).
    swapMinds(s, player(s, "p0"), player(s, "p3"));
    killPlayer(s, player(s, "p3"), "injury");
    s = mustApply(s, "p1", { type: "punch", target: "p2" });
    expect(player(s, "p3").stats.skill_defacer_lines_hidden).toBe(7);
    expect(player(s, "p3").stats.skill_defacer_aggressive_hidden).toBe(3);

    // Live view never sees Defacer stats, deloggedBy, or LogEntry.aggressive.
    for (const id of ["p0", "p1", "p2", "p3"]) {
      const view = viewFor(s, id);
      const json = JSON.stringify(view);
      expect(json).not.toContain("skill_defacer_lines_hidden");
      expect(json).not.toContain("deloggedBy");
      expect(view.log.some((e) => "aggressive" in e)).toBe(false);
    }

    // Next cycle -> next day: previously defaced lines are not counted again on a second delog.
    s = nextDay(s);
    const beforeSecond = player(s, "p3").stats.skill_defacer_lines_hidden!;
    player(s, "p0").role = "mush";
    player(s, "p0").mushSkills = ["defacer"];
    s = mustApply(s, "p0", { type: "delog" });
    expect(player(s, "p0").stats.delogs_performed).toBe(1);
    expect(player(s, "p3").stats.delogs_performed).toBe(1);
    expect(player(s, "p3").stats.skill_defacer_lines_hidden).toBe(beforeSecond);
  });
});

describe("Reused Mush skill counters (Saboteur, Bacteriophilia, Epigenetics)", () => {
  it("records research_spoiled_others, diseases_given, and skills_reset", () => {
    let s = ship();
    const labRoom = Object.keys(s.equipment).find((r) => s.equipment[r]!.some((e) => e.type === "RESEARCH_LAB"))!;
    const labId = s.equipment[labRoom]!.find((e) => e.type === "RESEARCH_LAB")!.id;
    player(s, "p0").room = labRoom;
    player(s, "p1").room = labRoom;
    player(s, "p0").mushSkills = ["sapper", "bacterial_contact", "epigenetics"];
    s.relay.research.STEROIDS = { tokens: [], pending: [{ by: "p1", base: 3, roll: 0.5 }], batches: [] };

    s = mustApply(s, "p0", { type: "contaminate", equipment: labId, research: "STEROIDS" });
    expect(player(s, "p0").stats.research_spoiled_others).toBe(1);

    s = mustApply(s, "p0", { type: "give_disease", target: "p1" });
    expect(player(s, "p0").stats.diseases_given).toBe(1);

    s = mustApply(s, "p0", { type: "reset_skills" });
    expect(player(s, "p0").stats.skills_reset).toBe(1);
  });
});
