// The numbers in a skill's effect text (`skills.effects.<id>` in web/src/locales/*/game.json). The strings hold
// `{{placeholders}}`, never typed numbers, and these fill them from the rules' own data: the config the game runs on,
// and the NERON project tags. The in-game skill picker and the wiki both render through here, so the text can't drift
// from the rules. A percentage is given as its whole number (0.25 is 25); the string adds the `%`.

import { MAX_ROLLED_CHANCE } from "./modifiers.ts";
import { PROJECTS } from "./projects.ts";
import { SKILFUL_ROLES } from "./skills.ts";
import { factorPct, pct } from "./textNumbers.ts";
import type { GameConfig } from "./types.ts";

export type SkillTextValues = Readonly<Record<string, number>>;

/**
 * NERON projects a skill speeds up, for the `skills.projectBonus` line under its effects: those tagged with it (`PROJECTS`). Skilful counts as each of `SKILFUL_ROLES`, so
 * it speeds up every project tagged with any of them (`projectSkillsFor`).
 */
export function projectCountFor(skill: string): number {
  const roles: readonly string[] = skill === "skilful" ? SKILFUL_ROLES : [skill];
  return PROJECTS.filter((p) => (p.skills as readonly string[]).some((s) => roles.includes(s))).length;
}

type ValueFn = (c: GameConfig) => Record<string, number>;

/** Per skill, its text's values. A skill whose text has no number isn't listed. */
const VALUES: Readonly<Record<string, ValueFn>> = {
  engineer: (c) => ({
    points: c.engineer.pointsPerDay,
    repairFactor: c.repair.engineerFactor,
    renovateFactor: c.patrol.renovate.engineerFactor,
    dismantleAp: c.dismantle.cost.ap,
    reinforceAp: c.reinforce.cost.ap,
    fortifiedAt: c.reinforce.fortifiedAt,
  }),
  astrophysician: (c) => ({
    scanDiscount: c.astrophysicist.scanApDiscount,
    extraSectors: c.astrophysicist.extraSectors,
  }),
  gunman: (c) => ({
    points: c.gunman.pointsPerDay,
    fumbleFactor: c.gunman.plainMissWeightFactor,
    critFactor: c.gunman.critWeightFactor,
    combatBonus: c.expedition.shooterBonus,
  }),
  cook: (c) => ({ points: c.cook.pointsPerDay }),
  botanic: (c) => ({
    points: c.botany.pointsPerDay,
    graftAp: c.botany.graft.cost.ap,
    harvestBonus: c.expedition.botanistBonus,
  }),
  biologist: (c) => ({
    drugOptions: c.drugOptions.biologist,
    researchBonus: c.research.progress.skillBoost,
  }),
  designer: (c) => ({ points: c.designer.pointsPerDay }),
  medic: (c) => ({
    researchBonus: c.research.progress.skillBoost,
    healBonus: c.heal.effect.medicBonusHp,
    surgeryBonus: factorPct(c.surgery.medicFactor),
  }),
  first_aid: (c) => ({
    points: c.heal.effect.nursePointsPerDay,
    surgeryBonus: factorPct(c.surgery.nurseFactor),
    drugOptions: c.drugOptions.nurse,
  }),
  leadership: (c) => ({ ap: c.speech.fiery.ap, morale: c.speech.fiery.morale }),
  sturdy: (c) => ({
    damage: c.punch.effect.sturdyBonusDamage,
    throwAp: c.throwOut.cost.ap,
    inactiveDiscount: c.throwOut.cost.ap - c.throwOut.cost.inactiveAp,
  }),
  sprint: (c) => ({ mp: c.sprinter.extraMpPerConversion, sectors: c.expedition.sprinterSectors }),
  fireman: (c) => ({ ap: c.extinguish.cost.ap }),
  hunt: (c) => ({ cycles: c.logWindow.tracker }),
  sporacle: (c) => ({ morale: c.fungalVision.moraleCost }),
  watchman: (c) => ({ cycles: c.logWindow.tracker }),
  survival: (c) => ({ reduction: c.expedition.survivalReduction, steaks: c.expedition.survivalProvision }),
  unconcerned: (c) => ({ bonus: factorPct(c.independent.successFactor) }),
  computer: (c) => ({ points: c.computer.pointsPerDay, factor: c.hack.computerFactor }),
  radio_expert: (c) => ({
    solFactor: c.comms.sol.radioExpertFactor,
    bonus: factorPct(c.comms.sol.radioExpertRoomFactor),
    rebelBonus: pct(c.comms.rebel.radioExpertBonus),
  }),
  gunner: (c) => ({ damageFactor: c.gunner.damageFactor, accuracyFactor: c.gunner.accuracyFactor }),
  diplomacy: (c) => ({ ap: c.ceasefire.cost.ap, cycles: c.ceasefire.durationCycles }),
  mankind_only_hope: (c) => ({ morale: c.mankindOnlyHope.moraleLossCut }),
  shrink: (c) => ({
    lyingMorale: c.shrink.lyingMorale,
    ap: c.comfort.cost.ap,
    morale: c.comfort.morale,
    minCycles: c.comfort.disorderPauseCycles.min,
    maxCycles: c.comfort.disorderPauseCycles.max,
  }),
  caffeinomaniac: (c) => ({ ap: c.caffeinomaniac.ap }),
  physicist: (c) => ({ points: c.pilgred.pointsPerDay }),
  apprentice: (c) => ({ ap: c.apprenticeship.cost.ap }),
  premonition: (c) => ({ morale: c.premonition.moraleCost, perStack: c.premonition.moralePerStack }),
  wrestler: (c) => ({
    damage: c.punch.effect.wrestlerBonusDamage,
    throwAp: c.throwOut.cost.ap,
    inactiveDiscount: c.throwOut.cost.ap - c.throwOut.cost.inactiveAp,
  }),
  green_thumb: (c) => ({ headStart: pct(c.greenThumb.graftHeadStart), recoverChance: pct(c.greenThumb.recoverChance) }),
  observant: (c) => ({ searchDiscount: c.observant.searchApDiscount, revealChance: pct(c.observant.revealChance) }),
  torturer: (c) => ({ ap: c.interrogate.cost.ap, damage: c.interrogate.damage }),
  logistics: (c) => ({ ap: c.logistics.ap }),
  rebel: (c) => ({ ap: c.expedition.divert.cost.ap }),
  escape: (c) => ({ penalty: factorPct(c.escape.meleeSuccessFactor) }),
  neron_only_friend: (c) => ({ bonus: c.bios.friendCpuPriorityBonus, sectorChance: pct(c.bios.friendAstroSectorChance) }),
  juge: (c) => ({ ap: c.anathema.cost.ap, penalty: factorPct(c.anathema.successFactor), triumph: c.glory.TR_ANATHEM.points }),
  creative: (c) => ({ chance: pct(c.creative.refundOdds), ap: c.creative.refundAp }),
  fast_backward: (c) => ({ ap: c.expedition.uTurn.cost.ap }),
  abnegation: (c) => ({ hp: c.abnegation.hpPerCycle }),
  antic_perfume: (c) => ({ cycles: c.anticPerfume.immuneCycles }),
  persistent: () => ({ chance: pct(MAX_ROLLED_CHANCE) }),
  space_tactics: (c) => ({ chance: pct(c.spaceTactics.chance), shrink: pct(c.spaceTactics.shrink) }),
  devoted: (c) => ({ ap: c.commanderMission.devotedBonusAp }),
  skilful: (c) => ({
    drugOptions: c.drugOptions.biologist,
    researchBonus: c.research.progress.skillBoost,
    harvestBonus: c.expedition.botanistBonus,
  }),
  expert: (c) => ({ bonus: factorPct(c.expert.factor) }),
  confident: (c) => ({ morale: c.chitchat.morale }),
  strong_skin: (c) => ({ infectionChance: pct(c.strongSkin.resistOdds), diseaseChance: pct(c.strongSkin.resistOdds) }),
  motivator: (c) => ({ ap: c.speech.boring.ap, mp: c.speech.boring.mp }),
  polymath: (c) => ({ points: c.polymath.computerPointsPerDay, channels: c.polymath.channels }),
  politician: (c) => ({ ap: c.coup.cost.ap }),
  cold_blood: (c) => ({ ap: c.coldBlood.ap, bonus: factorPct(c.coldBlood.successFactor) }),
  optimistic: (c) => ({
    ap: c.tellJoke.cost.ap,
    minMorale: c.tellJoke.morale.min,
    maxMorale: c.tellJoke.morale.max,
    minCycles: c.tellJoke.disorderPauseCycles.min,
    maxCycles: c.tellJoke.disorderPauseCycles.max,
    retellAp: c.tellJoke.retellCost.ap,
  }),
  lethargy: (c) => ({ cycles: c.lethargy.cyclesLying, ap: c.lethargy.bonusAp, capFactor: c.lethargy.maxApMultiplier }),
  panic: (c) => ({ ap: c.panic.bonusAp, mp: c.panic.bonusMp, alerts: c.panic.minAlerts }),
  mycologist: (c) => ({ spores: c.heal.effect.mycologistSpores }),
  frugivore: (c) => ({ alienFruitAp: c.frugivore.alienFruitAp, bananaAp: c.frugivore.bananaAp }),
  bodyguard: (c) => ({ ap: c.bodyguard.cost.ap, surcharge: c.bodyguard.aggressiveApSurcharge }),
  infantryman: (c) => ({ points: c.infantryman.pointsPerDay, accuracyFactor: c.infantryman.accuracyFactor }),
  maintenance_agent: (c) => ({
    engPoints: c.maintenanceAgent.pointsPerDay.eng,
    gardenPoints: c.maintenanceAgent.pointsPerDay.garden,
    cookPoints: c.maintenanceAgent.pointsPerDay.cook,
  }),
  sapper: (c) => ({ factor: c.sabotage.sapperFactor }),
  infectious_agent: (c) => ({ charges: c.spike.infectorCharges }),
  pyromane: (c) => ({ ap: c.ignite.cost.ap }),
  tough: (c) => ({ reduction: c.tough.absorb, floor: c.combatDamageFloor }),
  water_resistant: (c) => ({ ap: c.shower.cost.waterResistantAp }),
  doorman: (c) => ({ ap: c.doorman.cost.ap }),
  fungus_cook: (c) => ({ ap: c.fungalCuisine.cost.ap }),
  radio_piracy: (c) => ({ ap: c.radioPiracy.cost.ap, inRoomAp: c.radioPiracy.inRoomCost.ap }),
  nightmare: (c) => {
    const curse = c.diseases.allDiseaseStats.find((d) => d.label === "bad_luck_curse");
    return {
      ap: c.nightmare.cost.ap,
      minCycles: curse?.durationMin ?? 0,
      maxCycles: curse?.durationMax ?? 0,
      factor: c.badLuckCurse.injuryFactor,
    };
  },
  disheartening_contact: (c) => ({ ap: c.demoralize.cost.ap, morale: c.demoralize.morale }),
  epigenetics: (c) => ({ ap: c.resetSkills.cost.ap }),
  bacterial_contact: (c) => ({ ap: c.giveDisease.cost.ap }),
  phagocytosis: (c) => ({ ap: c.consumeSpore.effect.ap, hp: c.consumeSpore.effect.hp }),
  trapper: (c) => ({ ap: c.trapper.cost.ap }),
  mycellium_spirit: (c) => ({
    capBonus: c.myceliumSpirit.grow.capBonus,
    spores: c.myceliumSpirit.grow.spores,
    drawSpores: c.myceliumSpirit.tap.spores,
    drawAp: c.myceliumSpirit.tap.ap,
  }),
  massggedon: (c) => ({ ap: c.massMouldering.cost.ap, spores: c.massMouldering.spores, drain: c.massMouldering.apDrain }),
  nerondepress: (c) => ({ ap: c.neronDepress.cost.ap, cycles: c.neronDepress.freezeCycles, cooldown: c.neronDepress.cooldownCycles }),
  electro_slime: (c) => ({ ap: c.greenJelly.cost.ap }),
  defacer: (c) => ({ ap: c.delog.cost.ap }),
};

/** The values that fill a skill's effect text, for i18next interpolation. Empty for a skill whose text has no number. */
export function skillTextValues(skill: string, config: Readonly<GameConfig>): SkillTextValues {
  return VALUES[skill]?.(config as GameConfig) ?? {};
}
