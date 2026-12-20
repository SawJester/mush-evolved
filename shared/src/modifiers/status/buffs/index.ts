import type { Modifier } from "../../../modifiers.ts";
import { hasTimedStatus } from "../../../statuses.ts";
import type { PlayerState } from "../../../types.ts";
import { energize } from "./energize.ts";
import { perception } from "./perception.ts";
import { treat_disease } from "./treat_disease.ts";

/**
 * Alien fruit buff modifiers (fruits.ts): one file per buff, registered here under the buff's id and spread into
 * `MODIFIERS` via `STATUS_MODIFIERS` (../index.ts). Their countdowns stay in `player.statusCycles` (set by
 * `applyFruit`); a buff's id joins the player's modifier ids only while its countdown is positive (`activeBuffIds`),
 * so nothing is added to or removed from `player.modifiers`. Resistance isn't here: it shares `statusCycles.immune`
 * with Antic Perfume and is the `immune` status (statuses.ts `isImmune`).
 */
export const BUFF_MODIFIERS: Record<string, Modifier> = {
  treat_disease,
  energize,
  perception,
};

/** The fruit buffs running for `player` now, in registry order. */
export function activeBuffIds(player: Readonly<PlayerState>): string[] {
  const ids: string[] = [];
  if (hasTimedStatus(player, "treat_disease")) ids.push("treat_disease");
  if (hasTimedStatus(player, "energize")) ids.push("energize");
  if (hasTimedStatus(player, "perception")) ids.push("perception");
  return ids;
}
