// What the wiki's Breakage and repair page shows (#951): every way a thing breaks and how the crew learns of it, the numbers
// its sentences fill in, and one worked example of a repair's chance, read from the Repair action itself on the wiki's probe
// ship. The sentences are in `wiki.repair.*` (wiki/src/content/i18n/), so a change to breakage.ts, doors.ts, incidents.ts,
// fire.ts, reports.ts or the repair, reinforce, report or sabotage actions must update them. Pure: no state, no RNG.

import { ACTIONS } from "./actions.ts";
import type { IncidentId } from "./incidents.ts";
import { INVERTEBRATE_SHELL_ITEM, type ItemTypeId } from "./itemIds.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import { MAX_ROLLED_CHANCE } from "./modifiers.ts";
import { ITEM_MODIFIERS } from "./modifiers/items/index.ts";
import { REPAIR_TOOL } from "./modifiers/items/repair_tool.ts";
import type { GameConfig } from "./types.ts";
import { WIKI_PROBE, wikiProbeShip } from "./wikiCatalog.ts";

/** The page's id in the `mechanics` section. */
export const WIKI_REPAIR_PAGE = "repair";

/** Whether NERON names what broke: always, never, or only equipment (a fire's broken items are in the room's log). */
export type WikiBreakSeen = "neron" | "equipmentOnly" | "silent";

export interface WikiBreakCause {
  /** Worded in `wiki.repair.cause.*`, and what it breaks in `wiki.repair.breaks.*`. */
  id: string;
  seen: WikiBreakSeen;
  /** The incidents that are this cause. */
  incidents?: readonly IncidentId[];
  /** Shielding rolls to stop it. Being fortified, which refuses Sabotage, is worded apart. */
  shielded?: true;
  mush?: true;
}

/** Every way a thing breaks during a game. */
export const WIKI_BREAK_CAUSES = [
  { id: "breakdown", seen: "neron", incidents: ["equipment_breakdown"], shielded: true },
  { id: "tanks", seen: "neron", incidents: ["oxygen_leak", "fuel_leak"], shielded: true },
  { id: "overload", seen: "neron", incidents: ["electrical_overload"] },
  { id: "door", seen: "silent", incidents: ["stuck_door"] },
  { id: "fire", seen: "equipmentOnly", incidents: ["fire"] },
  { id: "explosion", seen: "silent" },
  { id: "weapon", seen: "silent" },
  { id: "sabotage", seen: "silent", mush: true },
  { id: "sabotageDoor", seen: "silent", mush: true },
  { id: "jelly", seen: "neron", mush: true },
] as const satisfies readonly WikiBreakCause[];

/** The equipment of the worked example. */
export const WIKI_REPAIR_EXAMPLE = "PILOT_MODULE";
const EXAMPLE_FAILURES = 2;

const itemTypes = Object.keys(ITEM_TYPES) as ItemTypeId[];

/** The items that raise a repair's chance when carried. */
export const WIKI_REPAIR_TOOLS: readonly ItemTypeId[] = itemTypes.filter((type) => ITEM_MODIFIERS[`${type}_item`] === REPAIR_TOOL);

/** The chance of repairing the example, step by step, as the rules work it out. */
export function wikiRepairExample(config: Readonly<GameConfig>) {
  const { state, player } = wikiProbeShip(config, { kind: "equipment", type: WIKI_REPAIR_EXAMPLE });
  state.equipment[player.room]!.find((equipment) => equipment.id === WIKI_PROBE)!.broken = true;
  const chance = () => ACTIONS.repair.chance(state, player, { type: "repair", equipment: WIKI_PROBE });

  const base = chance();
  state.failureStreaks[player.id] = { repair: EXAMPLE_FAILURES };
  const afterFailures = chance();
  player.skills = [...player.skills, "engineer"];
  const asTechnician = chance();
  state.items.push({ id: "wiki-tool", type: WIKI_REPAIR_TOOLS[0]!, at: { kind: "player", id: player.id } });
  const withTool = chance();
  return { failures: EXAMPLE_FAILURES, tool: WIKI_REPAIR_TOOLS[0]!, base, afterFailures, asTechnician, withTool };
}

/** The items whose explosion breaks things around it. An Invertebrate Shell's blast is the grenade's (invertebrateShell.ts). */
export function wikiExplosives(config: Readonly<GameConfig>): ItemTypeId[] {
  return itemTypes.filter((type) => {
    const weapon = config.weapons.types[type === INVERTEBRATE_SHELL_ITEM ? "grenade" : type];
    const outcomes = weapon ? [...weapon.hitOutcomes, ...weapon.missOutcomes] : [];
    return outcomes.some((outcome) => outcome.effects?.breakRandomItems);
  });
}

/** Every number the page's sentences fill in. Chances and factors are raw: the wiki formats them. */
export function wikiRepairNumbers(config: Readonly<GameConfig>) {
  const { repair, reinforce, engineer, maintenanceAgent } = config;
  return {
    repairAp: repair.cost.ap,
    reportAp: config.report.cost.ap,
    reinforceAp: reinforce.cost.ap,
    max: reinforce.max,
    fortifiedAt: reinforce.fortifiedAt,
    metal: reinforce.gain.metal_scraps!,
    plastic: reinforce.gain.plastic_scraps!,
    points: engineer.pointsPerDay,
    agentPoints: maintenanceAgent.pointsPerDay.eng,
    pointsCap: engineer.capPoints,
    pickDays: config.pickPointsDays,
    jellyCycles: config.greenJelly.maxCycles,
    startDoors: config.startBrokenDoors,
    chances: {
      dirty: repair.dirtyChance,
      injury: repair.injuryChance,
      door: repair.chance.DOOR!,
      most: MAX_ROLLED_CHANCE,
      reinforceChance: reinforce.chance,
      reinforceDirty: reinforce.dirtyChance,
      reinforceInjury: reinforce.injuryChance,
      fireBreak: config.fire.breakChance,
    },
    factors: {
      failure: config.failureMultiplier,
      technician: repair.engineerFactor,
      tool: repair.wrenchFactor,
    },
  };
}
