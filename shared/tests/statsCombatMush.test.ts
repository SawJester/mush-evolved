// Wiring tests for the v2 combat, security, Persecutor and Mush stats (#758, part of #562).

import { describe, expect, it } from "vitest";
import { doorsOf } from "../src/doors.ts";
import { spawnHostile } from "../src/hostiles.ts";
import { HACKER_KIT_ITEM, PHEROMODEM_ITEM } from "../src/itemIds.ts";
import { swapMinds } from "../src/mind.ts";
import { RESEARCH_IDS } from "../src/research.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { endGame } from "../src/victory.ts";
import type { GameState, ItemState, RoomId } from "../src/types.ts";
import { makeSeats, mustApply, noCharacterModifiers, player, testConfig, withoutDrugs } from "./support.ts";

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
    if (eq) return { room: room as RoomId, id: eq.id };
  }
  throw new Error(`No equipment of type ${type}`);
}

describe("Combat, Hostiles, Security & Persecutor stats (v2)", () => {
  it("counts punches_thrown, punches_landed, and damage_dealt_to_humans / mush / hostiles", () => {
    // Miss: punches_thrown only
    let sMiss = ship({ punch: { successChance: 0 } });
    player(sMiss, "p1").room = "lab";
    player(sMiss, "p0").room = "lab";
    sMiss = mustApply(sMiss, "p1", { type: "punch", target: "p0" });
    expect(player(sMiss, "p1").stats.punches_thrown).toBe(1);
    expect(player(sMiss, "p1").stats.punches_landed).toBeUndefined();
    expect(sMiss.shipStats.punches_thrown).toBe(1);

    // Hit Mush, hit human, hit hostile
    let s = ship({ punch: { successChance: 1, crit: { chance: 0, damage: [2, 3] }, nose: { chance: 0 }, effect: { damage: [2, 2] } } });
    player(s, "p1").room = "lab";
    player(s, "p0").room = "lab";
    player(s, "p2").room = "lab";
    player(s, "p1").ap = 12;

    // Punch Mush (p0)
    s = mustApply(s, "p1", { type: "punch", target: "p0" });
    expect(player(s, "p1").stats.punches_thrown).toBe(1);
    expect(player(s, "p1").stats.punches_landed).toBe(1);
    expect(player(s, "p1").stats.damage_dealt_to_mush).toBe(2);
    expect(player(s, "p1").stats.damage_dealt_to_humans).toBeUndefined();
    expect(s.shipStats.damage_dealt_to_mush).toBe(2);

    // Punch human (p2)
    s = mustApply(s, "p1", { type: "punch", target: "p2" });
    expect(player(s, "p1").stats.punches_thrown).toBe(2);
    expect(player(s, "p1").stats.punches_landed).toBe(2);
    expect(player(s, "p1").stats.damage_dealt_to_humans).toBe(2);
    expect(s.shipStats.damage_dealt_to_humans).toBe(2);
    expect(player(s, "p1").stats.damage_dealt_to_crew).toBe(4);

    // Punch hostile (clamped at remaining HP = 1)
    const hostile = spawnHostile(s, "vermin", "lab");
    hostile.hp = 1;
    s = mustApply(s, "p1", { type: "punch", target: hostile.id });
    expect(player(s, "p1").stats.punches_thrown).toBe(3);
    expect(player(s, "p1").stats.punches_landed).toBe(3);
    expect(player(s, "p1").stats.damage_dealt_to_hostiles).toBe(1);
    expect(s.shipStats.damage_dealt_to_hostiles).toBe(1);
  });

  it("counts weapon_attacks and weapon_hits on hit and miss", () => {
    // Miss
    let sMiss = ship({ weapons: { types: { blaster: { accuracy: 0 } } } });
    const room = player(sMiss, "p1").room;
    player(sMiss, "p2").room = room;
    give(sMiss, "p1", "w1", "blaster", { charges: 3 });
    sMiss = mustApply(sMiss, "p1", { type: "attack", weapon: "w1", target: "p2" });
    expect(player(sMiss, "p1").stats.weapon_attacks).toBe(1);
    expect(player(sMiss, "p1").stats.weapon_hits).toBeUndefined();
    expect(sMiss.shipStats.weapon_attacks).toBe(1);

    // Hit
    let sHit = ship({ weapons: { types: { blaster: { accuracy: 1 } } } });
    const room2 = player(sHit, "p1").room;
    player(sHit, "p2").room = room2;
    give(sHit, "p1", "w1", "blaster", { charges: 3 });
    sHit = mustApply(sHit, "p1", { type: "attack", weapon: "w1", target: "p2" });
    expect(player(sHit, "p1").stats.weapon_attacks).toBe(1);
    expect(player(sHit, "p1").stats.weapon_hits).toBe(1);
    expect(sHit.shipStats.weapon_hits).toBe(1);
  });

  it("counts interrogations, guards_started, protects_used, ceasefires_called, and anathemata_cast", () => {
    let s = ship();
    player(s, "p1").room = "lab";
    player(s, "p2").room = "lab";
    player(s, "p1").ap = 12;
    player(s, "p1").skills.push("torturer", "bodyguard", "diplomacy", "juge");

    s = mustApply(s, "p1", { type: "interrogate", target: "p2" });
    expect(player(s, "p1").stats.interrogations).toBe(1);
    expect(player(s, "p1").stats.damage_dealt_to_humans).toBe(s.config.interrogate.damage);

    s = mustApply(s, "p1", { type: "guard" });
    expect(player(s, "p1").stats.guards_started).toBe(1);

    s = mustApply(s, "p1", { type: "protect", target: "p2" });
    expect(player(s, "p1").stats.protects_used).toBe(1);

    s = mustApply(s, "p1", { type: "anathema", target: "p2" });
    expect(player(s, "p1").stats.anathemata_cast).toBe(1);
    expect(s.shipStats.anathemata_cast).toBe(1);

    s = mustApply(s, "p1", { type: "ceasefire" });
    expect(player(s, "p1").stats.ceasefires_called).toBe(1);
    expect(s.shipStats.ceasefires_called).toBe(1);
  });

  it("counts crew_thrown_out for crewmates only, not hostile NPCs", () => {
    let s = ship();
    const room = player(s, "p1").room;
    player(s, "p2").room = room;
    player(s, "p1").ap = 12;
    player(s, "p1").skills.push("wrestler");
    const to = s.config.rooms[room]![0]!;
    const hostile = spawnHostile(s, "vermin", room);

    // Throwing out a hostile does not count as crew_thrown_out
    s = mustApply(s, "p1", { type: "throw_out", target: hostile.id, to });
    expect(player(s, "p1").stats.crew_thrown_out).toBeUndefined();

    // Throwing out a crewmate counts
    s = mustApply(s, "p1", { type: "throw_out", target: "p2", to });
    expect(player(s, "p1").stats.crew_thrown_out).toBe(1);
    expect(s.shipStats.crew_thrown_out).toBe(1);
  });

  it("counts snoops_performed and hacks_performed (success only)", () => {
    let s = ship({ hack: { successChance: 0 } });
    const storage = s.config.snoop.rooms[0]!;
    player(s, "p1").room = storage;
    player(s, "p1").skills.push("metaliciste");
    s = mustApply(s, "p1", { type: "snoop" });
    expect(player(s, "p1").stats.snoops_performed).toBe(1);
    expect(s.shipStats.snoops_performed).toBe(1);

    // Failed hack does not count
    const com = findEquip(s, "COM_CENTER");
    player(s, "p1").room = com.room;
    player(s, "p1").ap = 12;
    s.titles.comms_officer = "p2";
    give(s, "p1", "hk1", HACKER_KIT_ITEM);
    s = mustApply(s, "p1", { type: "hack", equipment: com.id });
    expect(player(s, "p1").stats.hacks_performed).toBeUndefined();

    // Succeeded hack counts
    let s2 = ship({ hack: { successChance: 1 } });
    const com2 = findEquip(s2, "COM_CENTER");
    player(s2, "p1").room = com2.room;
    player(s2, "p1").ap = 12;
    s2.titles.comms_officer = "p2";
    give(s2, "p1", "hk2", HACKER_KIT_ITEM);
    s2 = mustApply(s2, "p1", { type: "hack", equipment: com2.id });
    expect(player(s2, "p1").stats.hacks_performed).toBe(1);
    expect(s2.shipStats.hacks_performed).toBe(1);
  });

  it("counts radio_piracy_uses (terminal and in-room) and delogs_performed", () => {
    let s = ship();
    const com = findEquip(s, "COM_CENTER");
    player(s, "p0").room = com.room;
    player(s, "p1").room = com.room;
    player(s, "p0").ap = 12;
    player(s, "p0").mushSkills.push("radio_piracy", "defacer");

    // Com center hack
    s = mustApply(s, "p0", { type: "radio_piracy", equipment: com.id, target: "p1" });
    expect(player(s, "p0").stats.radio_piracy_uses).toBe(1);

    // Reset daily cap and test in-room hack
    player(s, "p0").radioHackToday = false;
    s = mustApply(s, "p0", { type: "radio_piracy_room", target: "p1" });
    expect(player(s, "p0").stats.radio_piracy_uses).toBe(2);
    expect(s.shipStats.radio_piracy_uses).toBe(2);

    // Delog
    s = mustApply(s, "p0", { type: "delog" });
    expect(player(s, "p0").stats.delogs_performed).toBe(1);
    expect(s.shipStats.delogs_performed).toBe(1);
  });
});

describe("Mush stats (v2)", () => {
  it("counts spores_consumed, items_spiked, direct_contaminations, and doors_sabotaged", () => {
    let s = ship();
    const room = player(s, "p0").room;
    player(s, "p1").room = room;
    player(s, "p0").ap = 12;
    player(s, "p0").spores = 3;
    player(s, "p0").mushSkills.push("phagocytosis", "fungus_cook", "doorman");
    give(s, "p0", "r1", "cooked_ration");

    s = mustApply(s, "p0", { type: "consume_spore" });
    expect(player(s, "p0").stats.spores_consumed).toBe(1);

    s = mustApply(s, "p0", { type: "fungal_cuisine", item: "r1" });
    expect(player(s, "p0").stats.items_spiked).toBe(1);

    s = mustApply(s, "p0", { type: "spike", target: "p1" });
    expect(player(s, "p0").stats.direct_contaminations).toBe(1);

    const door = doorsOf(s, room).find((d) => !d.broken)!;
    s = mustApply(s, "p0", { type: "sabotage_door", door: door.id });
    expect(player(s, "p0").stats.doors_sabotaged).toBe(1);
    expect(s.shipStats.doors_sabotaged).toBe(1);
  });

  it("counts research_spoiled for own spoil and research_spoiled_others for Saboteur contaminate separately", () => {
    let s = ship();
    const lab = findEquip(s, "RESEARCH_LAB");
    player(s, "p0").room = lab.room;
    player(s, "p1").room = lab.room;
    player(s, "p0").ap = 12;
    player(s, "p1").ap = 12;
    player(s, "p0").mushSkills.push("sapper");

    const research = RESEARCH_IDS[0]!;
    // Mush spoils own sample
    s = mustApply(s, "p0", { type: "spoil_research", equipment: lab.id, research });
    expect(player(s, "p0").stats.research_spoiled).toBe(1);
    expect(player(s, "p0").stats.research_spoiled_others).toBeUndefined();

    // Human adds a clean pending sample, then Saboteur contaminates it
    s = mustApply(s, "p1", { type: "research", equipment: lab.id, research });
    s = mustApply(s, "p0", { type: "contaminate", equipment: lab.id, research });
    expect(player(s, "p0").stats.research_spoiled_others).toBe(1);
    expect(s.shipStats.research_spoiled_others).toBe(1);

    // Contaminating again when no clean sample remains does not increment
    s = mustApply(s, "p0", { type: "contaminate", equipment: lab.id, research });
    expect(player(s, "p0").stats.research_spoiled_others).toBe(1);
  });

  it("counts diseases_given (only when caught), nightmares_given, and demoralizes_used", () => {
    let s = ship();
    player(s, "p0").room = "lab";
    player(s, "p1").room = "lab";
    player(s, "p0").ap = 12;
    player(s, "p0").mushSkills.push("bacterial_contact", "nightmare", "disheartening_contact");

    s = mustApply(s, "p0", { type: "give_disease", target: "p1" });
    expect(player(s, "p0").stats.diseases_given).toBe(1);

    // When target already has all diseases, give_disease does not increment
    player(s, "p1").modifiers = [...s.config.diseases.mushSkillDiseases];
    s = mustApply(s, "p0", { type: "give_disease", target: "p1" });
    expect(player(s, "p0").stats.diseases_given).toBe(1);

    s = mustApply(s, "p0", { type: "nightmare", target: "p1" });
    expect(player(s, "p0").stats.nightmares_given).toBe(1);

    s = mustApply(s, "p0", { type: "demoralize", target: "p1" });
    expect(player(s, "p0").stats.demoralizes_used).toBe(1);
    expect(s.shipStats.demoralizes_used).toBe(1);
  });

  it("counts green_jelly_made, mass_moulderings, fairy_rings_grown, fairy_rings_tapped, and pheromodem_queries", () => {
    let s = ship();
    const lab = findEquip(s, "RESEARCH_LAB");
    player(s, "p0").room = lab.room;
    player(s, "p0").ap = 12;
    player(s, "p0").spores = 4;
    player(s, "p0").mushSkills.push("electro_slime", "massggedon", "mycellium_spirit");
    give(s, "p0", "pm1", PHEROMODEM_ITEM);

    s = mustApply(s, "p0", { type: "green_jelly", equipment: lab.id });
    expect(player(s, "p0").stats.green_jelly_made).toBe(1);

    s = mustApply(s, "p0", { type: "mass_mouldering" });
    expect(player(s, "p0").stats.mass_moulderings).toBe(1);

    s = mustApply(s, "p0", { type: "grow_fairy_ring" });
    expect(player(s, "p0").stats.fairy_rings_grown).toBe(1);

    s = mustApply(s, "p0", { type: "tap_fairy_ring" });
    expect(player(s, "p0").stats.fairy_rings_tapped).toBe(1);

    s = mustApply(s, "p0", { type: "query_pheromodem", item: "pm1" });
    expect(player(s, "p0").stats.pheromodem_queries).toBe(1);
    expect(s.shipStats.pheromodem_queries).toBe(1);
  });

  it("counts rooms_trapped and traps_triggered_by_victim (humans only, credited to trapper's mind across Transfer)", () => {
    let s = ship();
    player(s, "p0").room = "lab";
    player(s, "p1").room = "lab";
    player(s, "p2").room = "lab";
    player(s, "p0").ap = 12;
    player(s, "p0").spores = 2;
    player(s, "p0").mushSkills.push("trapper");

    // Trap 1: triggered by Mush (p0) -> does NOT count traps_triggered_by_victim
    s = mustApply(s, "p0", { type: "trap_room" });
    expect(player(s, "p0").stats.rooms_trapped).toBe(1);
    s = mustApply(s, "p0", { type: "search" });
    expect(player(s, "p0").stats.traps_triggered_by_victim).toBeUndefined();

    // Trap 2: p0 traps, then minds swap with p2, then human p1 triggers the trap -> credited to p0's mind (now in p2)
    s = mustApply(s, "p0", { type: "trap_room" });
    expect(player(s, "p0").stats.rooms_trapped).toBe(2);
    swapMinds(s, player(s, "p0"), player(s, "p2"));
    s = mustApply(s, "p1", { type: "search" });
    expect(player(s, "p2").stats.traps_triggered_by_victim).toBe(1);
    expect(player(s, "p0").stats.traps_triggered_by_victim).toBeUndefined();
    expect(s.shipStats.traps_triggered_by_victim).toBe(1);
  });

  it("counts body_transfers on the Mush mind (which moves into the victim's body)", () => {
    let s = ship();
    player(s, "p0").room = "lab";
    player(s, "p1").room = "lab";
    player(s, "p0").mushSkills.push("transfert");
    s.contamination.p1 = 1;

    s = mustApply(s, "p0", { type: "body_transfer", target: "p1" });
    // Mush's mind is now in body p1; victim's mind is in body p0.
    expect(player(s, "p1").stats.body_transfers).toBe(1);
    expect(player(s, "p0").stats.body_transfers).toBeUndefined();
    expect(s.shipStats.body_transfers).toBe(1);
  });

  it("counts ninja_dodges on masked room lines and nimble_uses on public room lines turned secret", () => {
    let s = ship();
    player(s, "p0").room = "lab";
    player(s, "p0").ap = 12;
    player(s, "p0").mushSkills.push("ninja", "nimble_fingers");

    // Becoming ninja is private: does not count as ninja_dodges
    s = mustApply(s, "p0", { type: "become_ninja" });
    expect(player(s, "p0").stats.ninja_dodges).toBeUndefined();

    // Guarding writes a public room line naming the actor -> masked as "Someone" -> 1 ninja_dodges
    s = mustApply(s, "p0", { type: "guard" });
    expect(player(s, "p0").stats.ninja_dodges).toBe(1);
    expect(s.shipStats.ninja_dodges).toBe(1);

    // Entering nimble is private: does not count as nimble_uses
    s = mustApply(s, "p0", { type: "become_normal" });
    s = mustApply(s, "p0", { type: "enter_nimble" });
    expect(player(s, "p0").stats.nimble_uses).toBeUndefined();

    // Stopping guard writes a room logPublic -> Nimble turns it secret -> 1 nimble_uses
    s = mustApply(s, "p0", { type: "stop_guarding" });
    expect(player(s, "p0").stats.nimble_uses).toBe(1);
    expect(s.shipStats.nimble_uses).toBe(1);
  });

  it("counts in pre-selection and keeps stats hidden until the game ends", () => {
    let s = ship();
    s.preselection = { endsAt: 1000, seats: 4 };
    const storage = s.config.snoop.rooms[0]!;
    player(s, "p1").room = storage;
    player(s, "p2").room = storage;
    player(s, "p1").skills.push("metaliciste", "juge");
    give(s, "p1", "pm1", PHEROMODEM_ITEM);

    s = mustApply(s, "p1", { type: "snoop" });
    s = mustApply(s, "p1", { type: "anathema", target: "p2" });
    s = mustApply(s, "p1", { type: "query_pheromodem", item: "pm1" });

    expect(player(s, "p1").stats.snoops_performed).toBe(1);
    expect(player(s, "p1").stats.anathemata_cast).toBe(1);
    expect(player(s, "p1").stats.pheromodem_queries).toBe(1);

    // Hidden while playing
    const live = viewFor(s, "p1");
    expect(live.shipStats).toBeNull();
    expect(live.crew).toBeNull();

    // Revealed when ended
    endGame(s, "humans", "returned_to_sol");
    const ended = viewFor(s, "p1");
    expect(ended.shipStats?.snoops_performed).toBe(1);
    expect(ended.crew?.find((m) => m.id === "p1")?.stats.anathemata_cast).toBe(1);
  });
});
