// Skill-stat ledger and counters (#760, part of #562 / #685): SKILL_STATS invariants, skill points granted
// (daily + pick, larger-first cap attribution), AP/MP saved, gained, and given, Hauler 4-item cycles, and Transfer.

import { describe, expect, it } from "vitest";
import { changeAP } from "../src/adjustStats.ts";
import { killPlayer } from "../src/death.ts";
import { produceItem } from "../src/items.ts";
import { swapMinds } from "../src/mind.ts";
import { MODIFIERS, recordRefillStats, rollRefill, skillPicked } from "../src/modifiers.ts";
import { shipAlertTotal } from "../src/reports.ts";
import { createGame } from "../src/rules.ts";
import { isDisabledMushSkill, isMushSkill, isSkill, type SkillId } from "../src/skills.ts";
import { PURE_SHIP_STAT_IDS, SKILL_STAT_IDS, SKILL_STATS, STAT_GROUPS, type SkillStatId } from "../src/statIds.ts";
import { recordStat } from "../src/stats.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, mustApply, nextCycle, nextDay, noCharacterModifiers, player, testConfig } from "./support.ts";

const BRIDGE = "COMMAND_CENTER";
const ASTRO = `${BRIDGE}:ASTRO_MODULE`;

/** p0 Mush, p1–p3 human, clean slate without character modifiers. */
function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  return createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" });
}

describe("SKILL_STATS ledger", () => {
  it("maps only valid SkillIds/MushSkillIds (no disabled Mush skills) and lists every skill_* stat id exactly once under its skill", () => {
    const seen = new Map<string, string[]>();
    for (const [skill, stats] of Object.entries(SKILL_STATS)) {
      expect(isSkill(skill) || isMushSkill(skill), `invalid SkillId/MushSkillId key: ${skill}`).toBe(true);
      expect(isDisabledMushSkill(skill), `disabled Mush skill must not have stats: ${skill}`).toBe(false);
      for (const stat of stats) {
        if (stat.startsWith("skill_")) {
          expect(stat.startsWith(`skill_${skill}_`), `${stat} should belong to ${skill}`).toBe(true);
          seen.set(stat, [...(seen.get(stat) ?? []), skill]);
        }
      }
    }
    for (const id of SKILL_STAT_IDS) {
      expect(seen.get(id), `${id} must appear in SKILL_STATS exactly once`).toHaveLength(1);
    }
    expect(seen.size).toBe(SKILL_STAT_IDS.length);
  });

  it("lists every stat a modifier's skillStats records under that skill in SKILL_STATS", () => {
    for (const [id, modifier] of Object.entries(MODIFIERS)) {
      const s = modifier.skillStats;
      if (!s) continue;
      const declared = [s.apSaved, s.refillAp, s.refillMp, s.othersApAdded, s.oddsSuccess, s.oddsDirty, s.oddsInjury, ...Object.values(s.pointsGranted ?? {})].filter((x) => x !== undefined);
      const listed: readonly string[] = SKILL_STATS[id as keyof typeof SKILL_STATS] ?? [];
      for (const stat of declared) expect(listed, `${id}: ${stat}`).toContain(stat);
    }
  });

  it("keeps skill_* stats out of STAT_GROUPS, PURE_SHIP_STAT_IDS, and shipStats", () => {
    const general = new Set<string>(Object.values(STAT_GROUPS).flat());
    const pureShip = new Set<string>(PURE_SHIP_STAT_IDS);
    const s = ship();
    for (const id of SKILL_STAT_IDS) {
      expect(general.has(id)).toBe(false);
      expect(pureShip.has(id)).toBe(false);
      recordStat(s, player(s, "p1"), id, 1);
      expect(id in s.shipStats).toBe(false);
    }
  });

  it("follows the mind on Transfer (swapMinds)", () => {
    const s = ship();
    recordStat(s, player(s, "p0"), "skill_cook_points_granted", 8);
    recordStat(s, player(s, "p1"), "skill_observant_ap_saved", 3);
    swapMinds(s, player(s, "p0"), player(s, "p1"));
    expect(player(s, "p0").stats.skill_observant_ap_saved).toBe(3);
    expect(player(s, "p0").stats.skill_cook_points_granted).toBeUndefined();
    expect(player(s, "p1").stats.skill_cook_points_granted).toBe(8);
    expect(player(s, "p1").stats.skill_observant_ap_saved).toBeUndefined();
  });
});

describe("skill points granted", () => {
  it("counts daily grants for every single-resource skill-point skill and ignores non-holders", () => {
    const cases: readonly [SkillId, SkillStatId, (c: GameState["config"]) => number][] = [
      ["botanic", "skill_botanic_points_granted", (c) => c.botany.pointsPerDay],
      ["cook", "skill_cook_points_granted", (c) => c.cook.pointsPerDay],
      ["designer", "skill_designer_points_granted", (c) => c.designer.pointsPerDay],
      ["infantryman", "skill_infantryman_points_granted", (c) => c.infantryman.pointsPerDay],
      ["computer", "skill_computer_points_granted", (c) => c.computer.pointsPerDay],
      ["first_aid", "skill_first_aid_points_granted", (c) => c.heal.effect.nursePointsPerDay],
      ["physicist", "skill_physicist_points_granted", (c) => c.pilgred.pointsPerDay],
      ["polymath", "skill_polymath_points_granted", (c) => c.polymath.computerPointsPerDay],
      ["gunman", "skill_gunman_points_granted", (c) => c.gunman.pointsPerDay],
      ["engineer", "skill_engineer_points_granted", (c) => c.engineer.pointsPerDay],
    ];
    for (const [skill, stat, expected] of cases) {
      let s = ship();
      player(s, "p1").skills.push(skill);
      s = nextDay(s);
      expect(player(s, "p1").stats[stat], skill).toBe(expected(s.config));
      expect(player(s, "p2").stats[stat], `${skill} non-holder`).toBeUndefined();
      expect(stat in s.shipStats).toBe(false);
    }
  });

  it("counts Maintenance Agent's repair, botany, and cooking point grants separately", () => {
    let s = ship();
    player(s, "p1").skills.push("maintenance_agent");
    s = nextDay(s);
    const d = s.config.maintenanceAgent.pointsPerDay;
    expect(player(s, "p1").stats.skill_maintenance_agent_repair_points_granted).toBe(d.eng);
    expect(player(s, "p1").stats.skill_maintenance_agent_botany_points_granted).toBe(d.garden);
    expect(player(s, "p1").stats.skill_maintenance_agent_cooking_points_granted).toBe(d.cook);
  });

  it("credits IT Expert (2/day) before Polymath (1/day) under and at the cap", () => {
    // Under the cap: IT Expert gets 2, Polymath gets 1 (Polymath listed first to prove order comes from grant size).
    let under = ship();
    player(under, "p1").skills.push("polymath", "computer");
    under = nextDay(under);
    expect(player(under, "p1").stats.skill_computer_points_granted).toBe(under.config.computer.pointsPerDay);
    expect(player(under, "p1").stats.skill_polymath_points_granted).toBe(under.config.polymath.computerPointsPerDay);

    // Room for 2 points under the cap: IT Expert takes both; Polymath gets 0.
    let room2 = ship();
    const cap = room2.config.computer.capPoints + room2.config.polymath.computerCapBonus;
    player(room2, "p1").skills.push("polymath", "computer");
    player(room2, "p1").resources.comp = cap - 2;
    room2 = nextDay(room2);
    expect(player(room2, "p1").stats.skill_computer_points_granted).toBe(2);
    expect(player(room2, "p1").stats.skill_polymath_points_granted).toBeUndefined();

    // Room for 1 point under the cap: IT Expert gets 1; Polymath gets 0.
    let room1 = ship();
    player(room1, "p1").skills.push("polymath", "computer");
    player(room1, "p1").resources.comp = cap - 1;
    room1 = nextDay(room1);
    expect(player(room1, "p1").stats.skill_computer_points_granted).toBe(1);
    expect(player(room1, "p1").stats.skill_polymath_points_granted).toBeUndefined();
  });

  it("counts the pick grant (capped) when a skill is picked", () => {
    const s = ship();
    const p1 = player(s, "p1");
    p1.skills.push("cook");
    skillPicked(s, p1, "cook");
    const fullPick = Math.min(s.config.cook.capPoints, s.config.cook.pointsPerDay * s.config.pickPointsDays);
    expect(p1.stats.skill_cook_points_granted).toBe(fullPick);

    // Picking Maintenance Agent when cook pool is already at cap credits repair & botany, not cook.
    const p2 = player(s, "p2");
    p2.resources.cook = s.config.cook.capPoints;
    p2.skills.push("maintenance_agent");
    skillPicked(s, p2, "maintenance_agent");
    const d = s.config.maintenanceAgent.pointsPerDay;
    expect(p2.stats.skill_maintenance_agent_repair_points_granted).toBe(d.eng * s.config.pickPointsDays);
    expect(p2.stats.skill_maintenance_agent_botany_points_granted).toBe(d.garden * s.config.pickPointsDays);
    expect(p2.stats.skill_maintenance_agent_cooking_points_granted).toBeUndefined();
  });
});

describe("AP saved", () => {
  it("counts Astrophysicist AP saved on scans for holder only", () => {
    let s = ship({ astro: { scan: { chance: 1 } } });
    player(s, "p1").skills.push("astrophysician");
    player(s, "p1").room = BRIDGE;
    player(s, "p2").room = BRIDGE;
    s = mustApply(s, "p1", { type: "scan_planet", equipment: ASTRO });
    s = mustApply(s, "p2", { type: "scan_planet", equipment: ASTRO });
    expect(player(s, "p1").stats.skill_astrophysician_ap_saved).toBe(s.config.astrophysicist.scanApDiscount);
    expect(player(s, "p2").stats.skill_astrophysician_ap_saved).toBeUndefined();
  });

  it("counts Observant AP saved on searches for holder only", () => {
    let s = ship();
    player(s, "p1").skills.push("observant");
    s = mustApply(s, "p1", { type: "search" });
    s = mustApply(s, "p2", { type: "search" });
    expect(player(s, "p1").stats.skill_observant_ap_saved).toBe(s.config.observant.searchApDiscount);
    expect(player(s, "p2").stats.skill_observant_ap_saved).toBeUndefined();
  });

  it("counts Paranoid AP saved on camera install and uninstall, not on Engineer-point-paid installs", () => {
    let s = ship();
    const p1 = player(s, "p1");
    p1.skills.push("paranoid");
    p1.room = BRIDGE;
    const { item: cam } = produceItem(s, p1, "camera");
    s = mustApply(s, "p1", { type: "install", item: cam.id });
    expect(player(s, "p1").stats.skill_paranoid_ap_saved).toBe(s.config.install.cost.ap);

    const installedCam = s.equipment[BRIDGE]!.find((e) => e.type === "CAMERA")!;
    s = mustApply(s, "p1", { type: "uninstall", equipment: installedCam.id });
    expect(player(s, "p1").stats.skill_paranoid_ap_saved).toBe(s.config.install.cost.ap + s.config.uninstall.cost.ap);

    // Non-holder gets nothing.
    player(s, "p2").room = "MEDLAB";
    const { item: cam2 } = produceItem(s, player(s, "p2"), "camera");
    s = mustApply(s, "p2", { type: "install", item: cam2.id });
    expect(player(s, "p2").stats.skill_paranoid_ap_saved).toBeUndefined();

    // Paid by an Engineer point: Paranoid saved 0 AP.
    player(s, "p1").resources.eng = 1;
    const { item: cam3 } = produceItem(s, player(s, "p1"), "camera");
    s = mustApply(s, "p1", { type: "install", item: cam3.id });
    expect(player(s, "p1").stats.skill_paranoid_ap_saved).toBe(s.config.install.cost.ap + s.config.uninstall.cost.ap);
  });
});

describe("AP gained and given", () => {
  it("counts Caffeine Junkie AP gained from coffee for holder only", () => {
    let s = ship();
    player(s, "p1").skills.push("caffeinomaniac");
    player(s, "p1").ap = 0;
    player(s, "p2").ap = 0;
    const { item: c1 } = produceItem(s, player(s, "p1"), "coffee");
    const { item: c2 } = produceItem(s, player(s, "p2"), "coffee");
    s = mustApply(s, "p1", { type: "consume", item: c1.id });
    s = mustApply(s, "p2", { type: "consume", item: c2.id });
    expect(player(s, "p1").stats.skill_caffeinomaniac_ap_gained).toBe(s.config.caffeinomaniac.ap);
    expect(player(s, "p2").stats.skill_caffeinomaniac_ap_gained).toBeUndefined();
  });

  it("counts Cold Blooded AP gained when a Mush dies in the room", () => {
    const s = ship();
    player(s, "p0").room = BRIDGE;
    player(s, "p1").room = BRIDGE;
    player(s, "p2").room = BRIDGE;
    player(s, "p1").skills.push("cold_blood");
    player(s, "p1").ap = 0;
    player(s, "p2").ap = 0;
    killPlayer(s, player(s, "p0"), "combat");
    expect(player(s, "p1").stats.skill_cold_blood_ap_gained).toBe(s.config.coldBlood.ap);
    expect(player(s, "p2").stats.skill_cold_blood_ap_gained).toBeUndefined();
  });

  it("counts Creative AP gained when a failed action refunds AP", () => {
    let s = ship({ astro: { scan: { chance: 0 } }, creative: { refundOdds: 1 } });
    player(s, "p1").skills.push("creative");
    player(s, "p1").room = BRIDGE;
    player(s, "p2").room = BRIDGE;
    s = mustApply(s, "p1", { type: "scan_planet", equipment: ASTRO });
    s = mustApply(s, "p2", { type: "scan_planet", equipment: ASTRO });
    expect(player(s, "p1").stats.skill_creative_ap_gained).toBe(s.config.creative.refundAp);
    expect(player(s, "p2").stats.skill_creative_ap_gained).toBeUndefined();
  });

  it("counts Devotion AP gained from Commander missions, respecting the AP cap", () => {
    let s = ship();
    s.titles.commander = "p2";
    player(s, "p1").skills.push("devoted");
    player(s, "p1").ap = 0;
    s = mustApply(s, "p2", { type: "issue_mission", subordinate: "p1" });
    expect(player(s, "p1").stats.skill_devoted_ap_gained).toBe(s.config.commanderMission.devotedBonusAp);
    expect(player(s, "p2").stats.skill_devoted_ap_gained).toBeUndefined();

    // When already near maxAp, only the uncapped extra AP counts.
    s.missionIssuedToday = false;
    player(s, "p1").ap = player(s, "p1").maxAp - s.config.commanderMission.apGranted - 1;
    s = mustApply(s, "p2", { type: "issue_mission", subordinate: "p1" });
    expect(player(s, "p1").stats.skill_devoted_ap_gained).toBe(s.config.commanderMission.devotedBonusAp + 1);
  });

  it("counts Frugivore AP gained from bananas and alien fruits for holder only", () => {
    let s = ship();
    player(s, "p1").skills.push("frugivore");
    player(s, "p1").ap = 0;
    player(s, "p2").ap = 0;
    const { item: b1 } = produceItem(s, player(s, "p1"), "fruit_banana");
    const { item: a1 } = produceItem(s, player(s, "p1"), "fruit01");
    const { item: b2 } = produceItem(s, player(s, "p2"), "fruit_banana");
    s = mustApply(s, "p1", { type: "consume", item: b1.id });
    player(s, "p1").satiety = 0;
    player(s, "p1").statuses = [];
    player(s, "p1").ap = 0;
    s = mustApply(s, "p1", { type: "consume", item: a1.id });
    s = mustApply(s, "p2", { type: "consume", item: b2.id });
    expect(player(s, "p1").stats.skill_frugivore_ap_gained).toBe(s.config.frugivore.bananaAp + s.config.frugivore.alienFruitAp);
    expect(player(s, "p2").stats.skill_frugivore_ap_gained).toBeUndefined();
  });

  it("counts Lethargy AP gained once lying down reaches cyclesLying", () => {
    let s = ship();
    const p1 = player(s, "p1");
    p1.skills.push("lethargy");
    skillPicked(s, p1, "lethargy");
    p1.ap = 0;
    p1.modifiers.push("lying_down");
    p1.lyingSince = s.cycle;
    // Before cyclesLying cycles, Lethargy adds 0.
    for (let i = 1; i < s.config.lethargy.cyclesLying; i++) {
      s = nextCycle(s);
      expect(player(s, "p1").stats.skill_lethargy_ap_gained).toBeUndefined();
    }
    // On the cyclesLying-th cycle, Lethargy adds bonusAp.
    s = nextCycle(s);
    expect(player(s, "p1").stats.skill_lethargy_ap_gained).toBe(s.config.lethargy.bonusAp);
    expect(player(s, "p2").stats.skill_lethargy_ap_gained).toBeUndefined();
  });

  it("counts no Lethargy AP when a disease spoils the rest", () => {
    let s = ship();
    const p1 = player(s, "p1");
    p1.skills.push("lethargy");
    skillPicked(s, p1, "lethargy");
    p1.ap = 0;
    p1.modifiers.push("lying_down");
    p1.lyingSince = s.cycle - s.config.lethargy.cyclesLying;
    p1.modifiers.push("migraine_disease");
    const spoilsAlways = { ...MODIFIERS, migraine_disease: { ...MODIFIERS.migraine_disease, spoilsRest: () => true } };
    // The registry can't be swapped through nextCycle, so check the refill path directly.
    const refill = rollRefill(s, p1, spoilsAlways);
    expect(refill.restSpoiled).toBe(true);
    const before = { ap: p1.ap, mp: p1.mp };
    changeAP(s, p1, refill.ap);
    recordRefillStats(s, p1, before, refill, 0, spoilsAlways);
    expect(p1.stats.skill_lethargy_ap_gained).toBeUndefined();
  });

  it("counts Panic AP and MP gained on cycle change when alerts meet minAlerts", () => {
    const baseAlerts = shipAlertTotal(ship());
    let s = ship({ panic: { minAlerts: baseAlerts + 1 } });
    player(s, "p1").skills.push("panic");
    player(s, "p1").ap = 0;
    player(s, "p1").mp = 0;
    player(s, "p2").ap = 0;
    player(s, "p2").mp = 0;
    // Below minAlerts: Panic does not trigger.
    s = nextCycle(s);
    expect(player(s, "p1").stats.skill_panic_ap_gained).toBeUndefined();
    expect(player(s, "p1").stats.skill_panic_mp_gained).toBeUndefined();

    // Break a piece of equipment so shipAlertTotal reaches minAlerts.
    s.equipment[BRIDGE]![0]!.broken = true;
    player(s, "p1").ap = 0;
    player(s, "p1").mp = 0;
    s = nextCycle(s);
    expect(player(s, "p1").stats.skill_panic_ap_gained).toBe(s.config.panic.bonusAp);
    expect(player(s, "p1").stats.skill_panic_mp_gained).toBe(s.config.panic.bonusMp);
    expect(player(s, "p2").stats.skill_panic_ap_gained).toBeUndefined();
    expect(player(s, "p2").stats.skill_panic_mp_gained).toBeUndefined();
  });

  it("counts Logistics Expert AP given to a crewmate in the same room", () => {
    let s = ship();
    player(s, "p1").skills.push("logistics");
    player(s, "p1").room = BRIDGE;
    player(s, "p2").room = BRIDGE;
    player(s, "p2").ap = 0;
    player(s, "p3").room = "MEDLAB";
    s = nextCycle(s);
    expect(player(s, "p1").stats.skill_logistics_ap_given).toBe(s.config.logistics.ap);
    expect(player(s, "p2").stats.skill_logistics_ap_given).toBeUndefined();
  });
});

describe("MP gained, generated, saved, and Hauler cycles", () => {
  it("counts Sprinter MP gained on AP-to-MP conversion for holder only", () => {
    let s = ship();
    player(s, "p1").skills.push("sprint");
    player(s, "p1").room = BRIDGE;
    player(s, "p1").mp = 0;
    player(s, "p2").room = BRIDGE;
    player(s, "p2").mp = 0;
    const to = s.config.rooms[BRIDGE]![0]!;
    s = mustApply(s, "p1", { type: "move", to });
    s = mustApply(s, "p2", { type: "move", to });
    expect(player(s, "p1").stats.skill_sprint_mp_gained).toBe(s.config.sprinter.extraMpPerConversion);
    expect(player(s, "p2").stats.skill_sprint_mp_gained).toBeUndefined();
  });

  it("counts Motivator MP generated across listeners, respecting maxMp", () => {
    let s = ship();
    player(s, "p1").skills.push("motivator");
    player(s, "p1").room = BRIDGE;
    player(s, "p2").room = BRIDGE;
    player(s, "p3").room = BRIDGE;
    player(s, "p0").room = "MEDLAB";
    player(s, "p2").mp = 0;
    player(s, "p3").mp = player(s, "p3").maxMp - 1; // only 1 MP fits under cap
    s = mustApply(s, "p1", { type: "boring_speech" });
    expect(player(s, "p1").stats.skill_motivator_mp_generated).toBe(s.config.speech.boring.mp + 1);
    expect(player(s, "p2").stats.skill_motivator_mp_generated).toBeUndefined();
  });

  it("counts Hauler and Solid MP saved on heavy items, both when held together", () => {
    let s = ship();
    const to = s.config.rooms[BRIDGE]![0]!;
    // p1: Hauler + Solid carrying a heavy item
    const p1 = player(s, "p1");
    p1.skills.push("hauler", "sturdy");
    p1.room = BRIDGE;
    produceItem(s, p1, "machine_gun"); // heavy
    // p2: non-holder carrying a heavy item
    const p2 = player(s, "p2");
    p2.room = BRIDGE;
    produceItem(s, p2, "machine_gun");
    s = mustApply(s, "p1", { type: "move", to });
    s = mustApply(s, "p2", { type: "move", to });
    expect(player(s, "p1").stats.skill_hauler_mp_saved).toBe(s.config.heavy.mpPenalty);
    expect(player(s, "p1").stats.skill_sturdy_mp_saved).toBe(s.config.heavy.mpPenalty);
    expect(player(s, "p2").stats.skill_hauler_mp_saved).toBeUndefined();
    expect(player(s, "p2").stats.skill_sturdy_mp_saved).toBeUndefined();
  });

  it("counts Hauler cycles ended holding 4 items, and not with 3 items", () => {
    let s = ship();
    const p1 = player(s, "p1");
    p1.skills.push("hauler");
    produceItem(s, p1, "ration");
    produceItem(s, p1, "ration");
    produceItem(s, p1, "ration");
    s = nextCycle(s);
    expect(player(s, "p1").stats.skill_hauler_cycles_four_items).toBeUndefined();

    produceItem(s, player(s, "p1"), "ration");
    s = nextCycle(s);
    expect(player(s, "p1").stats.skill_hauler_cycles_four_items).toBe(1);
    expect(player(s, "p2").stats.skill_hauler_cycles_four_items).toBeUndefined();
  });
});
