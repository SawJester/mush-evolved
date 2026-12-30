import { logPrivate } from "./log.ts";
import { maxAp, maxMp, maxMorale, maxHp, moraleLoss } from "./modifiers.ts";
import type { GameState, LogParams, PlayerState } from "./types.ts";
import { killPlayer } from "./death.ts";
import { shipInvincible } from "./cheats.ts";
import { hasSkill } from "./skills.ts";
import { recordStat } from "./stats.ts";


/** Everyone alive in the room gains the same morale: their private line, instead of `gainMorale` (#867). */
export const ROOM_GAINS_MORALE = "roomGainsMorale";
/** Everyone alive gains the same morale: their private line, instead of `gainMorale` (#867). */
export const CREW_GAINS_MORALE = "crewGainsMorale";

/**
 * `lineKey` names the private log line when a more specific one than `gainMorale` or `loseMorale` fits, and `lineParams`
 * adds to its `amount`. Returns the change actually made after the caps (0 for a dead player), for skill stats that
 * count morale given (#761).
 */
export function gainMorale(state: GameState, player: PlayerState, amount: number, lineKey?: string, lineParams?: LogParams): number {
  if (!player.alive || (amount < 0 && shipInvincible(state))) return 0;
  // Every loss goes through the holder's `moraleLoss` hooks (Addiction: one more).
  if (amount < 0) amount = -moraleLoss(state, player, -amount);
  const before = player.morale;
  player.morale = Math.min(player.maxMorale, player.morale + amount); 
  player.morale = Math.max(0, player.morale);
  const delta = player.morale - before;
  if (delta > 0) recordStat(state, player, "morale_gained", delta);
  else if (delta < 0) recordStat(state, player, "morale_lost", -delta);
  if(amount > 0){
    logPrivate(state, player.id, lineKey ?? "gainMorale", { ...lineParams, amount });
  }
  else if(amount < 0){
    logPrivate(state, player.id, lineKey ?? "loseMorale", { ...lineParams, amount: -amount });
  }
  return delta;
}

/**
 * What adding `amount` to `from` actually changes once clamped to 0..`max`, as `changeAP` and `changeMP` clamp. Also
 * the "without this skill" side of a skill stat (#760): the change a smaller amount would have made from the same start.
 */
export function clampedChange(from: number, amount: number, max: number): number {
  return Math.max(0, Math.min(max, from + amount)) - from;
}

/**
 * Each change logs a private line with the amount asked for, even if a cap limited it, like `gainMorale`, and returns
 * the change actually made (0 for a dead player). Pass `logged = false` when the caller logs a more specific line about
 * the same change, so the player doesn't get two notifications for it (Logistics).
 */
export function changeMP(state: GameState, player: PlayerState, amount: number, logged = true): number {
  if (!player.alive) return 0;
  const applied = clampedChange(player.mp, amount, player.maxMp);
  player.mp += applied;
  if (logged) logChange(state, player, amount, "Mp");
  return applied;
}

export function changeAP(state: GameState, player: PlayerState, amount: number, logged = true): number {
  if (!player.alive) return 0;
  const applied = clampedChange(player.ap, amount, player.maxAp);
  player.ap += applied;
  if (logged) logChange(state, player, amount, "Ap");
  return applied;
}

function logChange(state: GameState, player: PlayerState, amount: number, stat: "Ap" | "Mp"): void {
  if (amount === 0 || !state.config.statLogs) return;
  logPrivate(state, player.id, amount > 0 ? `gain${stat}` : `lose${stat}`, { amount: Math.abs(amount) });
}

export function updateMaxValues(state: GameState, player: PlayerState){
    player.maxAp = maxAp(state, player, state.config.maxAp);
    if(player.ap > player.maxAp){
        player.ap = player.maxAp;
    }
    player.maxMp = maxMp(state, player, state.config.movement.mpCap);
    if(player.mp > player.maxMp){
        player.mp = player.maxMp;
    }
    player.maxMorale = maxMorale(state, player, state.config.maxMorale);
    if(player.morale > player.maxMorale){
        player.morale = player.maxMorale;
    }
    // Self-sacrifice (owner, 2026-12-01) protects here too: at 0 max morale she is Hopeless and loses HP each cycle instead (morale.ts).
    if(player.maxMorale <= 0 && !hasSkill(player, "abnegation")){
      killPlayer(state, player, "depression");
    }
    player.maxHp = maxHp(state, player, state.config.maxHp);
    if(player.hp > player.maxHp){
        player.hp = player.maxHp;
    }
    if(player.maxHp <= 0){
      killPlayer(state, player, "injury");
    }
}
