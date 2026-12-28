// What the wiki's item and equipment pages show (#680): for each type, the actions particular to it and its fixed
// numbers, read from the same tables and action classes the rules use. Which actions belong to a type is the one
// hand-kept part (`ITEM_ACTIONS`, `EQUIPMENT_ACTIONS`, owner 2026-12-20); every price, chance and number is computed
// here, so a change in config or an action's cost reaches the wiki on its next build. Nothing seeded per game is read:
// drug and alien fruit effects, hybrid draws, a book's skill or a document's text never appear (wikiCatalog.test.ts
// checks that two seeds give the same catalog).

import { baseConsume } from "./consumeEffects.ts";
import { ACTIONS, type ActionCost, type ActionType } from "./actions.ts";
import { adjustedDamageRange } from "./actions/attack.ts";
import { BLUEPRINTS, type Blueprint } from "./blueprints.ts";
import { CHARACTERS } from "./characters.ts";
import { startCharges } from "./charges.ts";
import { EQUIPMENT_TYPES } from "./equipment.ts";
import { eligibleFruitDiseases, FRUIT_BUFF_IDS, fruitValue, type FruitBuffId } from "./fruits.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import { ITEM_MODIFIERS } from "./modifiers/items/index.ts";
import { REPAIR_TOOL, REPAIR_TOOL_ACTIONS } from "./modifiers/items/repair_tool.ts";
import { createGame } from "./rules.ts";
import { weaponOutcomeWeight } from "./modifiers.ts";
import type { DeepReadonly, WeaponHitOutcome, WeaponMissOutcome, WeaponOutcomeEffects, WeaponStats } from "./types/config.ts";
import type { GameConfig, GameState, PlantState, PlayerState, Seat } from "./types.ts";
import { wikiEquipmentUrl, wikiItemGroup, wikiItemUrl, wikiPlantsUrl } from "./wiki.ts";

/** One action an item or piece of equipment gives, as the wiki lists it. */
export interface WikiActionEntry {
  readonly action: ActionType;
  /** Only offered to a Mush, or to someone with this skill (checked in wikiCatalog.test.ts). */
  readonly requires?: { readonly mush?: true; readonly skill?: string };
  /** Fields the price depends on beyond the item or equipment itself (surgery on someone else, say). */
  readonly fields?: Readonly<Record<string, string>>;
}

/** The actions particular to each item type. Taking, dropping, hiding, dismantling and sabotage are facts, not listed. */
export const ITEM_ACTIONS: Readonly<Partial<Record<ItemTypeId, readonly WikiActionEntry[]>>> = {
  super_talky: [{ action: "factory_reset" }, { action: "radio_piracy_item", requires: { mush: true, skill: "radio_piracy" } }],
  extinguisher: [{ action: "extinguish" }],
  knife: [{ action: "attack" }],
  stun_stick: [{ action: "attack" }],
  grenade: [{ action: "attack" }],
  blaster: [{ action: "attack" }],
  stun_gun: [{ action: "attack" }],
  customized_blaster: [{ action: "attack" }],
  rebel_blaster: [{ action: "attack" }],
  natamy_riffle: [{ action: "attack" }],
  sniper_riffle: [{ action: "attack" }],
  machine_gun: [{ action: "attack" }],
  missile_launcher: [{ action: "attack" }],
  medikit: [{ action: "self_heal" }],
  lunchbox: [{ action: "open_lunchbox" }],
  bandage: [{ action: "use_bandage" }],
  coffee: [{ action: "consume" }],
  uncooked_ration: [{ action: "consume" }, { action: "cook" }],
  cooked_ration: [{ action: "consume" }],
  alien_steak: [{ action: "consume" }, { action: "cook" }],
  organic_scraps: [{ action: "consume" }],
  steroids: [{ action: "consume" }],
  fruit_banana: [{ action: "consume" }, { action: "sow" }],
  camera: [{ action: "install" }],
  input_tube: [{ action: "install" }, { action: "tube_transfer" }],
  output_tube: [{ action: "install" }, { action: "tube_transfer" }],
  anti_mush_serum: [{ action: "vaccinate" }],
  spore_extractor: [{ action: "remove_spore" }],
  pheromodem: [{ action: "query_pheromodem" }],
  fuel_capsule: [{ action: "load_fuel" }, { action: "return_fuel" }],
  oxy_capsule: [{ action: "return_oxygen" }],
  metal_scraps: [{ action: "repair_hull" }],
  space_capsule: [{ action: "open_capsule" }],
  blueprint: [{ action: "build" }],
  master_blueprint: [{ action: "build" }],
  tabulator: [{ action: "print_list", requires: { skill: "hunt" } }],
  corpse: [{ action: "report_body" }, { action: "jettison" }, { action: "cook", requires: { skill: "cook" } }],
  support_drone: [{ action: "upgrade_drone", requires: { skill: "robotics" } }],
  book: [{ action: "read_book" }],
  document: [{ action: "tear" }],
  postit: [{ action: "tear" }],
  block_of_post_it: [{ action: "write_post_it" }],
  body_cat: [{ action: "caress" }, { action: "mush_caress", requires: { mush: true } }],
  alien_oil: [{ action: "ultraheal" }, { action: "inject_fuel" }],
  alien_holographic_tv: [{ action: "public_projection" }],
  hacker_kit: [{ action: "hack" }],
};

/** The actions shared by every drug, every alien fruit and every hybrid, shown on their grouped pages. */
export const DRUG_ACTIONS: readonly WikiActionEntry[] = [{ action: "consume" }];
export const ALIEN_FRUIT_ACTIONS: readonly WikiActionEntry[] = [{ action: "consume" }, { action: "sow" }, { action: "graft", requires: { skill: "botanic" } }];
export const HYBRID_ACTIONS: readonly WikiActionEntry[] = [{ action: "consume" }, { action: "sow" }];

/** The actions on a planted hydropot, shown on the Plants page. */
export const PLANT_ACTIONS: readonly WikiActionEntry[] = [{ action: "water" }, { action: "treat" }, { action: "graft", requires: { skill: "botanic" } }];

/** The actions particular to each equipment type, terminal actions included. */
export const EQUIPMENT_ACTIONS: Readonly<Partial<Record<string, readonly WikiActionEntry[]>>> = {
  ASTRO_MODULE: [{ action: "access" }, { action: "scan_planet" }, { action: "analyze_planet" }, { action: "delete_planet" }],
  BEAT_BOX: [{ action: "listen_jukebox" }, { action: "check_jukebox" }],
  BED: [{ action: "lie_down" }],
  SOFA: [{ action: "lie_down" }],
  COFFEE_DISPENSER: [{ action: "dispense" }],
  COMBUSTION_CHAMBER_ACCESS: [{ action: "check_combustion" }, { action: "load_fuel" }, { action: "unload_fuel" }],
  COM_CENTER: [
    { action: "access" },
    { action: "contact_sol" },
    { action: "decode_rebel" },
    { action: "contact_xyloph" },
    { action: "update_neron" },
    { action: "contact_signal" },
    { action: "close_deal" },
    { action: "refuse_signal" },
    { action: "radio_piracy", requires: { mush: true, skill: "radio_piracy" } },
  ],
  DRUG_DISP: [{ action: "access" }, { action: "dispense_drug" }],
  DYNARCADE: [{ action: "play_arcade" }],
  FUEL_TANK: [{ action: "take_fuel" }, { action: "return_fuel" }],
  OXYGEN_TANK: [{ action: "take_oxygen" }, { action: "return_oxygen" }],
  ICARUS_COMMAND: [{ action: "board_icarus" }],
  KITCHEN: [{ action: "cook" }],
  MYCOSCAN: [{ action: "check_spores" }],
  NERON_BIOS_TERM: [{ action: "access" }, { action: "set_bios" }],
  NERON_CORE: [{ action: "access" }, { action: "start_project_session" }, { action: "project" }, { action: "coup", requires: { skill: "politician" } }],
  NEROX_MACHINE: [{ action: "print_blueprint" }],
  PATROL_INTERFACE: [{ action: "takeoff" }],
  PATROL_COMMAND: [{ action: "patrol_attack" }, { action: "land" }, { action: "land_on_planet" }],
  PASIPHAE_COMMAND: [{ action: "collect_scrap" }, { action: "land" }, { action: "land_on_planet" }],
  PILGRED: [{ action: "access" }, { action: "repair_pilgred" }],
  PILOT_MODULE: [
    { action: "access" },
    { action: "travel" },
    { action: "turn_ship" },
    { action: "leave_orbit" },
    { action: "return_to_sol" },
    { action: "travel_to_eden" },
    { action: "set_launch_key" },
  ],
  PLANT_CONTROLLER: [{ action: "access" }],
  RESEARCH_LAB: [{ action: "access" }, { action: "research" }, { action: "spoil_research", requires: { mush: true } }, { action: "contaminate", requires: { mush: true, skill: "sapper" } }],
  SHOWER: [{ action: "shower" }],
  SUPER_CALC: [{ action: "access" }, { action: "compute_eden" }],
  SURGERY_POD: [{ action: "surgery", fields: { target: "other" } }],
  TURRET_COMMAND: [{ action: "access" }, { action: "turret_attack" }],
};

/** Equipment with no wiki page: the cheat room's testing machine (#170). */
const HIDDEN_EQUIPMENT: ReadonlySet<string> = new Set(["SUPERKUBE"]);

/** Item types with a page of their own: everything but the grouped families and types with no effect yet. */
export function wikiItemTypes(): ItemTypeId[] {
  return (Object.keys(ITEM_TYPES) as ItemTypeId[]).filter((t) => !wikiItemGroup(t) && !ITEM_TYPES[t].notImplemented);
}

/** Equipment types with a page. */
export function wikiEquipmentTypes(): string[] {
  return Object.keys(EQUIPMENT_TYPES).filter((t) => !HIDDEN_EQUIPMENT.has(t));
}

/**
 * The wiki page for an item as a view shows it, or undefined when it has none (a type with no effect yet): a hydropot with
 * a plant in it links to that species on the Plants page, a grouped type to its place on the family's page.
 */
export function wikiItemPage(lang: string, item: { type: string; plant?: { species: string } | undefined }): string | undefined {
  if (item.plant) return wikiPlantsUrl(lang, item.plant.species);
  const known = wikiItemGroup(item.type) !== undefined || (wikiItemTypes() as string[]).includes(item.type);
  return known ? wikiItemUrl(lang, item.type) : undefined;
}

/** The wiki page for an equipment type, or undefined when it has none. */
export function wikiEquipmentPage(lang: string, type: string): string | undefined {
  return wikiEquipmentTypes().includes(type) ? wikiEquipmentUrl(lang, type) : undefined;
}

/** A blueprint recipe as the wiki lists it: what it makes and the items it uses up, each type once with its count. */
export interface WikiBlueprint {
  key: string;
  makes: Blueprint["makes"];
  needs: { type: ItemTypeId; count: number }[];
}

/** Every recipe a blueprint can carry (`BLUEPRINTS`), in their order there. */
export function wikiBlueprints(): WikiBlueprint[] {
  return Object.entries(BLUEPRINTS).map(([key, b]) => {
    const counts = new Map<ItemTypeId, number>();
    for (const type of b.needs) counts.set(type, (counts.get(type) ?? 0) + 1);
    return { key, makes: b.makes, needs: [...counts].map(([type, count]) => ({ type, count })) };
  });
}

/** An action as the wiki shows it: its base price for a crew member with no skills or traits, and its odds below 1. */
export interface WikiAction {
  action: ActionType;
  ap: number;
  mp: number;
  /** Chance of success, 0 to 1, when below 1. */
  chance?: number;
  requires?: WikiActionEntry["requires"];
}

/** The id the probed item or equipment gets in the neutral state. */
export const WIKI_PROBE = "wiki-probe";

/**
 * The neutral ship every price is read on: two humans with no skills, no traits and no start items, the first in a
 * room, built from the given config (the wiki passes the default one). Built once per config and seed; `seed` only
 * matters to the test that shows it changes nothing.
 */
const neutralShips = new WeakMap<object, Map<number, GameState>>();
function neutralShip(base: Readonly<GameConfig>, seed: number): GameState {
  const bySeed = neutralShips.get(base) ?? new Map<number, GameState>();
  neutralShips.set(base, bySeed);
  let state = bySeed.get(seed);
  if (!state) {
    const config: GameConfig = { ...base, characterModifiers: {}, startInventory: [], startItems: [], startSkills: [], mushCount: 1 };
    const seats: Seat[] = ["p0", "p1", "p2"].map((id, i) => ({ id, name: id, isBot: false, character: CHARACTERS[i]!.id }));
    state = createGame(seats, config, seed, { p0: "human", p1: "human" });
    bySeed.set(seed, state);
  }
  return JSON.parse(JSON.stringify(state)) as GameState;
}

type Probe = { kind: "item"; type: ItemTypeId; plant?: PlantState } | { kind: "equipment"; type: string };

/** A neutral ship with the probed thing in the first player's hands, or in their room. Exported for the test. */
export function wikiProbeShip(config: Readonly<GameConfig>, probe: Probe, seed = 1): { state: GameState; player: PlayerState } {
  const state = neutralShip(config, seed);
  const player = state.players[0]!;
  if (probe.kind === "item") {
    state.items.push({ id: WIKI_PROBE, type: probe.type, at: { kind: "player", id: player.id }, ...(probe.plant ? { plant: { ...probe.plant } } : {}) });
  }
  else state.equipment[player.room] = [...(state.equipment[player.room] ?? []), { id: WIKI_PROBE, type: probe.type }];
  return { state, player };
}

/** The action priced on the probe ship: it names the probe wherever an action names an item or equipment. */
export function wikiProbeAction(entry: WikiActionEntry, other: string): Record<string, unknown> {
  const fields = Object.fromEntries(Object.entries(entry.fields ?? {}).map(([k, v]) => [k, v === "other" ? other : v]));
  return { type: entry.action, item: WIKI_PROBE, equipment: WIKI_PROBE, weapon: WIKI_PROBE, ...fields };
}

function priced(config: Readonly<GameConfig>, probe: Probe, entries: readonly WikiActionEntry[], seed: number): WikiAction[] {
  return entries.map((entry) => {
    const { state, player } = wikiProbeShip(config, probe, seed);
    const def = ACTIONS[entry.action] as unknown as {
      cost(s: GameState, p: PlayerState, a: unknown): ActionCost;
      adjustment(s: GameState, p: PlayerState, a: unknown): { ap: number; mp: number };
      chance(s: GameState, p: PlayerState, a: unknown): number;
    };
    const action = { target: player.id, ...wikiProbeAction(entry, state.players[1]!.id) };
    const cost = def.cost(state, player, action);
    const adjust = def.adjustment(state, player, action);
    const chance = def.chance(state, player, action);
    return {
      action: entry.action,
      ap: cost.ap - adjust.ap,
      mp: cost.mp - adjust.mp,
      ...(chance < 1 ? { chance } : {}),
      ...(entry.requires ? { requires: entry.requires } : {}),
    };
  });
}

/** Facts every item and equipment page shows besides its actions. */
interface CommonFacts {
  /** Dismantling it: AP, scrap left, odds. */
  dismantle?: { ap: number; metal: number; plastic: number; extra: readonly ItemTypeId[]; chance: number };
  /** A Mush can sabotage it, for this many AP. */
  sabotage?: { ap: number };
}

export interface WikiItemFacts extends CommonFacts {
  actions: WikiAction[];
  consume?: { ap: number; mp: number; satiety: number; morale: number; hp: number };
  perishable: boolean;
  heavy: boolean;
  cook?: { into: ItemTypeId; chefOnly: boolean };
  hyperfreeze?: { into: ItemTypeId };
  charges?: number;
  weapon?: {
    damage: readonly [number, number];
    accuracy: number;
    area: boolean;
    melee: boolean;
    consumed: boolean;
    /** HP the attacker loses on every hit (rocket launcher, grenade). */
    selfDamage?: readonly [number, number];
    hitOutcomes: WikiWeaponOutcome[];
    missOutcomes: WikiWeaponOutcome[];
  };
  /** Can be picked up. */
  canTake: boolean;
  breakable: boolean;
  /** Breaking it destroys it instead of leaving it broken. */
  destroyedWhenBroken: boolean;
  /** Chance a Repair fixes it when broken (before tools and skills), when it can be repaired. */
  repairChance?: number;
  critical: boolean;
  /**
   * A repair tool (wrench, alien bottle opener): each one carried multiplies the odds of these actions by `factor`.
   * Their odds depend on what they are done to, so only the price is given.
   */
  repairTool?: { factor: number; actions: WikiAction[] };
}

export interface WikiEquipmentFacts extends CommonFacts {
  actions: WikiAction[];
  dispenses?: ItemTypeId;
  bed: boolean;
  shower: boolean;
  terminal: boolean;
  title?: string;
  builtOnly: boolean;
}

/**
 * One way a weapon's hit or miss can turn out (`WeaponStats.hitOutcomes` / `missOutcomes`): its share of hits (or
 * misses) for an attacker with no skills, and with Shooter (`gunman`) on a firearm, both through the rules'
 * `weaponOutcomeWeight`; whether it is a critical or a fumble; the damage a hit rolls (none when it kills outright;
 * `mushDamage` against a Mush); and its other effects as the rules apply them (`applyOutcomeEffects`).
 */
export interface WikiWeaponOutcome {
  chance: number;
  shooterChance?: number;
  critical: boolean;
  fumble: boolean;
  damage?: readonly [number, number];
  mushDamage?: readonly [number, number];
  effects: DeepReadonly<WeaponOutcomeEffects>;
}

function weaponOutcomes(config: Readonly<GameConfig>, type: ItemTypeId, weapon: DeepReadonly<WeaponStats>, kind: "hit" | "miss", seed: number): WikiWeaponOutcome[] {
  const { state, player } = wikiProbeShip(config, { kind: "item", type }, seed);
  const shooter: PlayerState = { ...player, skills: [...player.skills, "gunman"] };
  const list: readonly DeepReadonly<WeaponHitOutcome | WeaponMissOutcome>[] = kind === "hit" ? weapon.hitOutcomes : weapon.missOutcomes;
  const shares = (p: PlayerState) => {
    const weights = list.map((o) =>
      weaponOutcomeWeight(o.weight, { state, player: p, weapon, kind, critical: "critical" in o && o.critical === true, fumble: "fumble" in o && o.fumble === true }),
    );
    const total = weights.reduce((sum, w) => sum + w, 0);
    return weights.map((w) => w / total);
  };
  const base = shares(player);
  const withShooter = weapon.gun ? shares(shooter) : undefined;
  return list.map((o, i) => {
    const effects = o.effects ?? {};
    const rolls = kind === "hit" && !(effects.instantKill === "target" && !weapon.area);
    return {
      chance: base[i]!,
      ...(withShooter ? { shooterChance: withShooter[i]! } : {}),
      critical: "critical" in o && o.critical === true,
      fumble: "fumble" in o && o.fumble === true,
      ...(rolls ? { damage: adjustedDamageRange(weapon.damage, effects) } : {}),
      ...(rolls && weapon.mushDamage ? { mushDamage: adjustedDamageRange(weapon.mushDamage, effects) } : {}),
      effects,
    };
  });
}

const apOf = (config: Readonly<GameConfig>, probe: Probe, action: ActionType, seed: number) => priced(config, probe, [{ action }], seed)[0]!.ap;

/** An item type's page facts. A grouped type gets its group's actions. */
export function wikiItemFacts(config: Readonly<GameConfig>, type: ItemTypeId, seed = 1): WikiItemFacts {
  const t = ITEM_TYPES[type];
  const probe: Probe = { kind: "item", type };
  const group = wikiItemGroup(type);
  const entries = group === "drug" ? DRUG_ACTIONS : group === "alien_fruit" ? ALIEN_FRUIT_ACTIONS : group === "hybrid" ? HYBRID_ACTIONS : (ITEM_ACTIONS[type] ?? []);
  const weapon = config.weapons.types[type];
  const consume = t.drug ? null : baseConsume(config, type);
  const canTake = t.canTake !== false;
  return {
    actions: priced(config, probe, entries, seed),
    // A drug's real effects are drawn per ship; its table entry is only a placeholder.
    ...(consume ? { consume } : {}),
    perishable: t.perishable === true,
    heavy: t.heavy === true,
    ...(t.cook ? { cook: { into: t.cook.into, chefOnly: t.cook.chefOnly === true } } : {}),
    ...(t.hyperfreeze ? { hyperfreeze: { into: t.hyperfreeze.into } } : {}),
    ...(startCharges(config, type) !== undefined ? { charges: startCharges(config, type) } : {}),
    ...(weapon
      ? {
          weapon: {
            damage: weapon.damage,
            accuracy: weapon.accuracy,
            area: weapon.area === true,
            melee: weapon.melee === true,
            consumed: weapon.consumed === true,
            ...(weapon.selfDamage ? { selfDamage: weapon.selfDamage } : {}),
            hitOutcomes: weaponOutcomes(config, type, weapon, "hit", seed),
            missOutcomes: weaponOutcomes(config, type, weapon, "miss", seed),
          },
        }
      : {}),
    canTake,
    breakable: t.canBreak === true,
    destroyedWhenBroken: t.canBreak === true && t.isDestroyedWhenBroken === true,
    ...(t.canBreak && t.repairChance !== undefined ? { repairChance: t.repairChance } : {}),
    critical: t.critical === true || t.supercritical === true,
    ...(t.dismantle
      ? {
          dismantle: {
            ap: apOf(config, probe, "dismantle", seed),
            metal: t.dismantle.metal,
            plastic: t.dismantle.plastic,
            extra: t.dismantle.extra ?? [],
            chance: t.dismantle.chance ?? config.dismantle.successChance,
          },
        }
      : {}),
    ...(t.canBeSabotaged && t.canBreak ? { sabotage: { ap: apOf(config, probe, "sabotage", seed) } } : {}),
    ...(ITEM_MODIFIERS[`${type}_item`] === REPAIR_TOOL
      ? {
          repairTool: {
            factor: config.repair.wrenchFactor,
            actions: priced(config, probe, REPAIR_TOOL_ACTIONS.map((action) => ({ action })), seed).map(({ chance: _, ...a }) => a),
          },
        }
      : {}),
  };
}

/** An equipment type's page facts. */
export function wikiEquipmentFacts(config: Readonly<GameConfig>, type: string, seed = 1): WikiEquipmentFacts {
  const e = EQUIPMENT_TYPES[type]!;
  const probe: Probe = { kind: "equipment", type };
  return {
    actions: priced(config, probe, EQUIPMENT_ACTIONS[type] ?? [], seed),
    ...(e.dispenses ? { dispenses: e.dispenses } : {}),
    bed: e.bed === true,
    shower: e.shower === true,
    terminal: e.terminal === true,
    ...(e.title ? { title: e.title } : {}),
    builtOnly: e.builtOnly === true,
    ...(e.dismantle
      ? {
          dismantle: {
            ap: apOf(config, probe, "dismantle", seed),
            metal: e.dismantle.metal,
            plastic: e.dismantle.plastic,
            extra: e.dismantle.extra ?? [],
            chance: e.dismantle.chance ?? config.dismantle.successChance,
          },
        }
      : {}),
    ...(e.canBeSabotaged ? { sabotage: { ap: apOf(config, probe, "sabotage", seed) } } : {}),
  };
}

/** The hydropot, with a grown banana plant in it: the probe the plant actions are priced on. */
export const WIKI_PLANT_PROBE = { kind: "item", type: "tree_pot", plant: { species: "fruit_banana", age: null, thirst: 0, sick: false } } as const satisfies Probe;

export interface WikiPlantFacts {
  actions: WikiAction[];
  /** Grow times fixed for every game, by species (the banana's); alien and hybrid ones are drawn per ship. */
  growCycles: Readonly<Partial<Record<ItemTypeId, number>>>;
  /** Oxygen each producing plant adds per day, in this room only. */
  oxygen: { perPlant: number; room: string };
  /** Cycles an untreated sick plant lives. */
  diseaseDeathCycles: number;
}

/** The Plants page's facts. */
export function wikiPlantFacts(config: Readonly<GameConfig>, seed = 1): WikiPlantFacts {
  const botany = config.botany;
  return {
    actions: priced(config, WIKI_PLANT_PROBE, PLANT_ACTIONS, seed),
    growCycles: { ...botany.growCycles },
    oxygen: { perPlant: botany.oxygenPerPlant, room: botany.gardenRoom },
    diseaseDeathCycles: botany.diseaseDeathCycles,
  };
}

/** One effect an alien fruit species can draw, with what it adds to the species' score. */
export interface WikiFruitStat {
  stat: "ap" | "morale" | "hp";
  amount: number;
  score: number;
}

/**
 * Everything an alien fruit species can draw at launch and how its score works (`drawFruits`, `config.botany.fruits`):
 * the pool, never which species drew what.
 */
export interface WikiAlienFruitPool {
  /** At most one per stat, or none (score 0). */
  stats: WikiFruitStat[];
  buffs: { id: FruitBuffId; score: number }[];
  maxBuffs: number;
  /** A disease's score at the lowest and highest chance: `[atMaxChance, atMinChance]`, the more negative first. */
  diseases: { id: string; score: readonly [number, number] }[];
  maxDiseases: number;
  /** Chance per meal of each disease, 0 to 1. */
  chance: readonly [number, number];
  /** Cycles after the meal a disease arrives. */
  delay: readonly [number, number];
  /** A species is re-drawn until its total score is in this range. */
  scoreRange: readonly [number, number];
  growCyclesPerPoint: number;
  /** How a hybrid inherits from its two parents (`drawHybrid`, `config.botany.graft`). */
  hybrid: {
    /** Chance each parent buff and disease is kept. */
    keepChance: number;
    maxBuffs: number;
    maxDiseases: number;
    scoreRange: readonly [number, number];
    maxGrowCycles: number;
  };
}

/** The Alien fruit page's pool and score system, read from config and scored by the rules' own `fruitValue`. */
export function wikiAlienFruitPool(config: Readonly<GameConfig>): WikiAlienFruitPool {
  const cfg = config.botany.fruits;
  const none = { ap: 0, morale: 0, hp: 0, buffs: [], diseases: [] };
  const [minOdds, maxOdds] = cfg.diseaseOdds;
  const diseaseScore = (id: string, odds: number) => fruitValue(cfg, { ...none, diseases: [{ id, odds: odds / 100 }] });
  return {
    stats: [
      ...cfg.ap.map((o) => ({ stat: "ap" as const, amount: o.ap, score: fruitValue(cfg, { ...none, ap: o.ap }) })),
      ...cfg.morale.map((o) => ({ stat: "morale" as const, amount: o.morale, score: fruitValue(cfg, { ...none, morale: o.morale }) })),
      ...cfg.hp.map((o) => ({ stat: "hp" as const, amount: o.hp, score: fruitValue(cfg, { ...none, hp: o.hp }) })),
    ],
    buffs: FRUIT_BUFF_IDS.map((id) => ({ id, score: fruitValue(cfg, { ...none, buffs: [id] }) })),
    maxBuffs: Math.min(cfg.maxSpecials, FRUIT_BUFF_IDS.length),
    diseases: eligibleFruitDiseases(config).map(([id]) => ({ id, score: [diseaseScore(id, maxOdds), diseaseScore(id, minOdds)] as const })),
    maxDiseases: Math.min(cfg.maxDiseases, eligibleFruitDiseases(config).length),
    chance: [minOdds / 100, maxOdds / 100],
    delay: [cfg.diseaseDelay[0], cfg.diseaseDelay[1]],
    scoreRange: [cfg.valueRange[0], cfg.valueRange[1]],
    growCyclesPerPoint: cfg.growCyclesPerPoint,
    hybrid: {
      keepChance: config.botany.graft.keepChance,
      maxBuffs: config.botany.graft.maxBuffs,
      maxDiseases: config.botany.graft.maxDiseases,
      scoreRange: [config.botany.graft.valueRange[0], config.botany.graft.valueRange[1]],
      maxGrowCycles: config.botany.graft.maxGrowCycles,
    },
  };
}
