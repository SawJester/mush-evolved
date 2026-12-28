// Combatants (players and hostile NPCs) seen through one union so combat outcome effects and area hits don't branch by
// kind. Every per-kind difference lives here: Cold Blooded stacks, death causes, stats, injuries other than Stun,
// Plastenite Armor vs. hostile armor, and dropping a held weapon.

import { changeAP } from "./adjustStats.ts";
import { damage } from "./death.ts";
import { addDisease } from "./diseases.ts";
import { damageHostile, hostileCombatDamage, type HostileState } from "./hostiles.ts";
import { dropWeapon } from "./items.ts";
import { absorbHit } from "./modifiers.ts";
import { coldBloodHit } from "./modifiers/skills/cold_blood.ts";
import { STUNNED } from "./modifiers/status/injury/stunned_injury.ts";
import type { GameState, ItemState, PlayerState, RoomId } from "./types.ts";

/** Anyone who can take or deal a weapon attack: a crew member or a hostile NPC. */
export type Combatant = { player: PlayerState } | { hostile: HostileState };

/** Wraps a player as a `Combatant`. */
export const asPlayer = (player: PlayerState): Combatant => ({ player });

/** Wraps a hostile NPC as a `Combatant`. */
export const asHostile = (hostile: HostileState): Combatant => ({ hostile });

/** The room a combatant is in. */
export function combatantRoom(c: Combatant): RoomId {
  return "player" in c ? c.player.room : c.hostile.room;
}

/** The player to credit for a kill or damage, when the attacker is a player. */
export function killerOf(c: Combatant): PlayerState | undefined {
  return "player" in c ? c.player : undefined;
}

/** Whether the combatant is still alive (players by `.alive`, hostiles by presence in `state.hostiles`). */
export function alive(state: Readonly<GameState>, c: Combatant): boolean {
  return "player" in c ? c.player.alive : state.hostiles.includes(c.hostile);
}

/** A weapon hit's damage after the victim's armor (`absorbHit` or `hostileCombatDamage`); a critical hit skips armor. Call once per real hit. */
export function combatantArmor(state: GameState, c: Combatant, amount: number, critical: boolean): number {
  if ("player" in c) return absorbHit(state, c.player, amount, critical);
  return critical ? amount : hostileCombatDamage(state, c.hostile, amount);
}

/** Deals weapon or splash damage to a combatant (players also trigger Cold Blooded stacks and `"assassinated"` death). */
export function hurt(state: GameState, c: Combatant, amount: number, killer?: PlayerState): void {
  if ("player" in c) {
    damage(state, c.player, amount, "assassinated", killer);
    coldBloodHit(c.player, amount);
  } else {
    damageHostile(state, c.hostile, amount, killer);
  }
}

/** Instantly kills a combatant (e.g. a headshot or backfire). */
export function kill(state: GameState, c: Combatant, killer?: PlayerState): void {
  if ("player" in c) damage(state, c.player, c.player.hp, "assassinated", killer);
  else damageHostile(state, c.hostile, c.hostile.hp, killer);
}

/** Removes AP from a combatant, floored at 0. */
export function loseAp(state: GameState, c: Combatant, amount: number): void {
  if ("player" in c) changeAP(state, c.player, -amount);
  else c.hostile.ap = Math.max(0, c.hostile.ap - amount);
}

/** Whether `c` can take `injury`: players take any; hostiles only take Stun (skipping others avoids extra RNG rolls). */
export function canInjure(c: Combatant, injury: string): boolean {
  return "player" in c || injury === STUNNED;
}

/** Gives `c` an injury: a disease/injury on a player, or +1 pending stun on a hostile for `STUNNED` (nothing otherwise). */
export function injure(state: GameState, c: Combatant, id: string): void {
  if ("player" in c) addDisease(state, c.player, id);
  else if (id === STUNNED) c.hostile.stunned = (c.hostile.stunned ?? 0) + 1;
}

/** Drops a weapon `c` is holding onto its room's floor (bypassing `canDrop` for players). */
export function dropHeld(state: GameState, c: Combatant, weapon: ItemState): void {
  if ("player" in c) dropWeapon(state, c.player, weapon, { bypassCanDrop: true });
  else if (weapon.at.kind === "hostile") weapon.at = { kind: "room", id: c.hostile.room };
}
