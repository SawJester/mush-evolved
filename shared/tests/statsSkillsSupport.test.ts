// Skill stats for progress, morale, protection, reveals, medical and other support effects (#761, part of #562 / #685).
// Each counts only what the skill caused, for the player whose skill it is.

import { describe, expect, it } from "vitest";
import { createChannel, sendChat } from "../src/chat.ts";
import { callRebel } from "../src/comms.ts";
import { addDisease } from "../src/diseases.ts";
import { soil } from "../src/dirt.ts";
import { contaminate } from "../src/infection.ts";
import { produceItem } from "../src/items.ts";
import { logCovert } from "../src/log.ts";
import { swapMinds } from "../src/mind.ts";
import { hopelessCycle } from "../src/morale.ts";
import { RESEARCH_IDS, RESEARCH_REQUIRES } from "../src/research.ts";
import { createGame } from "../src/rules.ts";
import { grantTimedBuff } from "../src/statuses.ts";
import type { GameState, PlayerId, RoomId } from "../src/types.ts";
import { DRUG_ITEMS } from "../src/itemIds.ts";
import { interfaceId, PATROL_SHIPS } from "../src/patrol.ts";
import { giveITrackies, makeSeats, must, mustApply, nextCycle, noCharacterModifiers, player, testConfig, withoutDrugs, mustWork } from "./support.ts";

/** p0 Mush, p1–p3 human, clean slate without character modifiers. */
function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  return withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" }));
}

function findEquip(s: GameState, type: string): { room: RoomId; id: string } {
  for (const [room, list] of Object.entries(s.equipment)) {
    const eq = list.find((e) => e.type === type);
    if (eq) return { room: room as RoomId, id: eq.id };
  }
  throw new Error(`No equipment of type ${type}`);
}

function putIn(s: GameState, room: RoomId, ...ids: PlayerId[]): void {
  for (const id of ids) player(s, id).room = room;
}

const freeResearch = RESEARCH_IDS.find((id) => !RESEARCH_REQUIRES[id])!;

describe("progress from the skill", () => {
  it("credits Biologist, Medic and Polyvalent each their research boost, not a non-holder", () => {
    let s = ship({ research: { dirtyChance: 0 } });
    const lab = findEquip(s, "RESEARCH_LAB");
    putIn(s, lab.room, "p1", "p2");
    player(s, "p1").skills.push("biologist", "medic", "skilful");
    s = mustApply(s, "p1", { type: "research", equipment: lab.id, research: freeResearch });
    const boost = s.config.research.progress.skillBoost;
    for (const stat of ["skill_biologist_research_progress", "skill_medic_research_progress", "skill_skilful_research_progress"] as const) {
      // A boost of `skillBoost` before the roll, which can raise it by up to half.
      expect(player(s, "p1").stats[stat], stat).toBeGreaterThanOrEqual(boost);
      expect(player(s, "p1").stats[stat], stat).toBeLessThanOrEqual(boost + (boost >> 1) + 1);
    }
    s = mustApply(s, "p2", { type: "research", equipment: lab.id, research: freeResearch });
    expect(player(s, "p2").stats.skill_biologist_research_progress).toBeUndefined();
  });

  it("credits NERON's Only Friend aboard for the research CPU bonus, even when someone else researches", () => {
    let s = ship({ research: { dirtyChance: 0 } });
    const lab = findEquip(s, "RESEARCH_LAB");
    s.bios.cpu_priority = "research";
    player(s, "p3").skills.push("neron_only_friend");
    putIn(s, lab.room, "p1");
    s = mustApply(s, "p1", { type: "research", equipment: lab.id, research: freeResearch });
    expect(player(s, "p3").stats.skill_neron_only_friend_research_progress).toBe(s.config.bios.friendCpuPriorityBonus);
    expect(player(s, "p1").stats.skill_neron_only_friend_research_progress).toBeUndefined();
  });

  it("credits NERON's Only Friend the project progress over the middle of the range", () => {
    let s = ship();
    const core = findEquip(s, "NERON_CORE");
    player(s, "p3").skills.push("neron_only_friend");
    putIn(s, core.room, "p1");
    const project = s.projectDeck[0]!;
    s = mustWork(s, "p1", { type: "project", equipment: core.id, project });
    const added = player(s, "p1").stats.projects_progress_added!;
    const credited = player(s, "p3").stats.skill_neron_only_friend_projects_progress!;
    // The top of [min, min + min/2] less its middle: a quarter of min, about a sixth of the top.
    expect(credited).toBeGreaterThan(0);
    expect(credited).toBeLessThanOrEqual(Math.ceil(added / 6));
    expect(player(s, "p1").stats.skill_neron_only_friend_projects_progress).toBeUndefined();
  });

  it("credits Technician and Physicist each their PILGRED boost", () => {
    let s = ship({ pilgred: { dirtyChance: 0, injuryChance: 0 } });
    const term = findEquip(s, "PILGRED");
    putIn(s, term.room, "p1", "p2");
    player(s, "p1").skills.push("engineer", "physicist");
    s = mustApply(s, "p1", { type: "repair_pilgred", equipment: term.id });
    const boost = s.config.pilgred.progress.skillBoost;
    expect(player(s, "p1").stats.skill_engineer_pilgred_progress).toBeGreaterThanOrEqual(boost);
    expect(player(s, "p1").stats.skill_physicist_pilgred_progress).toBeGreaterThanOrEqual(boost);
    s = mustApply(s, "p2", { type: "repair_pilgred", equipment: term.id });
    expect(player(s, "p2").stats.skill_engineer_pilgred_progress).toBeUndefined();
  });

  it("credits each Radio Expert on the Bridge their share of a rebel decode, the decoder or not", () => {
    let s = ship();
    const com = findEquip(s, "COM_CENTER");
    putIn(s, com.room, "p1");
    s.titles.comms_officer = "p1";
    s.comms.linked = true;
    player(s, "p2").skills.push("radio_expert");
    player(s, "p2").room = s.config.comms.rebel.radioExpertRoom;
    callRebel(s, "CENTAURI");
    s = mustApply(s, "p1", { type: "decode_rebel", equipment: com.id, base: "CENTAURI" });
    const added = player(s, "p1").stats.rebel_decode_progress!;
    // One expert doubles the roll, so half the progress is theirs (or more once the cap cut it).
    expect(player(s, "p2").stats.skill_radio_expert_rebel_progress).toBeGreaterThanOrEqual(Math.floor(added / 2));
    expect(player(s, "p1").stats.skill_radio_expert_rebel_progress).toBeUndefined();
  });

  it("credits a Radio Expert a Sol link only when the roll would have missed without them", () => {
    // The ship's chance is 40%, an expert makes it 80%: seeds land on both sides of 40%.
    let credited = 0;
    let uncredited = 0;
    for (let seed = 1; seed <= 30; seed++) {
      let s = withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig({ comms: { sol: { startChance: 40 } } })), seed, { p0: "mush" }));
      const com = findEquip(s, "COM_CENTER");
      putIn(s, com.room, "p1");
      player(s, "p1").skills.push("radio_expert");
      s = mustApply(s, "p1", { type: "contact_sol", equipment: com.id });
      if (!s.comms.linked) continue;
      if (player(s, "p1").stats.skill_radio_expert_sol_links === 1) credited++;
      else uncredited++;
    }
    expect(credited).toBeGreaterThan(0);
    expect(uncredited).toBeGreaterThan(0);
  });
});

describe("sectors and BIOS changes", () => {
  it("credits Astrophysicist its extra analysis sector, not a non-holder", () => {
    let s = ship({ astro: { scan: { chance: 1 } } });
    const astro = findEquip(s, "ASTRO_MODULE");
    putIn(s, astro.room, "p1", "p2");
    player(s, "p1").skills.push("astrophysician");
    s = mustApply(s, "p1", { type: "scan_planet", equipment: astro.id });
    s = mustApply(s, "p1", { type: "analyze_planet", equipment: astro.id, planet: s.planets.p1![0]!.id });
    expect(player(s, "p1").stats.skill_astrophysician_sectors_revealed).toBe(s.config.astrophysicist.extraSectors);
    s = mustApply(s, "p2", { type: "scan_planet", equipment: astro.id });
    s = mustApply(s, "p2", { type: "analyze_planet", equipment: astro.id, planet: s.planets.p2![0]!.id });
    expect(player(s, "p2").stats.skill_astrophysician_sectors_revealed).toBeUndefined();
  });

  it("counts NERON's Only Friend's CPU priority changes past the daily one", () => {
    let s = ship();
    const bios = findEquip(s, "NERON_BIOS_TERM");
    putIn(s, bios.room, "p1");
    s.titles.neron_admin = "p1";
    player(s, "p1").skills.push("neron_only_friend");
    s = mustApply(s, "p1", { type: "set_bios", equipment: bios.id, option: "cpu_priority", value: "research" });
    expect(player(s, "p1").stats.skill_neron_only_friend_bios_changes).toBeUndefined();
    s = mustApply(s, "p1", { type: "set_bios", equipment: bios.id, option: "cpu_priority", value: "projects" });
    expect(player(s, "p1").stats.skill_neron_only_friend_bios_changes).toBe(1);
  });
});

describe("morale generated and actions revealed", () => {
  it("credits the Confident the confider's morale and the actions revealed", () => {
    let s = ship();
    putIn(s, "MEDLAB", "p1", "p2");
    player(s, "p2").skills.push("confident");
    player(s, "p1").morale = 5;
    player(s, "p1").history = ["search", "take"];
    s = mustApply(s, "p1", { type: "chitchat", target: "p2" });
    expect(player(s, "p2").stats.skill_confident_morale_generated).toBe(s.config.chitchat.morale);
    expect(player(s, "p2").stats.skill_confident_actions_revealed).toBe(2);
    expect(player(s, "p1").stats.skill_confident_morale_generated).toBeUndefined();
  });

  it("credits the Leader the morale their speech gave, after the cap", () => {
    let s = ship();
    putIn(s, "MEDLAB", "p1", "p2", "p3");
    player(s, "p0").room = "LABORATORY";
    player(s, "p1").skills.push("leadership");
    player(s, "p2").morale = 0;
    player(s, "p3").morale = player(s, "p3").maxMorale - 1;
    s = mustApply(s, "p1", { type: "fiery_speech" });
    expect(player(s, "p1").stats.skill_leadership_morale_generated).toBe(s.config.speech.fiery.morale + 1);
  });

  it("credits the Shrink for Comfort and for a roommate lying down", () => {
    let s = ship();
    putIn(s, "MEDLAB", "p1", "p2");
    player(s, "p1").skills.push("shrink");
    player(s, "p2").morale = 0;
    s = mustApply(s, "p1", { type: "comfort", target: "p2" });
    expect(player(s, "p1").stats.skill_shrink_morale_generated).toBe(s.config.comfort.morale);
    player(s, "p2").modifiers.push("lying_down");
    player(s, "p2").morale = 0;
    s = nextCycle(s);
    expect(player(s, "p1").stats.skill_shrink_morale_generated).toBe(s.config.comfort.morale + s.config.shrink.lyingMorale);
  });

  it("credits the Optimist the morale their joke gave", () => {
    let s = ship();
    putIn(s, "MEDLAB", "p1", "p2");
    player(s, "p1").skills.push("optimistic");
    player(s, "p2").morale = 0;
    s = mustApply(s, "p1", { type: "tell_joke", target: "p2", text: "x" });
    expect(player(s, "p1").stats.skill_optimistic_morale_generated).toBe(player(s, "p2").morale);
  });

  it("credits retells along a chain, and their morale, to the first teller, through a Transfer and after death", () => {
    let s = ship();
    putIn(s, "MEDLAB", "p0", "p1", "p2", "p3");
    player(s, "p1").skills.push("optimistic");
    for (const p of s.players) {
      p.ap = 12;
      p.morale = 0;
    }
    s = mustApply(s, "p1", { type: "tell_joke", target: "p2", text: "x" });
    const joke = s.jokes[0]!.id;
    s = mustApply(s, "p2", { type: "retell_joke", target: "p3", joke });
    const soFar = player(s, "p2").morale + player(s, "p3").morale;
    expect(player(s, "p1").stats).toMatchObject({ jokes_told: 1, jokes_retold: 1, skill_optimistic_morale_generated: soFar });

    // The teller's mind moves to p2's body, then that body dies.
    swapMinds(s, player(s, "p1"), player(s, "p2"));
    player(s, "p2").alive = false;
    s = mustApply(s, "p3", { type: "retell_joke", target: "p0", joke });
    expect(player(s, "p2").stats).toMatchObject({ jokes_told: 1, jokes_retold: 2, skill_optimistic_morale_generated: soFar + player(s, "p0").morale });
    for (const id of ["p0", "p1", "p3"]) {
      expect(player(s, id).stats.jokes_retold).toBeUndefined();
      expect(player(s, id).stats.skill_optimistic_morale_generated).toBeUndefined();
    }
    expect(s.shipStats.jokes_retold).toBe(2);
  });

  it("counts the covert actions an Observant reveals, not the actor's own", () => {
    const s = ship({ observant: { revealChance: 1 } });
    putIn(s, "MEDLAB", "p0", "p1");
    player(s, "p1").skills.push("observant");
    logCovert(s, "p0", "spiked", {});
    expect(player(s, "p1").stats.skill_observant_covert_revealed).toBe(1);
    logCovert(s, "p1", "spiked", {});
    expect(player(s, "p1").stats.skill_observant_covert_revealed).toBe(1);
  });

  it("counts the actions Premonition and Interrogate reveal", () => {
    let s = ship();
    putIn(s, "MEDLAB", "p1", "p2");
    player(s, "p1").skills.push("premonition", "torturer");
    player(s, "p2").history = ["search", "take", "drop"];
    s = mustApply(s, "p1", { type: "premonition", subject: "p2" });
    expect(player(s, "p1").stats.skill_premonition_actions_revealed).toBe(1);
    // It reveals as many actions as the victim's missing HP after its damage.
    player(s, "p2").hp = s.config.maxHp;
    s = mustApply(s, "p1", { type: "interrogate", target: "p2" });
    expect(player(s, "p1").stats.skill_torturer_actions_revealed).toBe(Math.min(3, s.config.interrogate.damage));
  });
});

describe("protection", () => {
  it("counts spores Hygienist blocks and diseases it blocks, for the holder only", () => {
    const s = ship({ strongSkin: { resistOdds: 1 } });
    player(s, "p1").skills.push("strong_skin");
    contaminate(s, player(s, "p1"), 2);
    contaminate(s, player(s, "p2"), 1);
    expect(player(s, "p1").stats.skill_strong_skin_spores_blocked).toBe(2);
    expect(player(s, "p2").stats.skill_strong_skin_spores_blocked).toBeUndefined();
    addDisease(s, player(s, "p1"), s.config.diseases.allDiseases[0]!);
    expect(player(s, "p1").stats.skill_strong_skin_diseases_blocked).toBe(1);
  });

  it("counts spores blocked while Antique Perfume's immunity runs, not Chun's immunity trait", () => {
    const s = ship();
    player(s, "p1").skills.push("antic_perfume");
    grantTimedBuff(player(s, "p1"), "immune", 2);
    contaminate(s, player(s, "p1"), 1);
    expect(player(s, "p1").stats.skill_antic_perfume_spores_blocked).toBe(1);
    player(s, "p2").skills.push("antic_perfume");
    player(s, "p2").modifiers.push("immunity");
    contaminate(s, player(s, "p2"), 1);
    expect(player(s, "p2").stats.skill_antic_perfume_spores_blocked).toBeUndefined();
  });

  it("counts Meticulous keeping its holder clean, not when an apron did", () => {
    const s = ship();
    player(s, "p1").skills.push("stickler");
    soil(s, player(s, "p1"));
    expect(player(s, "p1").stats.skill_stickler_dirt_blocked).toBe(1);
    produceItem(s, player(s, "p1"), "apron");
    soil(s, player(s, "p1"));
    expect(player(s, "p1").stats.skill_stickler_dirt_blocked).toBe(1);
  });

  it("counts Self-sacrifice's cycles ended at 0 morale, unless the HP loss kills", () => {
    const s = ship();
    player(s, "p1").skills.push("abnegation");
    player(s, "p1").morale = 0;
    hopelessCycle(s, ["p1"]);
    expect(player(s, "p1").stats.skill_abnegation_deaths_avoided).toBe(1);
    player(s, "p1").hp = 1;
    hopelessCycle(s, ["p1"]);
    expect(player(s, "p1").alive).toBe(false);
    expect(player(s, "p1").stats.skill_abnegation_deaths_avoided).toBe(1);
  });
});

describe("medical", () => {
  it("credits Medic the HP a heal added over the plain amount, under max HP", () => {
    let s = ship({ heal: { dirtyChance: 0 } });
    putIn(s, s.config.heal.rooms[0]!, "p1", "p2", "p3");
    player(s, "p1").skills.push("medic");
    player(s, "p2").hp = 1;
    s = mustApply(s, "p1", { type: "heal", target: "p2" });
    expect(player(s, "p1").stats.skill_medic_hp_healed_extra).toBe(s.config.heal.effect.medicBonusHp);
    player(s, "p2").hp = player(s, "p2").maxHp - s.config.heal.effect.hp;
    s = mustApply(s, "p1", { type: "heal", target: "p2" });
    expect(player(s, "p1").stats.skill_medic_hp_healed_extra).toBe(s.config.heal.effect.medicBonusHp);
    player(s, "p2").hp = 1;
    s = mustApply(s, "p3", { type: "heal", target: "p2" });
    expect(player(s, "p3").stats.skill_medic_hp_healed_extra).toBeUndefined();
  });

  it("credits an option skill a drug picked past what the player would see without it", () => {
    const s = ship();
    s.equipment.SICK_BAY!.push({ id: "disp1", type: "DRUG_DISP", broken: false });
    s.drugDispenser = { list: [...DRUG_ITEMS], used: false };
    putIn(s, "SICK_BAY", "p1");
    player(s, "p1").skills.push("first_aid", "biologist");
    const { base, nurse, biologist } = s.config.drugOptions;
    const pick = (index: number) => player(mustApply(s, "p1", { type: "dispense_drug", equipment: "disp1", drug: s.drugDispenser.list[index]! }), "p1").stats;
    expect(pick(0).skill_first_aid_drug_options_picked).toBeUndefined();
    expect(pick(0).skill_biologist_drug_options_picked).toBeUndefined();
    // Without Nurse the player would see base + biologist options; without Biologist, base + nurse.
    const mid = pick(base + nurse);
    expect(mid.skill_first_aid_drug_options_picked).toBeUndefined();
    expect(mid.skill_biologist_drug_options_picked).toBe(1);
    const last = pick(base + nurse + biologist - 1);
    expect(last.skill_first_aid_drug_options_picked).toBe(1);
    expect(last.skill_biologist_drug_options_picked).toBe(1);
  });

  it("counts a Medic's surgery with the medikit away from the Surgery Pod", () => {
    let s = ship({ surgery: { successChance: 100, dirtyChance: 0, selfDirtyChance: 0 } });
    putIn(s, "LABORATORY", "p1", "p2");
    player(s, "p1").skills.push("medic");
    produceItem(s, player(s, "p1"), "medikit");
    player(s, "p2").modifiers.push(s.config.diseases.allInjuries[0]!);
    s = mustApply(s, "p1", { type: "surgery", target: "p2" });
    expect(player(s, "p1").stats.skill_medic_medikit_surgeries).toBe(1);
  });
});

describe("other", () => {
  it("counts Pilot's takeoffs, for a Pilot only", () => {
    let s = ship({ patrol: { takeoff: { cleanChance: 1 } } });
    s.bios.crew_lock = "research"; // the default piloting lock keeps non-Pilots grounded
    const [a, b] = PATROL_SHIPS;
    player(s, "p1").room = a!.bay;
    player(s, "p1").skills.push("pilot");
    player(s, "p2").room = b!.bay;
    s = mustApply(s, "p1", { type: "takeoff", equipment: interfaceId(a!) });
    s = mustApply(s, "p2", { type: "takeoff", equipment: interfaceId(b!) });
    expect(player(s, "p1").stats.skill_pilot_piloting_actions).toBe(1);
    expect(player(s, "p2").stats.skill_pilot_piloting_actions).toBeUndefined();
  });

  it("counts Polymath's messages sent while in more channels than it could be without the skill", () => {
    let s = ship();
    giveITrackies(s);
    player(s, "p1").skills.push("polymath");
    const base = s.config.channelLimit;
    for (let i = 0; i < base; i++) s = must(createChannel(s, "p1"));
    s = must(sendChat(s, "p1", s.channels[0]!.id, "a"));
    expect(player(s, "p1").stats.skill_polymath_extra_channel_messages).toBeUndefined();
    s = must(createChannel(s, "p1"));
    s = must(sendChat(s, "p1", s.channels[0]!.id, "b"));
    expect(player(s, "p1").stats.skill_polymath_extra_channel_messages).toBe(1);
  });

  it("counts Bodyguard's cycles with the VIP and the AP others spent on aggressive actions against them", () => {
    let s = ship();
    putIn(s, "MEDLAB", "p0", "p1", "p2");
    player(s, "p1").skills.push("bodyguard");
    s = mustApply(s, "p1", { type: "protect", target: "p2" });
    s = nextCycle(s);
    expect(player(s, "p1").stats.skill_bodyguard_cycles_with_vip).toBe(1);
    player(s, "p0").ap = 12;
    s = mustApply(s, "p0", { type: "punch", target: "p2" });
    expect(player(s, "p1").stats.skill_bodyguard_ap_surcharged).toBe(s.config.bodyguard.aggressiveApSurcharge);
  });

  it("follows the mind on Transfer", () => {
    const s = ship();
    player(s, "p1").skills.push("stickler");
    soil(s, player(s, "p1"));
    swapMinds(s, player(s, "p0"), player(s, "p1"));
    expect(player(s, "p0").stats.skill_stickler_dirt_blocked).toBe(1);
    expect(player(s, "p1").stats.skill_stickler_dirt_blocked).toBeUndefined();
  });
});
