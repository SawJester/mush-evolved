import type { Modifier } from "../../../modifiers.ts";
import type { GameState, PlayerState } from "../../../types.ts";
import { energize } from "./energize.ts";
import { perception } from "./perception.ts";
import { treat_disease } from "./treat_disease.ts";

/**
 * Alien fruit buff modifiers (fruits.ts): one file per buff, registered here under the buff's id and spread into
 * `MODIFIERS` via `STATUS_MODIFIERS` (../index.ts). Their timers stay on the player (`energizeUntil` and the like, set
 * by `applyFruit`); a buff's id joins the player's modifier ids only while its timer runs (`activeBuffIds`), so nothing
 * is added to or removed from `player.modifiers`. Resistance isn't here: it shares `immuneUntil` with Antic Perfume and
 * is the `immune` status (statuses.ts `isImmune`).
 */
export const BUFF_MODIFIERS: Record<string, Modifier> = {
  treat_disease,
  energize,
  perception,
};

/**
 * The fruit buffs running for `player` now, in registry order. Treat Disease counts through its last cycle
 * (`cycle <= treatDiseaseUntil`): its only hook runs at the cycle change that ends that cycle.
 */
export function activeBuffIds(state: Readonly<Pick<GameState, "cycle">>, player: Readonly<PlayerState>): string[] {
  const ids: string[] = [];
  if (player.treatDiseaseUntil !== undefined && state.cycle <= player.treatDiseaseUntil) ids.push("treat_disease");
  if (player.energizeUntil !== undefined && state.cycle < player.energizeUntil) ids.push("energize");
  if (player.perceptionUntil !== undefined && state.cycle < player.perceptionUntil) ids.push("perception");
  return ids;
}
