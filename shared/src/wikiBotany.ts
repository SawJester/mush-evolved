// What the wiki's botany page shows (#907): the botany actions with their price and risks, read from the action classes on
// the wiki's probe ship, the numbers its sentences fill in, and the NERON projects that affect plants. How plants work is
// worded in `wiki.botany.*` (wiki/src/content/i18n/), so a change to botany.ts, sharedPlants.ts or the four actions must
// update it. Nothing drawn per game is here: an alien or hybrid plant's grow time is never given.

import { ACTIONS, type ActionType } from "./actions.ts";
import type { ProjectId } from "./projects.ts";
import type { GameConfig, GameState, PlayerState } from "./types.ts";
import { PLANT_ACTIONS, WIKI_PLANT_PROBE, wikiProbeAction, wikiProbeShip, type WikiActionEntry } from "./wikiCatalog.ts";

/** Every action that grows or looks after a plant. A gardening point pays for any of them. */
export const BOTANY_ACTIONS: readonly WikiActionEntry[] = [{ action: "sow" }, ...PLANT_ACTIONS];

export interface WikiBotanyAction {
  action: ActionType;
  ap: number;
  dirtyChance: number;
  injuryChance: number;
  requires?: WikiActionEntry["requires"];
}

/** What pricing an action needs, whatever its type. */
interface Priced {
  cost(state: GameState, player: PlayerState, action: unknown): { ap: number };
  dirtChanceMods(state: GameState, player: PlayerState, action: unknown): number;
  injuryChanceMods(state: GameState, player: PlayerState, action: unknown): number;
}

/** The botany actions' prices and risks, for a player with no skill and no gardening point. */
export function wikiBotanyActions(config: Readonly<GameConfig>, seed = 1): WikiBotanyAction[] {
  const { state, player } = wikiProbeShip(config, WIKI_PLANT_PROBE, seed);
  return BOTANY_ACTIONS.map((entry) => {
    const def = ACTIONS[entry.action] as unknown as Priced;
    const action = wikiProbeAction(entry, player.id);
    return {
      action: entry.action,
      ap: def.cost(state, player, action).ap,
      dirtyChance: def.dirtChanceMods(state, player, action),
      injuryChance: def.injuryChanceMods(state, player, action),
      ...(entry.requires && { requires: entry.requires }),
    };
  });
}

/** The terminal that shows the plants, and that most of these projects need. */
export const WIKI_PLANT_TERMINAL = "PLANT_CONTROLLER";

/** The NERON projects that affect plants. The game's own description of each says whether it needs the Hydroponics center. */
export const WIKI_PLANT_PROJECTS = [
  "EXTRA_HYDROPONPOTS",
  "HYDROPONIC_INCUBATOR",
  "HEAT_LAMP",
  "PARASITE_ELIM",
] as const satisfies readonly ProjectId[];

/** Every number the botany page's sentences fill in. Chances are raw: the wiki formats them. */
export function wikiBotanyNumbers(config: Readonly<GameConfig>) {
  const { botany, greenThumb, maintenanceAgent } = config;
  return {
    bananaCycles: botany.growCycles.fruit_banana!,
    cyclesPerDay: config.cyclesPerDay,
    oxygen: botany.oxygenPerPlant,
    deathCycles: botany.diseaseDeathCycles,
    points: botany.pointsPerDay,
    agentPoints: maintenanceAgent.pointsPerDay.garden,
    pointsCap: botany.capPoints,
    pickDays: config.pickPointsDays,
    gardenRoom: botany.gardenRoom,
    terminalStartsBroken: config.startBrokenEquipment.includes(WIKI_PLANT_TERMINAL),
    chances: {
      headStart: greenThumb.graftHeadStart,
      recover: greenThumb.recoverChance,
      graftDirty: botany.graft.dirtyChance,
    },
  };
}
