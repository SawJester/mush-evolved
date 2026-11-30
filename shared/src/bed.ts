import { logPublic, withoutActor } from "./log.ts";
import type { GameState, PlayerState } from "./types.ts";

/**
 * Gets you out of bed. Any other character action does it (owner, 2026-10-17), from the moment it is queued
 * (owner, 2026-10-18); ending your cycle is not one. So does the bed going away (a dismantled sofa).
 */
export function getUp(actor: PlayerState): void {
  actor.modifiers = actor.modifiers.filter((m) => m !== "lying_down");
  delete actor.lyingIn;
  delete actor.lyingSince;
}

/**
 * An assault (punch, weapon attack, torture, grenade, hostile punch) drags a lying victim out of bed, hit or miss
 * (owner, 2026-11-29). Clears the bed state and logs a public line in their room while they are still alive.
 */
export function dragFromBed(state: GameState, victim: PlayerState): void {
  if (victim.lyingIn === undefined && !victim.modifiers.includes("lying_down")) return;
  getUp(victim);
  if (victim.alive) withoutActor(() => logPublic(state, victim.room, "draggedFromBed", { name: victim.character }));
}
