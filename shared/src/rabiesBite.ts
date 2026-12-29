import type { AttackActionData } from "./actions/attack.ts";
import { wasAttacked } from "./preoccupation.ts";
import { damage } from "./death.ts";
import { addDisease, canHaveSpecialLogs, chainOf } from "./diseases.ts";
import { damageHostile, hostileAttacked, hostileCombatDamage, hostileWho, type HostileState } from "./hostiles.ts";
import { logPublic, withLogAggressive } from "./log.ts";
import { absorbHit, escapeOdds, recordDodge, targetedSuccessRate } from "./modifiers.ts";
import { coldBloodHit } from "./modifiers/skills/cold_blood.ts";
import { isStunned } from "./modifiers/status/injury/stunned_injury.ts";
import { rollFloat, rollInt, rollWeighted } from "./rng.ts";
import { recordStat } from "./stats.ts";
import type { GameState, LogParams, PlayerState } from "./types.ts";

/** The disease a bite passes on. */
export const SPACE_RABIES = "space_rabies_disease";

/**
 * Space Rabies' bite at a cycle change (owner, 2026-12-07; numbers in `config.spaceRabies`). With `biteChance` (50%),
 * a carrier who can have special logs bites a random other living player or hostile NPC in their room, as a melee
 * attack: a Stunned carrier or a room under Ceasefire doesn't bite, and the target's Escape lowers the `accuracy` (75%).
 * A hit (weight 90) removes `damage` (2) after Plastenite Armor and Hard-boiled, with `hitRabiesChance` (50%) of Space
 * Rabies (passed down the carrier's own disease chain, as a spread); a critical hit (weight 2) adds `critDamageBonus` (2), goes through armor, and always gives Space Rabies. A miss
 * (weight 90) does nothing; a fumble (weight 2) hurts the biter `fumbleSelfDamage` (1, raised by their own Space
 * Rabies). A hit gives the target's Cold Blooded a stack; a hostile may answer as to any melee attack. Hit or
 * miss, it ends what the target is preoccupied with, bed included (owner, 2026-12-25, #861). All lines are public room history.
 */
export function rabiesBite(state: GameState, player: PlayerState): void {
  if (!canHaveSpecialLogs(player) || isStunned(player) || (state.ceasefires[player.room] ?? 0) > 0) return;
  const cfg = state.config.spaceRabies;
  if (rollFloat(state) >= cfg.biteChance) return;
  const players = state.players.filter((p) => p.alive && p.id !== player.id && p.room === player.room);
  const hostiles = state.hostiles.filter((h) => h.room === player.room);
  const count = players.length + hostiles.length;
  if (count === 0) return;
  const pick = rollInt(state, count);
  const victim: PlayerState | undefined = players[pick];
  const hostile: HostileState | undefined = victim ? undefined : hostiles[pick - players.length];
  const who: LogParams = victim ? { name: player.character, target: victim.character } : { name: player.character, ...hostileWho(hostile!) };
  const suffix = victim ? "" : "Hostile";
  const bite = cfg.bite;

  // Treated as a melee attack, so Escape applies (escape.ts reads `attack` with the `melee` tag).
  const pseudo: AttackActionData = { type: "attack", weapon: SPACE_RABIES, target: victim?.id ?? hostile!.id };
  const odds = (s: Readonly<GameState>) => targetedSuccessRate(bite.accuracy, { state: s, actor: player, action: pseudo, tags: ["aggressive", "melee"], room: player.room });
  const chance = odds(state);
  const dodge = escapeOdds(state, pseudo, odds);
  const hitRoll = rollFloat(state);
  withLogAggressive(true, () => {
    if (hitRoll < chance) {
      const critical = rollWeighted(state, [bite.hitWeight, bite.critWeight]) === 1;
      const amount = bite.damage + (critical ? bite.critDamageBonus : 0);
      logPublic(state, player.room, `bites${suffix}`, who);
      if (victim) {
        const dealt = absorbHit(state, victim, amount, critical);
        damage(state, victim, dealt, "injury", player);
        coldBloodHit(victim, dealt);
        if (victim.alive && (critical || rollFloat(state) < bite.hitRabiesChance)) {
          if (addDisease(state, victim, SPACE_RABIES, chainOf(state, player, SPACE_RABIES))) recordStat(state, player, "diseases_spread");
        }
      } else {
        damageHostile(state, hostile!, critical ? amount : hostileCombatDamage(state, hostile!, amount));
      }
    } else {
      recordDodge(state, dodge, hitRoll);
      const fumble = rollWeighted(state, [bite.missWeight, bite.fumbleWeight]) === 1;
      logPublic(state, player.room, fumble ? `biteHurtSelf${suffix}` : `biteMissed${suffix}`, who);
      if (fumble) damage(state, player, bite.fumbleSelfDamage, "injury");
    }
  });
  // After the bite, like any attack: someone it kills in bed leaves their body beside it.
  if (victim) wasAttacked(state, victim);
  if (hostile && player.alive) hostileAttacked(state, hostile.id, player, true);
}
