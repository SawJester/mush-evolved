// How to fight a fire, for the wiki's fire incident page (#952): the ways to put one out with their price, odds and risks,
// read from the action classes on the wiki's probe ship, and the numbers its sentences fill in. The sentences are in
// `wiki.fire.*` (wiki/src/content/i18n/), so a change to fire.ts, invertebrateShell.ts, drones.ts or the extinguish, report
// and ignite actions must update them. A new caller of `startFire` belongs in the page's list of what starts a fire.

import { ACTIONS, type ActionType } from "./actions.ts";
import { EXTINGUISHER_ITEM } from "./itemIds.ts";
import type { SkillId } from "./skills.ts";
import type { GameConfig, GameState, PlayerState } from "./types.ts";
import { WIKI_PROBE, wikiProbeShip } from "./wikiCatalog.ts";

interface FireActionEntry {
  action: ActionType;
  /** The skill the player has in this row. */
  skill?: SkillId;
}

/** Extinguish for anyone, then for a Firefighter, then the Firefighter's own action. */
const FIRE_ACTIONS: readonly FireActionEntry[] = [
  { action: "extinguish" },
  { action: "extinguish", skill: "fireman" },
  { action: "extinguish_manually", skill: "fireman" },
];

export interface WikiFireAction extends FireActionEntry {
  ap: number;
  chance: number;
  dirtyChance: number;
  injuryChance: number;
}

/** What pricing an action needs, whatever its type. */
interface Priced {
  cost(state: GameState, player: PlayerState, action: unknown): { ap: number };
  chance(state: GameState, player: PlayerState, action: unknown): number;
  dirtChanceMods(state: GameState, player: PlayerState, action: unknown): number;
  injuryChanceMods(state: GameState, player: PlayerState, action: unknown): number;
}

/** The ways to put a fire out, on a first try. */
export function wikiFireActions(config: Readonly<GameConfig>, seed = 1): WikiFireAction[] {
  return FIRE_ACTIONS.map((entry) => {
    const { state, player } = wikiProbeShip(config, { kind: "item", type: EXTINGUISHER_ITEM }, seed);
    state.fires.push(player.room);
    if (entry.skill) player.skills = [...player.skills, entry.skill];
    const def = ACTIONS[entry.action] as unknown as Priced;
    const action = { type: entry.action, item: WIKI_PROBE };
    return {
      ...entry,
      ap: def.cost(state, player, action).ap,
      chance: def.chance(state, player, action),
      dirtyChance: def.dirtChanceMods(state, player, action),
      injuryChance: def.injuryChanceMods(state, player, action),
    };
  });
}

/** Every number the fire sentences fill in. The chance is raw: the wiki formats it. */
export function wikiFireNumbers(config: Readonly<GameConfig>) {
  return {
    reportAp: config.report.cost.ap,
    igniteAp: config.ignite.cost.ap,
    compelledAp: config.pyromania.igniteAp,
    /** What each miss in a row multiplies the next chance by, for both actions (a test checks they agree). */
    failureFactor: config.extinguish.manual.failureMultiplier,
    sprinklersChance: config.project.autoWatering.extinguishChance,
    gardenRoom: config.botany.gardenRoom,
  };
}
