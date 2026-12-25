// What eating or drinking an item type does to a human, as numbers: the item table's `consume` plus the ship-wide
// bonuses (Sirius's ration AP, Guarana Cappuccino's coffee AP). `ConsumeAction.apply` and `viewFor` both read the
// ship-wide part from here, so the effect badges can't drift from what eating does (#734). Keyed by item type only,
// never by an item instance, so nothing about one item (spores, spoilage) shows. Personal adjustments (Tapeworm's
// `mealApGain`, HP and AP caps, the Mush branch) stay in `apply`.

import { rationApBonus } from "./comms.ts";
import type { DrugEffect } from "./drugs.ts";
import type { FruitEffect } from "./fruits.ts";
import { hybridParents, STEROIDS_ITEM, type ItemTypeId } from "./itemIds.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import { RESEARCH_COMPLETE } from "./research.ts";
import type { DeepReadonly, GameConfig, GameState } from "./types.ts";

export type ConsumeStat = "ap" | "mp" | "satiety" | "morale" | "hp";

/** A consumable's resource changes; a stat with no change is left out. */
export type StatDeltas = Partial<Record<ConsumeStat, number>>;

export interface ShipWideConsume {
  ap: number;
  mp: number;
  satiety: number;
  morale: number;
  hp: number;
}

/** Extra AP from ship-wide bonuses: Sirius's on rations, Guarana Cappuccino's on coffee. Read once per view. */
interface ShipBonuses {
  rationAp: number;
  coffeeAp: number;
}

function shipBonuses(state: Readonly<GameState>): ShipBonuses {
  return {
    rationAp: rationApBonus(state, "cooked_ration"),
    coffeeAp: (state.research.GUARANA_CAPUCCINO ?? 0) >= RESEARCH_COMPLETE ? state.config.research.guaranaExtraAp : 0,
  };
}

/** What `type` gives before any bonus: the item table's `consume`, with the steroids' MP from config. Null if it isn't consumable. */
export function baseConsume(config: DeepReadonly<GameConfig>, type: ItemTypeId): ShipWideConsume | null {
  const consume = ITEM_TYPES[type]?.consume;
  if (!consume) return null;
  return {
    ap: consume.ap,
    mp: type === STEROIDS_ITEM ? config.research.steroidsMp : (consume.mp ?? 0),
    satiety: consume.satiety,
    morale: consume.morale ?? 0,
    hp: consume.hp ?? 0,
  };
}

function withBonuses(config: DeepReadonly<GameConfig>, type: ItemTypeId, bonuses: ShipBonuses): ShipWideConsume | null {
  const base = baseConsume(config, type);
  if (!base) return null;
  const ration = type === "uncooked_ration" || type === "cooked_ration";
  return { ...base, ap: base.ap + (ration ? bonuses.rationAp : 0) + (type === "coffee" ? bonuses.coffeeAp : 0) };
}

/** `type`'s base `consume` plus the ship-wide bonuses, before drugs, fruits and anything personal; null if it isn't consumable. */
export function shipWideConsume(state: Readonly<GameState>, type: ItemTypeId): ShipWideConsume | null {
  return withBonuses(state.config, type, shipBonuses(state));
}

function deltasOf(
  base: ShipWideConsume,
  drug: Pick<DrugEffect, "ap" | "mp" | "morale"> | undefined,
  fruit: Pick<FruitEffect, "ap" | "morale" | "hp"> | undefined,
): StatDeltas {
  const amounts: ShipWideConsume = {
    ap: base.ap + (drug?.ap ?? 0) + (fruit?.ap ?? 0),
    mp: base.mp + (drug?.mp ?? 0),
    satiety: base.satiety,
    morale: base.morale + (drug?.morale ?? 0) + (fruit?.morale ?? 0),
    hp: base.hp + (fruit && fruit.hp > 0 ? fruit.hp : 0), // `applyFruit` heals only a positive amount
  };
  const out: StatDeltas = {};
  for (const stat of CONSUME_STATS) if (amounts[stat] !== 0) out[stat] = amounts[stat];
  return out;
}

const CONSUME_STATS: readonly ConsumeStat[] = ["ap", "mp", "satiety", "morale", "hp"];

/**
 * What a human with no personal modifiers gets from `type`: `shipWideConsume` plus the drug's and fruit's effects when
 * given (the caller passes only the ones the viewer may know). Null if it isn't consumable.
 */
export function humanConsumeDeltas(
  state: Readonly<GameState>,
  type: ItemTypeId,
  drug?: Pick<DrugEffect, "ap" | "mp" | "morale">,
  fruit?: Pick<FruitEffect, "ap" | "morale" | "hp">,
): StatDeltas | null {
  const base = shipWideConsume(state, type);
  return base && deltasOf(base, drug, fruit);
}

/** Consumable types every view lists: all but graft hybrids, whose ids reveal which pairs exist (#438). */
const LISTED_TYPES: readonly ItemTypeId[] = (Object.keys(ITEM_TYPES) as ItemTypeId[]).filter((type) => ITEM_TYPES[type]?.consume && hybridParents(type) === null);

/**
 * Every consumable type's `humanConsumeDeltas`, with drug and fruit effects only where `drugs` / `fruits` (what the
 * viewer may see) have them: `view.consumeEffects`. A graft hybrid is listed only once `fruits` reveals it.
 */
export function consumeEffectsView(
  state: Readonly<GameState>,
  drugs: Readonly<Record<string, DrugEffect>> | null,
  fruits: Readonly<Record<string, FruitEffect>> | null,
): Partial<Record<ItemTypeId, StatDeltas>> {
  const bonuses = shipBonuses(state);
  const out: Partial<Record<ItemTypeId, StatDeltas>> = {};
  const add = (type: ItemTypeId) => {
    const base = withBonuses(state.config, type, bonuses);
    if (base) out[type] = deltasOf(base, drugs?.[type], fruits?.[type]);
  };
  for (const type of LISTED_TYPES) add(type);
  for (const type of Object.keys(fruits ?? {})) if (hybridParents(type) !== null) add(type as ItemTypeId);
  return out;
}
