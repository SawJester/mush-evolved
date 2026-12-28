// The random injury an action can cause its actor (`Action.injuryChance`): read before the action is paid for, rolled
// after it (`performAction`, rules.ts). Also credits Nightmarish for the damage its Bad Luck curse adds (#765).

import type { ActionDef } from "./actions.ts";
import { damage } from "./death.ts";
import { itemsIn } from "./items.ts";
import { logPrivate } from "./log.ts";
import { bodyOf } from "./mind.ts";
import { hpLoss, modifierIds, recordSkillOdds, skillOdds } from "./modifiers.ts";
import { rollFloat } from "./rng.ts";
import { recordStat } from "./stats.ts";
import type { Action, GameState, PlayerState } from "./types.ts";

/** HP a random injury costs. */
const INJURY_DAMAGE = 2;

/** An action's odds of injuring its actor, and the same odds without each thing a stat credits. */
export interface InjuryRisk {
  chance: number;
  skillOdds: ReturnType<typeof skillOdds>;
  /** The odds without Bad Luck; `chance` when the actor isn't cursed. */
  chanceWithoutBadLuck: number;
}

/** Reads the odds. Call before the action's cost is paid, as its button showed them. */
export function injuryRisk(state: Readonly<GameState>, actor: PlayerState, def: ActionDef<Action>, action: Action): InjuryRisk {
  const chance = def.injuryChanceMods(state, actor, action);
  const cursed = chance > 0 && modifierIds(actor).includes("bad_luck_curse");
  return {
    chance,
    skillOdds: chance > 0 ? skillOdds(actor, "oddsInjury", (p) => def.injuryChanceMods(state, p, action)) : [],
    chanceWithoutBadLuck: cursed
      ? def.injuryChanceMods(state, { ...actor, modifiers: actor.modifiers.filter((m) => m !== "bad_luck_curse") }, action)
      : chance,
  };
}

/** Rolls the injury once the action is done; Protection Gloves block it. Draws nothing at no risk. Mutates `state`. */
export function rollInjury(state: GameState, actor: PlayerState, def: ActionDef<Action>, action: Action, risk: InjuryRisk): void {
  if (risk.chance <= 0) return;
  const roll = rollFloat(state);
  if (roll >= risk.chance) return;
  if (itemsIn(state, { kind: "player", id: actor.id }).some((i) => i.type === "protection_gloves")) {
    logPrivate(state, actor.id, "glovesBlockedInjury", { name: actor.character });
    return;
  }
  recordSkillOdds(state, actor, risk.skillOdds, roll);
  if (roll >= risk.chanceWithoutBadLuck) recordBadLuckDamage(state, actor, INJURY_DAMAGE, 0);
  logPrivate(state, actor.id, "randomInjury", { name: actor.character });
  damage(state, actor, INJURY_DAMAGE, "injury");
  def.onInjury(state, actor, action);
}

/**
 * Credits whoever cast `victim`'s Bad Luck with the HP it costs them: `amount` against the `without` they would have
 * been dealt. Call before `damage`.
 */
export function recordBadLuckDamage(state: GameState, victim: Readonly<PlayerState>, amount: number, without: number): void {
  if (victim.badLuckBy === undefined) return;
  const caster = state.players.find((p) => p.id === bodyOf(state, victim.badLuckBy!));
  const extra = hpLoss(state, victim, amount) - hpLoss(state, victim, without);
  if (caster && extra > 0) recordStat(state, caster, "skill_nightmare_extra_damage", extra);
}
