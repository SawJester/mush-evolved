// The rule numbers in the game's descriptions other than skill effects (skillText.ts has those): statuses, projects,
// research, items, equipment, actions, and the other lines that state a rule (#801). The strings (web/src/locales/*/
// game.json) hold `{{placeholders}}`, never typed numbers. `fillEffectText` fills them all when a catalog is loaded, in
// the game (web/src/i18n/index.ts) and the wiki (wiki/src/game.ts), so nothing that shows such a string has to pass its
// numbers, and no raw placeholder can get through. Placeholders it has no value for ({{name}}, {{count}}) are left for
// the caller. web/src/i18n/effectText.test.ts checks the strings against this table.
//
// A chance or a factor is given as its whole percentage; the string adds the `%`. A list reads as "1 and 5".

import { ITEM_TYPES, OXYGEN_PER_CAPSULE } from "./itemTypes.ts";
import { PRESELECTION } from "./config.ts";
import { PLAYLIST_OFFSETS } from "./jukebox.ts";
import { MAX_ROLLED_CHANCE } from "./modifiers.ts";
import { STATUS_NUMBERS as N } from "./modifiers/status/numbers.ts";
import { PILGRED_GLORY_STEP } from "./pilgred.ts";
import { RESEARCH_GLORY, type ResearchId } from "./research.ts";
import { factorPct, pct } from "./textNumbers.ts";
import type { DeepReadonly, GameConfig } from "./types.ts";

export type EffectTextValues = Readonly<Record<string, number | readonly number[]>>;

type ValueFn = (c: DeepReadonly<GameConfig>) => EffectTextValues;

/** A status's own numbers as text values: `…Chance` and `…Factor` as percentages, the rest as they are. */
function numbersOf(id: keyof typeof N): Record<string, number> {
  return Object.fromEntries(
    Object.entries(N[id]).map(([name, value]) => [name, name.endsWith("Chance") ? pct(value) : name.endsWith("Factor") ? factorPct(value) : value]),
  );
}

/** How long a disease, injury or curse lasts. */
function duration(c: DeepReadonly<GameConfig>, id: string): { min: number; max: number } {
  const stats = c.diseases.allDiseaseStats.find((d) => d.label === id);
  return { min: stats?.durationMin ?? 0, max: stats?.durationMax ?? 0 };
}

/** What finishing a research gives every living human. */
const researchGlory = (id: ResearchId): ValueFn => (c) => {
  const cause = RESEARCH_GLORY[id];
  return { points: cause ? c.glory[cause].points : 0 };
};

const rawRationMorale = -(ITEM_TYPES.uncooked_ration.consume?.morale ?? 0);
const countOf = (items: readonly string[], type: string) => items.filter((i) => i === type).length;
const buffs = (c: DeepReadonly<GameConfig>) => c.botany.fruits.buffs;

/** The statuses, for `status.desc.<id>` and its variants (`status.descOther`, `status.descCycles`). */
const STATUS_VALUES: Readonly<Record<string, ValueFn>> = {
  // Lying down has no status text of its own; the bed's and the stat cards' use its number.
  ...Object.fromEntries((Object.keys(N) as (keyof typeof N)[]).filter((id) => id !== "lying_down").map((id) => [id, () => numbersOf(id)])),
  // Traits
  pacifist: (c) => ({ ap: c.pacifist.aggressiveApSurcharge }),
  antisocial: (c) => ({ morale: c.antisocial.moraleLoss }),
  germaphobe: (c) => ({ morale: c.germaphobe.moraleLoss }),
  mankind_only_hope: (c) => ({ morale: c.mankindOnlyHope.moraleLossCut }),
  wheelchair: (c) => ({ mp: c.wheelchair.conversionMpPenalty, seconds: c.wheelchair.helpDelayMs / 1000 }),
  // Other statuses
  outcast: (c) => ({ penalty: factorPct(c.anathema.successFactor) }),
  protecting: (c) => ({ ap: c.bodyguard.aggressiveApSurcharge }),
  protected: (c) => ({ ap: c.bodyguard.aggressiveApSurcharge }),
  pregnant: (c) => ({ morale: c.share.pregnancy.deathMoraleLoss }),
  energize: (c) => ({ mp: buffs(c).energize.extraMpPerConversion }),
  perception: (c) => ({ bonus: factorPct(buffs(c).perception.factor) }),
  cold_blooded: (c) => ({ bonus: factorPct(c.coldBlood.successFactor) }),
  independent: (c) => ({ bonus: factorPct(c.independent.successFactor) }),
  terrible_visions: (c) => ({ morale: c.premonition.moralePerStack }),
  determination: () => ({ chance: pct(MAX_ROLLED_CHANCE) }),
  hopeless: (c) => ({ hp: c.abnegation.hpPerCycle }),
  bad_luck_curse: (c) => {
    const { min, max } = duration(c, "bad_luck_curse");
    return { factor: c.badLuckCurse.injuryFactor, minCycles: min, maxCycles: max };
  },
  inactive: (c) => ({ hours: c.inactivity.inactiveAfterHours, punchChance: pct(c.punch.inactiveTargetSuccessChance) }),
  super_inactive: (c) => ({ hours: c.inactivity.superAfterHours }),
  coma: (c) => ({ cycles: c.vaccine.comaCycles }),
  // Disorders
  agoraphobia_disorder: ({ agoraphobia: a }) => ({ crowd: a.crowd, morale: a.moraleLoss, ap: a.apSurcharge, mp: a.mpSurcharge }),
  kleptophobia_disorder: (c) => ({ ap: c.kleptophobia.dropAp, morale: c.kleptophobia.moraleLoss }),
  pyromania_disorder: ({ pyromania: p }) => ({
    maxMorale: p.maxMoraleLoss,
    penalty: factorPct(p.extinguishFactor),
    ap: p.igniteAp,
    cycles: p.compelledCycles,
    morale: p.moraleLoss,
  }),
  aquaphobia_disorder: (c) => ({ ap: c.aquaphobia.apSurcharge, morale: c.aquaphobia.moraleLoss }),
  kinesiophobia_disorder: (c) => ({ morale: c.kinesiophobia.moraleLoss }),
  scopophobia_disorder: (c) => ({ penalty: factorPct(c.scopophobia.successFactor) }),
  sud_disorder: ({ sud }) => ({
    maxMorale: sud.maxMoraleLoss,
    penalty: factorPct(sud.successFactor),
    mishapBonus: factorPct(sud.injuryFactor),
    morale: sud.extraMoraleLoss,
    cycles: sud.drugPauseCycles,
  }),
  // Diseases and injuries with a number from the config, or one that reads another way
  cat_allergy_disease: () => ({ moraleLoss: N.cat_allergy_disease.moraleLoss, injuryFactor: N.cat_allergy_disease.injuryFactor }),
  gastroenteritis_disease: (c) => ({ ...numbersOf("gastroenteritis_disease"), pilotAp: c.patrol.sickPilotingApSurcharge }),
  slight_nausea_disease: (c) => ({ ...numbersOf("slight_nausea_disease"), pilotAp: c.patrol.sickPilotingApSurcharge }),
  space_rabies_disease: (c) => ({ hpLoss: c.spaceRabies.cycleDamage, biteChance: pct(c.spaceRabies.biteChance), ...numbersOf("space_rabies_disease") }),
  tapeworm_disease: (c) => ({
    satietyLoss: N.tapeworm_disease.satietyLoss,
    hungryCycles: c.hunger.tapewormHungryAfterCycles,
    mealAp: pct(N.tapeworm_disease.mealApFactor),
  }),
  stiff_neck_injury: (c) => ({ cycles: duration(c, "stiff_neck_injury").max }),
  third_degree_90_injury: () => ({ ...numbersOf("third_degree_90_injury"), ...numbersOf("third_degree_50_injury") }),
};

const treatDisease: ValueFn = (c) => ({ extraCycles: N.treat_disease.extraCycles, cycles: buffs(c).treat_disease.cycles });
const energize: ValueFn = (c) => ({ mp: buffs(c).energize.extraMpPerConversion, cycles: buffs(c).energize.cycles });
const resistance: ValueFn = (c) => ({ cycles: buffs(c).resistance.cycles });
const perception: ValueFn = (c) => ({ bonus: factorPct(buffs(c).perception.factor), cycles: buffs(c).perception.cycles });
const jokeMorale: ValueFn = (c) => ({ minMorale: c.tellJoke.morale.min, maxMorale: c.tellJoke.morale.max });
const lunchbox: ValueFn = (c) => ({ rations: c.lunchbox.charges });
const lockbox: ValueFn = (c) => ({ capsules: c.lockbox.capacity });
const drugCycles: ValueFn = (c) => ({ cycles: c.drugDispenser.resetCycles });
const sporeSucker: ValueFn = (c) => ({ hp: c.sporeSucker.effect.damage });
const heal: ValueFn = (c) => ({ hp: c.heal.effect.hp });
const bandage: ValueFn = (c) => ({ hp: c.bandage.effect.hp });
const fragments: ValueFn = (c) => ({ fragments: c.eden.compute.fragments });
const share: ValueFn = (c) => ({ morale: c.share.effect.morale });
const determined: ValueFn = () => ({ chance: pct(MAX_ROLLED_CHANCE) });
const logistics: ValueFn = (c) => ({ ap: c.logistics.ap });
const followShare: ValueFn = (c) => ({ followShare: pct(c.hunters.followShare) });

/** Per group of the catalog, then per key in it, the text's values. A string without a rule number isn't listed. */
const GROUPS: Readonly<Record<string, Readonly<Record<string, ValueFn>>>> = {
  "status.desc": STATUS_VALUES,
  "status.descOther": STATUS_VALUES,
  "status.descCycles": STATUS_VALUES,
  "projects.desc": {
    PATROL_SHIP_LAUNCHER: (c) => ({ ap: c.project.patrolShipLauncher.takeoffApDiscount }),
    PATROLSHIP_BLASTER_GUN: (c) => ({ damage: c.project.patrolShipBlasterGun.extraDamage }),
    PATROLSHIP_EXTRA_AMMO: (c) => ({ charges: c.project.patrolShipExtraAmmo.extraCharges }),
    TURRET_EXTRA_FIRERATE: (c) => ({ factor: c.project.turretExtraFirerate.rechargeMultiplier }),
    QUANTUM_SENSORS: (c) => ({ scanBonus: pct(c.project.quantumSensors.scanChanceBonus), sectors: c.project.quantumSensors.extraSectors }),
    CHIPSET_ACCELERATION: (c) => ({ ap: c.project.chipsetAcceleration.scanApDiscount }),
    ICARUS_LARGER_BAY: (c) => ({ seats: c.expedition.largerBayCrew - c.expedition.maxCrew }),
    NERON_PROJECT_THREAD: (c) => ({ progress: c.project.neronParticipation.percent }),
    ARMOUR_CORRIDOR: (c) => ({ damage: c.project.armourCorridor.damageReduction }),
    PLASMA_SHIELD: (c) => ({ absorb: c.ship.plasmaShield.absorbPercent, projectAbsorb: c.ship.plasmaShield.projectAbsorbPercent }),
    EXTRA_HYDROPONPOTS: (c) => ({ pots: c.project.extraHydropots.count }),
    HYDROPONIC_INCUBATOR: (c) => ({ factor: c.project.hydroponicIncubator.growthMultiplier }),
    HEAT_LAMP: (c) => ({ chance: pct(c.project.heatLamp.extraFruitChance) }),
    AUTO_WATERING: (c) => ({ chance: pct(c.project.autoWatering.extinguishChance) }),
    RADAR_TRANS_VOID: (c) => ({ ap: c.project.radarTransVoid.apDiscount }),
    FOOD_RETAILER: ({ project: { foodRetailer } }) => ({ inputs: countOf(foodRetailer.items, "input_tube"), outputs: countOf(foodRetailer.items, "output_tube") }),
    DISMANTLING: (c) => ({ scraps: c.project.dismantling.count }),
    FISSION_COFFEE_ROASTER: (c) => ({ cycles: c.project.fissionCoffeeRoaster.cycles.filter((cycle) => !c.dispense.coffeeCycles.includes(cycle)) }),
    TRAIL_REDUCER: (c) => ({ reduction: factorPct(c.project.trailReducer.followMultiplier) }),
    CALL_OF_DIRTY: ({ project: { dynarcade: d } }) => ({
      ap: d.cost.ap,
      chance: pct(d.successChance),
      missFactor: d.failureMultiplier,
      morale: d.morale,
      injuryChance: pct(d.injuryChance),
    }),
    BEAT_BOX: (c) => ({ ap: c.jukebox.cost.ap, morale: c.jukebox.morale }),
    THALASSO: ({ project: { thalasso } }) => ({ chance: pct(thalasso.chance), hp: thalasso.hp, morale: thalasso.morale, mp: thalasso.mp }),
    FLOOR_HEATING: (c) => ({ reduction: factorPct(c.project.floorHeating.injuryFactor) }),
    NOISE_REDUCER: (c) => ({ ap: c.project.noiseReducer.maxAp }),
    NERON_TARGETING_ASSIST: (c) => ({ bonus: factorPct(c.project.neronTargetingAssist.accuracyFactor) }),
    OXY_MORE: (c) => ({ chance: pct(c.project.oxyMore.saveChance) }),
    BRIC_BROC: (c) => ({ chance: pct(c.project.bricBroc.preventChance) }),
    NEROX: (c) => ({ ap: c.project.nerox.cost.ap }),
  },
  "research.desc": {
    DRUG_DISPENSER: drugCycles,
    STEROIDS: (c) => ({ steroids: c.research.steroidsYield, mp: c.research.steroidsMp }),
    FUNGUS_SCRAMBLER: (c) => ({ chance: pct(c.hunters.meridonScramblerChance) }),
    CONSTIPASPORE_SERUM: (c) => ({ ap: c.spores.constipasporeExtraAp }),
    MYCO_ALARM: (c) => ({ alarms: c.research.mycoAlarmYield }),
    SPORE_EXTRACTOR: sporeSucker,
    MYCO_DIALECT: researchGlory("MYCO_DIALECT"),
    MUSH_BREEDING_SYSTEM: researchGlory("MUSH_BREEDING_SYSTEM"),
    MUSH_BREEDS: researchGlory("MUSH_BREEDS"),
    MUSH_PREDATOR: researchGlory("MUSH_PREDATOR"),
    HEALING_OINTMANT: (c) => ({ hp: c.heal.effect.ointmentBonusHp }),
    NCC_LENS: (c) => ({ lenses: c.research.nccLensYield }),
    GUARANA_CAPUCCINO: (c) => ({ ap: c.research.guaranaExtraAp }),
    MUSHOPHAGE_BACTERIA: (c) => ({ capacity: c.infection.capacity + c.infection.mushophageBonus, baseCapacity: c.infection.capacity }),
    ANTISPORE_GAZ: (c) => ({ spores: c.spores.antisporeReduction }),
    SUPER_CALC: fragments,
  },
  research: { basicsWork: (c) => ({ ap: c.research.cost.ap }) },
  actionDescriptions: {
    compute_eden: fragments,
    leave_orbit: (c) => ({ fuel: c.navigation.leaveOrbit.fuel }),
    inject_fuel: (c) => ({ fuel: c.alienOil.fuel }),
    return_oxygen: () => ({ oxygen: OXYGEN_PER_CAPSULE }),
    contact_sol: (c) => ({ morale: c.comms.sol.firstLinkMorale }),
    scan_planet: (c) => ({ planets: c.astro.maxPlanets }),
    repair_hull: (c) => ({ hull: c.hullRepair.amount }),
    reinforce: ({ reinforce: r }) => ({ metal: r.gain.metal_scraps ?? 0, plastic: r.gain.plastic_scraps ?? 0, max: r.max, fortifiedAt: r.fortifiedAt }),
    upgrade_drone: (c) => ({ scraps: c.drones.upgrade.scraps }),
    green_jelly: (c) => ({ maxCycles: c.greenJelly.maxCycles }),
    open_lunchbox: lunchbox,
    play_arcade: (c) => ({ morale: c.project.dynarcade.morale }),
    listen_jukebox: (c) => ({ morale: c.jukebox.morale }),
    check_jukebox: () => ({ cycles: PLAYLIST_OFFSETS.length }),
    dispense_drug: drugCycles,
    caress: (c) => ({ morale: c.schrodinger.caress.morale }),
    mush_caress: (c) => ({ spores: c.schrodinger.mushCaress.cost.spores }),
    dtt: share,
    stt: share,
    extract_spore: (c) => ({ spores: c.spores.effect.spores, max: c.spores.max }),
    consume_spore: (c) => ({ ap: c.consumeSpore.effect.ap, hp: c.consumeSpore.effect.hp }),
    spike: (c) => ({ capacity: c.infection.capacity, cycles: c.spike.cooldownCycles }),
    mass_mouldering: (c) => ({ spores: c.massMouldering.spores, ap: c.massMouldering.apDrain }),
    neron_depress: (c) => ({ cycles: c.neronDepress.freezeCycles, cooldown: c.neronDepress.cooldownCycles }),
    demoralize: (c) => ({ morale: c.demoralize.morale }),
    grow_fairy_ring: (c) => ({ spores: c.myceliumSpirit.grow.spores, capBonus: c.myceliumSpirit.grow.capBonus }),
    tap_fairy_ring: (c) => ({ spores: c.myceliumSpirit.tap.spores }),
    nightmare: (c) => {
      const { min, max } = duration(c, "bad_luck_curse");
      return { minCycles: min, maxCycles: max, factor: c.badLuckCurse.injuryFactor };
    },
    lie_down: (c) => ({ ap: N.lying_down.ap, morale: c.shrink.lyingMorale }),
    protect: (c) => ({ ap: c.bodyguard.aggressiveApSurcharge }),
    accommodate: (c) => ({ minutes: c.accommodate.offerMs / 60_000 }),
    heal,
    self_heal: heal,
    vaccinate: (c) => ({ cycles: c.vaccine.comaCycles }),
    use_bandage: bandage,
    public_projection: (c) => ({ morale: c.holoTv.morale }),
    remove_spore: sporeSucker,
    interrogate: (c) => ({ hp: c.interrogate.damage }),
    chitchat: (c) => ({ morale: c.chitchat.morale }),
    tell_joke: jokeMorale,
    retell_joke: jokeMorale,
    fungal_vision: (c) => ({ morale: c.fungalVision.moraleCost }),
    premonition: (c) => ({ morale: c.premonition.moraleCost, perStack: c.premonition.moralePerStack }),
    comfort: (c) => ({ morale: c.comfort.morale }),
    anathema: (c) => ({ penalty: factorPct(c.anathema.successFactor) }),
    issue_mission: (c) => ({ ap: c.commanderMission.apGranted }),
    fiery_speech: (c) => ({ morale: c.speech.fiery.morale }),
    boring_speech: (c) => ({ mp: c.speech.boring.mp }),
    become_determined: determined,
    ceasefire: (c) => ({ cycles: c.ceasefire.durationCycles }),
    warp_to_planet: followShare,
  },
  itemDescriptions: {
    stun_stick: (c) => ({ charges: c.weapons.types.stun_stick!.charges!, recharge: c.weapons.gunRechargePerCycle }),
    stun_gun: ({ weapons: w }) => ({ damage: w.types.stun_gun!.damage[1], charges: w.types.stun_gun!.charges!, recharge: w.gunRechargePerCycle }),
    blaster: (c) => ({ charges: c.weapons.types.blaster!.charges! }),
    customized_blaster: ({ weapons: { types } }) => ({ blasters: types.customized_blaster!.expoStrength / types.blaster!.expoStrength }),
    machine_gun: (c) => ({ charges: c.weapons.types.machine_gun!.charges! }),
    lunchbox,
    lockbox,
    bandage,
    soap: (c) => ({ ap: c.shower.cost.soapDiscountAp }),
    spore_extractor: sporeSucker,
    rolling_boulder: (c) => ({ mp: c.rollingBoulder.extraMpPerConversion }),
    super_map: fragments,
    plastenite_armor: (c) => ({ damage: c.plasteniteArmor.absorb }),
    scooter: (c) => ({ mp: c.scooter.extraMpPerConversion }),
    oscilloscope: (c) => ({ factor: c.oscilloscope.repairFactor }),
    insectoid_shell: (c) => ({ factor: c.invertebrateShell.turretDamageFactor }),
    drill: (c) => ({ factor: c.expedition.gear.drill.fuelFactor }),
    trad_module: (c) => ({ factor: c.expedition.gear.babel.artifactFactor }),
  },
  equipmentDescriptions: {
    BED: () => ({ ap: N.lying_down.ap }),
    STELLAR_ANTENNA: (c) => ({ ap: c.antenna.brokenApSurcharge }),
    DRUG_DISP: (c) => ({ renewals: c.drugDispenser.resetCycles.length }),
  },
  itemAttr: {
    mushCatDesc: (c) => ({ levels: c.schrodinger.scratchSpores }),
    spoil_hazardousDesc: (c) => ({ chance: pct(c.spoilage.sickChance.hazardous) }),
    spoil_decomposingDesc: (c) => ({ chance: pct(c.spoilage.sickChance.decomposing) }),
    shieldDesc: (c) => ({ fortifiedAt: c.reinforce.fortifiedAt }),
    customizedDesc: ({ weapons: { types } }) => ({ strength: types.customized_blaster!.expoStrength - types.blaster!.expoStrength }),
  },
  "inspect.fruitBuffs": { treat_disease: treatDisease, energize, resistance, perception },
  "inspect.fruitBuffTips": { treat_disease: treatDisease, energize, resistance, perception },
  "stat.info": {
    ap: (c) => ({ ap: c.apPerCycle, bedAp: N.lying_down.ap, totalAp: c.apPerCycle + N.lying_down.ap }),
    hp: (c) => ({
      dailyHeal: c.dailyHeal,
      heal: c.heal.effect.hp,
      healAp: c.heal.cost.apOther,
      selfHeal: c.heal.effect.hp,
      selfHealAp: c.heal.cost.apSelf,
      hungryCycles: c.hunger.hungryAfterCycles,
      hungerHp: c.hunger.hpPerCycle,
      showerHp: c.shower.effect.mushDamage,
    }),
    morale: (c) => ({
      daily: c.moralePerDay,
      dailyWithChun: c.moralePerDay - c.mankindOnlyHope.moraleLossCut,
      comfort: c.comfort.morale,
      lying: c.shrink.lyingMorale,
      speech: c.speech.fiery.morale,
      rawRation: rawRationMorale,
    }),
  },
  "stat.satietyInfo.help": {
    fill: () => ({ ration: ITEM_TYPES.cooked_ration.consume?.satiety ?? 0, snack: ITEM_TYPES.coffee.consume?.satiety ?? 0 }),
    where: () => ({ rawRation: rawRationMorale }),
  },
  "resources.sporesInfo": { spend: (c) => ({ spikeSpores: c.spike.cost.spores }) },
  "titles.effects": { commander: (c) => ({ ap: c.commanderMission.apGranted }) },
  "glory.paths": { PILGRED_MOTHER: () => ({ step: PILGRED_GLORY_STEP }) },
  "comms.xyloph": {
    SCHOOL_MANUALS: (c) => ({ books: c.comms.xyloph.schoolBooks }),
    WORKSHOP_MANUALS: (c) => ({ blueprints: c.comms.xyloph.workshopBlueprints }),
  },
  "comms.rebels.WOLF": { effect: (c) => ({ points: c.glory.REBEL_WOLF.points }) },
  "comms.rebels.SIRIUS": { effect: (c) => ({ ap: c.comms.rebel.siriusRationAp }) },
  "comms.rebels.CENTAURI": { effect: (c) => ({ strength: c.expedition.centauri.bonus }) },
  "comms.rebels.KALADAAN": { effect: (c) => ({ morale: c.comms.rebel.kaladaanMorale }) },
  "comms.rebels.CYGNI": { effect: (c) => ({ morale: c.comms.rebel.cygniMorale, damage: c.comms.rebel.cygniPatrolDamage }) },
  command: {
    basicsFuel: (c) => ({ max: c.ship.combustion.max }),
    basicsArrive: (c) => ({ ...followShare(c), fuel: c.navigation.leaveOrbit.fuel }),
  },
  "tips.rest": { body: () => ({ ap: N.lying_down.ap }) },
  "tips.neronProjects": { body: (c) => ({ offered: c.project.offerCount, others: c.project.offerCount - 1 }) },
  "tips.fuelLeaveOrbit": { body: (c) => ({ fuel: c.navigation.leaveOrbit.fuel }) },
  "skills.desc": { observant: (c) => ({ ap: c.observant.searchApDiscount, chance: pct(c.observant.revealChance) }) },
  drugDispenser: { none: drugCycles },
  topBar: { preselectionAbout: () => ({ day: PRESELECTION.endsOn.day, cycle: PRESELECTION.endsOn.cycle }) },
  logEvent: {
    becameDetermined: determined,
    coldDiseaseMpLost: () => ({ mp: N.cold_disease.mpLoss }),
    creativeRefund: (c) => ({ ap: c.creative.refundAp }),
    logisticsGave: logistics,
    logisticsGot: logistics,
  },
};

/** Every group and its keys (plural and gendered forms count as their plain key), for the tests. */
export const EFFECT_TEXT_KEYS: readonly string[] = Object.entries(GROUPS).flatMap(([group, keys]) => Object.keys(keys).map((key) => `${group}.${key}`));

/** The values that fill the string at `key` (`projects.desc.BRIC_BROC`), or an empty object when it states no rule number. */
export function effectTextValues(key: string, config: DeepReadonly<GameConfig>): EffectTextValues {
  const dot = key.lastIndexOf(".");
  const group = GROUPS[key.slice(0, dot)];
  const name = key.slice(dot + 1);
  if (!group) return {};
  const find = (id: string) => (Object.hasOwn(group, id) ? group[id] : undefined);
  return (find(name) ?? find(name.replace(/(_(female|male))?(_(zero|one|two|few|many|other))?$/, "")))?.(config) ?? {};
}

/** A copy of a loaded catalog with every rule number filled in, written as `language` writes numbers and lists. */
export function fillEffectText<T extends object>(catalog: T, language: string, config: DeepReadonly<GameConfig>): T {
  const number = new Intl.NumberFormat(language);
  const list = new Intl.ListFormat(language);
  const written = (value: number | readonly number[]) => (typeof value === "number" ? number.format(value) : list.format(value.map((v) => number.format(v))));
  const visit = (node: object, path: string): object =>
    Object.fromEntries(
      Object.entries(node).map(([name, child]: [string, unknown]) => {
        const key = path + name;
        if (typeof child === "object" && child !== null) return [name, visit(child, `${key}.`)];
        if (typeof child !== "string" || !child.includes("{{")) return [name, child];
        const values = effectTextValues(key, config);
        return [name, child.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, id: string) => (Object.hasOwn(values, id) ? written(values[id]!) : whole))];
      }),
    );
  return visit(catalog, "") as T;
}
