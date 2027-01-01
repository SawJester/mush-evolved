// What the wiki's Dirtiness page shows (#911): every action that can make a player dirty with its chance, the actions a
// dirty player can't do, and the numbers its sentences fill in. The chances come from every class in `ACTIONS`, so a new
// dirty action reaches the page by itself. How dirt works is worded in `wiki.dirtiness.*` (wiki/src/content/i18n/), so a
// change to dirt.ts, actions/shower.ts, extract_spore.ts, mass_mouldering.ts or `returnExpedition` must update it.

import { ACTIONS, type ActionType } from "./actions.ts";
import { CLEAN_EXTRACTION } from "./cleanExtraction.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { STATUS_NUMBERS } from "./modifiers/status/numbers.ts";
import type { GameConfig, GameState, PlayerState, RoomId } from "./types.ts";
import { WIKI_ACTIONS_LEFT_OUT } from "./wikiActions.ts";
import { WIKI_PROBE, wikiProbeAction, wikiProbeShip } from "./wikiCatalog.ts";
import { wikiEquipmentRooms } from "./wikiRooms.ts";

/** The page's id in the `mechanics` section. */
export const WIKI_DIRTINESS_PAGE = "dirtiness";

/** The actions refused to a dirty player, in the page's order. `wikiDirtiness.test.ts` fails on one missing from both lists. */
export const WIKI_DIRTY_REFUSED: readonly ActionType[] = [
  "research",
  "spoil_research",
  "start_project_session",
  "project",
  "scan_planet",
  "analyze_planet",
  "contact_sol",
  "decode_rebel",
  "contact_xyloph",
  "update_neron",
  "compute_eden",
];

/** The actions that look at whether a player is dirty but aren't in the refused list, and why. */
export const WIKI_DIRTY_LEFT_OUT: Readonly<Partial<Record<ActionType, string>>> = {
  graft: "Not refused: it fails. Too specific for this page (owner, 2027-01-01); the Botany page says it.",
  extract_spore: "Makes the Mush dirty; the page says it in its Mush section.",
  mass_mouldering: "Makes everyone dirty; the page says it in its Mush section.",
  shower: "Removes the dirt.",
};

/** Actions whose chance depends on what they are done to have one row per case. */
export type WikiDirtyCase = { kind: "weapon"; weapon: ItemTypeId } | { kind: "self" } | { kind: "other" };

export interface WikiDirtyAction {
  action: ActionType;
  /** Before skills, disorders and curses, 0 to 1. */
  chance: number;
  mush: boolean;
  case?: WikiDirtyCase;
}

/** Reading an action's dirt chance, whatever its type. */
interface Dirtying {
  dirtChance(state: GameState, player: PlayerState, action: unknown): number;
}

/** The actions whose `dirtChance` reads its target (the test checks there are no others). */
export const WIKI_DIRTY_BY_TARGET: readonly ActionType[] = ["attack", "surgery"];

function attackRows(config: Readonly<GameConfig>): WikiDirtyAction[] {
  const def = ACTIONS.attack as unknown as Dirtying;
  return (Object.keys(config.weapons.types) as ItemTypeId[]).map((weapon) => {
    const { state, player } = wikiProbeShip(config, { kind: "item", type: weapon });
    const action = { type: "attack", weapon: WIKI_PROBE, target: state.players[1]!.id };
    return { action: "attack", chance: def.dirtChance(state, player, action), mush: false, case: { kind: "weapon", weapon } };
  });
}

function surgeryRows(config: Readonly<GameConfig>): WikiDirtyAction[] {
  const def = ACTIONS.surgery as unknown as Dirtying;
  const { state, player } = wikiProbeShip(config, { kind: "equipment", type: "SURGERY_POD" });
  const chanceOn = (target: string) => def.dirtChance(state, player, { type: "surgery", target });
  return [
    { action: "surgery", chance: chanceOn(player.id), mush: false, case: { kind: "self" } },
    { action: "surgery", chance: chanceOn(state.players[1]!.id), mush: false, case: { kind: "other" } },
  ];
}

/** Every action that can make whoever does it dirty, the likeliest first. */
export function wikiDirtyActions(config: Readonly<GameConfig>): WikiDirtyAction[] {
  const { state, player } = wikiProbeShip(config, { kind: "equipment", type: "SHOWER" });
  const plain = (Object.keys(ACTIONS) as ActionType[])
    .filter((action) => WIKI_ACTIONS_LEFT_OUT[action] === undefined && !WIKI_DIRTY_BY_TARGET.includes(action))
    .map((action): WikiDirtyAction => {
      const def = ACTIONS[action] as unknown as Dirtying;
      const chance = def.dirtChance(state, player, wikiProbeAction({ action }, player.id));
      return { action, chance, mush: ACTIONS[action].mushOnly };
    });
  const rows = [...plain, ...attackRows(config), ...surgeryRows(config)];
  return rows.filter((row) => row.chance > 0).sort((a, b) => b.chance - a.chance);
}

/** The diseases that make whoever has them dirty at a cycle change, with the chance each time. */
export const WIKI_DIRTY_DISEASES: readonly { id: string; chance: number }[] = [
  { id: "fungal_infection_disease", chance: 1 },
  { id: "gastroenteritis_disease", chance: 1 },
  { id: "flu_disease", chance: STATUS_NUMBERS.flu_disease.dirtChance },
  { id: "rejuvenation_disease", chance: STATUS_NUMBERS.rejuvenation_disease.dirtChance },
  { id: "skin_inflammation_disease", chance: STATUS_NUMBERS.skin_inflammation_disease.dirtChance },
];

/** The diseases and injury that make someone vomit: on entering a room (`enter`, the chance) and after eating food (`eats`). */
export const WIKI_VOMITING: readonly { id: string; enter?: number; eats?: true }[] = [
  { id: "liver_disfunction_injury", enter: STATUS_NUMBERS.liver_disfunction_injury.vomitChance, eats: true },
  { id: "gastroenteritis_disease", enter: STATUS_NUMBERS.gastroenteritis_disease.vomitChance, eats: true },
  { id: "flu_disease", enter: STATUS_NUMBERS.flu_disease.vomitChance, eats: true },
  { id: "acid_reflux_disease", eats: true },
  { id: "food_poisoning_disease", enter: STATUS_NUMBERS.food_poisoning_disease.vomitChance },
  { id: "slight_nausea_disease", enter: STATUS_NUMBERS.slight_nausea_disease.vomitChance },
];

/** The status a starting Mush extracts spores cleanly with. */
export const WIKI_CLEAN_EXTRACTION_STATUS = CLEAN_EXTRACTION;

export interface WikiDirtinessNumbers {
  /** What each multiplies an action's chance by. */
  factors: { expert: number; addiction: number; badLuck: number };
  expeditionChance: number;
  showerRooms: RoomId[];
  showerAp: number;
  soapAp: number;
  waterResistantAp: number;
  mushDamage: number;
  skinDamage: number;
  aquaphobia: { ap: number; morale: number };
  thalasso: { chance: number; hp: number; morale: number; mp: number };
}

/** Every number the page's sentences fill in. Chances are raw: the wiki formats them. */
export function wikiDirtinessNumbers(config: Readonly<GameConfig>): WikiDirtinessNumbers {
  const { shower, aquaphobia } = config;
  return {
    factors: { expert: config.expert.factor, addiction: config.sud.dirtFactor, badLuck: config.badLuckCurse.dirtFactor },
    expeditionChance: config.expedition.dirtyChance,
    showerRooms: wikiEquipmentRooms(config, "SHOWER").map(({ room }) => room),
    showerAp: shower.cost.ap,
    soapAp: shower.cost.soapDiscountAp,
    waterResistantAp: shower.cost.waterResistantAp,
    mushDamage: shower.effect.mushDamage,
    skinDamage: STATUS_NUMBERS.skin_inflammation_disease.showerDamage,
    aquaphobia: { ap: aquaphobia.apSurcharge, morale: aquaphobia.moraleLoss },
    thalasso: config.project.thalasso,
  };
}
