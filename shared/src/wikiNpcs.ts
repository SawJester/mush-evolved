// What the wiki's NPC pages show (#893): the numbers behind what each NPC does, read from the config and the rules' own
// tables. The order in which an NPC picks what to do is code (drones.ts, schrodinger.ts, hostiles/pirate.ts, vermin.ts), so
// the wiki words it by hand (`wiki.npc.*` in wiki/src/content/i18n/), with every number filled from here. Pure: no
// state, no RNG.

import { BLUEPRINTS } from "./blueprints.ts";
import { CHARACTERS } from "./characters.ts";
import { DRONE_MAX_SERIAL } from "./droneIdentity.ts";
import { INTRUDER, PIRATE, VERMIN } from "./hostiles.ts";
import { CAT_ITEM, SUPPORT_DRONE_ITEM } from "./itemIds.ts";
import { KEPT, NEVER_TAKES, PICKUP_ORDER } from "./hostiles/pirate.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import { STATUS_NUMBERS } from "./modifiers/status/numbers.ts";
import type { CharacterId } from "./characters.ts";
import type { ItemTypeId } from "./itemIds.ts";
import type { GameConfig, RoomId } from "./types.ts";
import type { DeepReadonly, WeaponStats } from "./types/config.ts";
import { wikiUrl } from "./wiki.ts";

/** The friendly NPCs, which are items with an item page of their own too. */
export const WIKI_FRIENDLY_NPCS = [SUPPORT_DRONE_ITEM, CAT_ITEM] as const;

/** The hostile kinds that can be aboard in a normal game. */
export const WIKI_HOSTILES = [PIRATE, VERMIN] as const;
export type WikiHostileId = (typeof WIKI_HOSTILES)[number];

/** Every NPC with a page, at its id. */
export const WIKI_NPC_IDS = [...WIKI_FRIENDLY_NPCS, ...WIKI_HOSTILES] as const;
export type WikiNpcId = (typeof WIKI_NPC_IDS)[number];

/** The NPCs with no page, and why. Every NPC is here or in `WIKI_NPC_IDS` (wikiNpcs.test.ts). */
export const WIKI_NPCS_WITHOUT_PAGE: Readonly<Record<string, string>> = {
  [INTRUDER]: "Only test tools make one, so the wiki never mentions it.",
};

export const isWikiNpc = (id: string): id is WikiNpcId => (WIKI_NPC_IDS as readonly string[]).includes(id);

/** An NPC's wiki page, or undefined for something that isn't an NPC with a page. */
export const wikiNpcPage = (lang: string, id: string): string | undefined => (isWikiNpc(id) ? wikiUrl(lang, "npcs", id) : undefined);

export interface WikiDroneFacts {
  /** The rooms one lies in at the start of every game. */
  starts: { room: RoomId; count: number }[];
  /** What completing the Extra drone project adds. */
  project: { room: RoomId; count: number };
  /** Whether a blueprint builds one. */
  hasBlueprint: boolean;
  maxSerial: number;
  doorChance: number;
  extinguishChance: number;
  failureFactor: number;
  maxChance: number;
  turboChance: number;
  /**
   * The Pilot upgrade: what a ship needs for it to take off (armor above `landingArmor`), its base chance to hit, and the
   * shooting hunters that make it land early: `swarm` at once, `crowd.hunters` once it has flown `crowd.cycles` cycles.
   */
  pilot: { takeoffCharges: number; landingArmor: number; shotChance: number; crowd: { hunters: number; cycles: number }; swarm: number };
  upgrade: { scraps: number; dirtyChance: number; injuryChance: number };
  /** Base chance to repair a broken drone. */
  repairChance: number;
  /** Chance at each cycle change that a fire breaks one on the floor. */
  fireBreakChance: number;
}

export function wikiDroneFacts(config: Readonly<GameConfig>): WikiDroneFacts {
  const starts = new Map<RoomId, number>();
  for (const item of config.startItems) {
    if ("room" in item && item.type === SUPPORT_DRONE_ITEM) starts.set(item.room, (starts.get(item.room) ?? 0) + 1);
  }
  const { drones, project } = config;
  return {
    starts: [...starts].map(([room, count]) => ({ room, count })),
    project: { room: project.extraDrone.room, count: project.extraDrone.count },
    hasBlueprint: Object.values(BLUEPRINTS).some(({ makes }) => "item" in makes && makes.item === SUPPORT_DRONE_ITEM),
    maxSerial: DRONE_MAX_SERIAL,
    doorChance: config.repair.chance.DOOR!,
    extinguishChance: config.extinguish.chance,
    failureFactor: drones.failureMultiplier,
    maxChance: drones.maxChance,
    turboChance: drones.turboChance,
    pilot: {
      takeoffCharges: drones.pilot.takeoffCharges,
      landingArmor: drones.pilot.landingArmor,
      shotChance: config.patrol.shot.chance * drones.pilot.accuracyFactor,
      crowd: { ...drones.pilot.crowd },
      swarm: drones.pilot.swarm,
    },
    upgrade: { scraps: drones.upgrade.scraps, dirtyChance: drones.upgrade.dirtyChance, injuryChance: drones.upgrade.injuryChance },
    repairChance: ITEM_TYPES[SUPPORT_DRONE_ITEM]!.repairChance!,
    fireBreakChance: config.fire.breakChance,
  };
}

export interface WikiCatFacts {
  owner: CharacterId;
  room: RoomId;
  /** The chance of his favoured move, and of a random one instead. */
  favoredChance: number;
  randomChance: number;
  takeScratchChance: number;
  caressScratchChance: number;
  caressMorale: number;
  /** Characters who can't caress him (the Germaphobe trait). */
  cantCaress: CharacterId[];
  mushCaressSpores: number;
  scratchSpores: number;
  allergy: { moraleLoss: number; injuryFactor: number };
}

export function wikiCatFacts(config: Readonly<GameConfig>): WikiCatFacts {
  const { schrodinger: cat } = config;
  const modifiers = config.characterModifiers as Readonly<Partial<Record<string, readonly string[]>>>;
  return {
    owner: cat.owner as CharacterId,
    room: cat.room,
    favoredChance: cat.favoredChance,
    randomChance: 1 - cat.favoredChance,
    takeScratchChance: cat.take.injuryChance,
    caressScratchChance: cat.caress.injuryChance,
    caressMorale: cat.caress.morale,
    cantCaress: CHARACTERS.map((c) => c.id).filter((id) => modifiers[id]?.includes("germaphobe")),
    mushCaressSpores: cat.mushCaress.cost.spores,
    scratchSpores: cat.scratchSpores,
    allergy: { ...STATUS_NUMBERS.cat_allergy_disease },
  };
}

/** The hostile kinds the overview names that hold players back in their room, as a guardian does. */
export const wikiGuardingHostiles = (config: Readonly<GameConfig>): string[] => WIKI_HOSTILES.filter((kind) => config.hostiles.kinds[kind]?.guards === true);

export const isWikiHostile = (id: string): id is WikiHostileId => (WIKI_HOSTILES as readonly string[]).includes(id);

/** What every hostile has: HP, AP and MP, what it regains at each cycle change, and how many items it carries. */
export interface WikiHostileFacts {
  hp: number;
  ap: { start: number; max: number; perCycle: number };
  mp: { start: number; max: number; perCycle: number };
  slots: number;
  move: { ap: number; mp: number };
}

const statsOf = (config: Readonly<GameConfig>, kind: WikiHostileId) => config.hostiles.kinds[kind]!;

export function wikiHostileFacts(config: Readonly<GameConfig>, kind: WikiHostileId): WikiHostileFacts {
  const s = statsOf(config, kind);
  return {
    hp: s.hp,
    ap: { start: s.startAp, max: s.maxAp, perCycle: s.apPerCycle },
    mp: { start: s.startMp, max: s.maxMp, perCycle: s.mpPerCycle },
    slots: s.inventorySlots,
    move: { ap: s.move.cost.ap, mp: s.move.cost.mp },
  };
}

export interface WikiPirateFacts {
  ship: { fromDay: number; perWave: number | null; hp: number; countdown: number; pirates: number; bays: readonly RoomId[] };
  /** Its starting weapon's odds, one entry per stretch of days with the same pool (`toDay` absent on the last). */
  startWeapons: { fromDay: number; toDay?: number; odds: { item: ItemTypeId; chance: number }[] }[];
  /** What it picks up, most wanted first; it never drops the first `kept` kinds to make room. */
  pickupOrder: typeof PICKUP_ORDER;
  kept: number;
  neverTakes: readonly ItemTypeId[];
  punch: { ap: number; chance: number; inactiveChance: number };
  attackAp: number;
  /** Its weapons as its choice of one sorts them (hostiles/pirate.ts `rank`), guns aside: used on a crowd, melee, melee with charges. */
  weapons: { area: ItemTypeId[]; melee: ItemTypeId[]; chargedMelee: ItemTypeId[] };
  departAp: number;
}

export function wikiPirateFacts(config: Readonly<GameConfig>): WikiPirateFacts {
  const ship = config.hunters.types.pirate_ship;
  const stats = statsOf(config, PIRATE);
  const weapons = (stats.startWeapons ?? []).filter((w) => w.weight > 0);
  const types = Object.entries(config.weapons.types) as [ItemTypeId, DeepReadonly<WeaponStats>][];
  const pick = (match: (w: DeepReadonly<WeaponStats>) => boolean) => types.filter(([, w]) => match(w)).map(([type]) => type);
  const crowd = (w: DeepReadonly<WeaponStats>) => !!(w.area || w.selfDamage);
  const days = [...new Set(weapons.map((w) => w.fromDay))].sort((a, b) => a - b);
  return {
    ship: { fromDay: ship.fromDay, perWave: ship.maxPerWave, hp: ship.hp, countdown: ship.countdown!, pirates: ship.boarding!.count, bays: ship.boarding!.rooms },
    startWeapons: days.map((fromDay, i) => {
      const pool = weapons.filter((w) => w.fromDay <= fromDay);
      const total = pool.reduce((sum, w) => sum + w.weight, 0);
      const next = days[i + 1];
      return { fromDay, ...(next !== undefined && { toDay: next - 1 }), odds: pool.map((w) => ({ item: w.item as ItemTypeId, chance: w.weight / total })) };
    }),
    pickupOrder: PICKUP_ORDER,
    kept: KEPT,
    neverTakes: [...NEVER_TAKES] as ItemTypeId[],
    punch: { ap: config.punch.cost.ap, chance: config.punch.successChance, inactiveChance: config.punch.inactiveTargetSuccessChance },
    attackAp: config.weapons.cost.ap,
    weapons: {
      area: pick(crowd),
      melee: pick((w) => !crowd(w) && !w.gun && !!w.melee && w.charges === undefined),
      chargedMelee: pick((w) => !crowd(w) && !w.gun && !!w.melee && w.charges !== undefined),
    },
    departAp: stats.depart!.cost.ap,
  };
}

export interface WikiVerminFacts {
  incident: { sectors: readonly string[]; min: number; max: number; cooldownCycles: number };
  bite: { ap: number; chance: number; damage: number; rabiesChance: number; sporeChance: number; sporeCooldownCycles: number };
  eat: { ap: number; gainAp: number; gainMp: number; fullCycles: number };
  mateAp: number;
  birthAp: number;
  /** The chance of each litter size. */
  litters: { count: number; chance: number }[];
  /** What a Mush pays to spike one, and waits before spiking again. */
  spike: { ap: number; spores: number; cooldownCycles: number };
}

export function wikiVerminFacts(config: Readonly<GameConfig>): WikiVerminFacts {
  const { vermin: incident } = config.incidents;
  const { bite, eat, mate, birth } = statsOf(config, VERMIN).vermin!;
  const total = birth.litterWeights.reduce((sum, w) => sum + w, 0);
  return {
    incident: { sectors: incident.sectors, min: incident.count[0], max: incident.count[1], cooldownCycles: incident.cooldownCycles },
    bite: { ap: bite.cost.ap, chance: bite.successChance, damage: bite.damage, rabiesChance: bite.rabiesChance, sporeChance: bite.sporeChance, sporeCooldownCycles: bite.sporeCooldownCycles },
    eat: { ap: eat.cost.ap, gainAp: eat.gain.ap, gainMp: eat.gain.mp, fullCycles: eat.fullCycles },
    mateAp: mate.cost.ap,
    birthAp: birth.cost.ap,
    litters: birth.litterWeights.map((w, i) => ({ count: i + 1, chance: w / total })),
    spike: { ap: config.spike.cost.ap, spores: config.spike.cost.spores, cooldownCycles: config.spike.cooldownCycles },
  };
}
