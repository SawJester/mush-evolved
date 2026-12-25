import { Action, IN_PRESELECTION, peopleHere, type ActionTag, isString } from "./action.ts";
import { damage } from "../death.ts";
import { coldBloodAttacked, coldBloodHit } from "../modifiers/skills/cold_blood.ts";
import { damageHostile, hostileAttacked, hostileCombatDamage, hostileHere, hostilesHere, hostileWho } from "../hostiles.ts";
import { isInactive } from "../inactivity.ts";
import { logPublic } from "../log.ts";
import { combatDamage, punchDamage } from "../modifiers.ts";
import { maybeBreakNose, rollPunch, rollPunchFumble } from "../punchRoll.ts";
import { hasSkill, withoutSkill } from "../skills.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type PunchActionData = { type: "punch"; target: string };

const PUNCH_SKILL_STATS = [
  ["sturdy", "skill_sturdy_damage_extra"],
  ["wrestler", "skill_wrestler_damage_extra"],
] as const;

/**
 * Solid's and Wrestler's extra damage (#762): the HP this punch takes (`taken`, at most what the target has left)
 * less what it would take without that one skill. A Wrestler's Solid adds nothing, so it counts 0, and the Wrestler
 * counts only what it adds over Solid's bonus.
 */
function recordPunchSkillStats(state: GameState, player: PlayerState, base: number, taken: (hit: number) => number): void {
  for (const [skill, stat] of PUNCH_SKILL_STATS) {
    if (!hasSkill(player, skill)) continue;
    recordStat(state, player, stat, taken(punchDamage(state, player, base)) - taken(punchDamage(state, withoutSkill(player, skill), base)));
  }
}

/**
 * Punch (issue 29, confirmed 2026-10-15): 1 AP, a living person in your room (never yourself), misses
 * `punchMissOdds` of the time. A hit removes a uniform roll in `punch.effect.damage` (1 to 2), or in `punch.crit.damage` (2 to 3) with `punch.crit.chance`, folded through `punchDamage`, in HP (0 HP kills; see death.ts). With `punch.nose.chance` it is
 * a nose critical instead: plain damage and a chance to break a player's nose. A quarter of misses are fumbles (`punch.fumbleChance`), with their own line only (punchRoll.ts). Every outcome
 * is public room history; the injury itself is private. A hostile NPC in the room (hostiles.ts) can be punched too, with the same odds and damage;
 * it has no armor. Hit or miss, it may answer (`hostileAttacked`: the intruder punches back).
 */
export class PunchAction extends Action<PunchActionData> {
  override tags: readonly ActionTag[] = ["aggressive", "melee"];

  constructor() {
    super("punch", { target: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.punch.cost.ap, mp: 0 };
  }

  override getSuccessChance(state: Readonly<GameState>, _player: Readonly<PlayerState>, target: PunchActionData): number {
    const victim = state.players.find((o) => o.id === target.target);
    // An inactive target is easier to hit (owner, 2026-10-31, #145).
    return victim && isInactive(victim) ? state.config.punch.inactiveTargetSuccessChance : state.config.punch.successChance;
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): PunchActionData[] {
    return [...peopleHere(state, player), ...hostilesHere(state, player)].map((o) => ({ type: "punch", target: o.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: PunchActionData): string | null {
    if (state.preselection) return IN_PRESELECTION;
    if (!peopleHere(state, player).some((o) => o.id === target.target) && !hostileHere(state, player, target.target)) return "cant_see";
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: PunchActionData): void {
    recordStat(state, player, "punches_thrown");
    recordStat(state, player, "punches_landed");
    coldBloodAttacked(player);
    const { kind, critical, amount } = rollPunch(state);
    if (critical) recordStat(state, player, "critical_successes");
    const hit = punchDamage(state, player, amount);
    const hostile = hostileHere(state, player, target.target);
    if (hostile) {
      logPublic(state, player.room, critical ? "punchCritHostile" : "punchedHostile", { name: player.character, ...hostileWho(hostile) });
      recordPunchSkillStats(state, player, amount, (h) => Math.min(hostile.hp, Math.max(0, critical ? h : hostileCombatDamage(state, hostile, h))));
      damageHostile(state, hostile, critical ? hit : hostileCombatDamage(state, hostile, hit), player); // its Plastenite Armor, but not on a crit
      hostileAttacked(state, hostile.id, player, true);
      return;
    }
    const victim = state.players.find((o) => o.id === target.target)!; // checked, so it exists
    const dealt = critical ? hit : combatDamage(state, victim, hit, "hit"); // neither Plastenite Armor nor Hard-boiled stops a crit
    const key = kind === "crit" ? "punchCrit" : kind === "nose" ? "punchNose" : hit > 0 && dealt === 0 ? "punchArmor" : "punched";
    logPublic(state, player.room, key, { name: player.character, target: victim.character });
    recordPunchSkillStats(state, player, amount, (h) => Math.min(victim.hp, Math.max(0, critical ? h : combatDamage(state, victim, h, "hit"))));
    damage(state, victim, dealt, "assassinated", player);
    coldBloodHit(victim, dealt);
    if (kind === "nose") maybeBreakNose(state, victim);
  }

  override fail(state: GameState, player: PlayerState, target: PunchActionData): void {
    recordStat(state, player, "punches_thrown");
    const fumble = rollPunchFumble(state);
    if (fumble) recordStat(state, player, "critical_failures");
    const hostile = hostileHere(state, player, target.target);
    if (hostile) {
      logPublic(state, player.room, fumble ? "punchFumbledHostile" : "punchMissedHostile", { name: player.character, ...hostileWho(hostile) });
      hostileAttacked(state, hostile.id, player, true);
      return;
    }
    const victim = state.players.find((o) => o.id === target.target)!;
    logPublic(state, player.room, fumble ? "punchFumbled" : "punchMissed", { name: player.character, target: victim.character });
  }

  override dirtChance(state: Readonly<GameState>, player: Readonly<PlayerState>, target: PunchActionData): number {
    return state.config.punch.dirtyChance;
  }
}
