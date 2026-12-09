// Bite, the vermin's attack (owner, 2026-12-08; numbers in `config.hostiles.kinds.vermin.vermin.bite`): a melee attack
// on a living player in its room for 1 AP that lands at 60%. A hit deals 2 damage through Plastenite Armor and
// Hard-boiled, with a 3% chance of Space Rabies. A Mush vermin deals no damage to a Mush, and its hit on a human has a
// 10% chance to give a spore, at most once every 2 cycles (`HostileState.sporedOn`). Tagged aggressive and melee like
// the hostile Punch, so a Ceasefire stops it and Pacifist, Bodyguard and Elusive weigh on it. Hit and miss lines are
// public room history; the line never says whether a Mush took no damage or a spore was given.

import { HostileAction } from "./action.ts";
import type { ActionTag } from "../../actions/action.ts";
import { damage } from "../../death.ts";
import { addDisease } from "../../diseases.ts";
import { contaminate } from "../../infection.ts";
import { logPublic } from "../../log.ts";
import { combatDamage } from "../../modifiers.ts";
import { coldBloodHit } from "../../modifiers/skills/cold_blood.ts";
import { rollFloat } from "../../rng.ts";
import type { DeepReadonly, GameState, VerminStats } from "../../types.ts";
import { hostileWho, type HostileState } from "../hostile.ts";

export type BiteHostileData = { type: "bite"; target: string };

/** The disease a bite may give (rabiesBite.ts names it too). */
const SPACE_RABIES = "space_rabies_disease";

/** A vermin kind's own numbers. */
export const verminStats = (state: Readonly<GameState>, self: Readonly<HostileState>): DeepReadonly<VerminStats> => {
  const stats = state.config.hostiles.kinds[self.kind]?.vermin;
  if (!stats) throw new Error(`No vermin config for hostile kind ${self.kind}`);
  return stats;
};

class BiteAction extends HostileAction<BiteHostileData> {
  override readonly tags: readonly ActionTag[] = ["aggressive", "melee"];

  constructor() {
    super("bite");
  }

  override candidates(state: Readonly<GameState>, self: Readonly<HostileState>): BiteHostileData[] {
    return state.players.filter((p) => p.alive && p.room === self.room).map((p) => ({ type: "bite", target: p.id }));
  }

  override cost(state: Readonly<GameState>, self: Readonly<HostileState>) {
    return { ap: verminStats(state, self).bite.cost.ap, mp: 0 };
  }

  override successChance(state: Readonly<GameState>, self: Readonly<HostileState>): number {
    return verminStats(state, self).bite.successChance;
  }

  override apply(state: GameState, self: HostileState, data: BiteHostileData): void {
    const cfg = verminStats(state, self).bite;
    const victim = state.players.find((p) => p.id === data.target)!; // a candidate, so it exists
    const harmless = self.mush === true && victim.role === "mush";
    const dealt = harmless ? 0 : combatDamage(state, victim, cfg.damage, "hit");
    // A Mush's 0 is the plain line, so the line doesn't tell who is Mush.
    logPublic(state, self.room, !harmless && dealt === 0 ? "hostileBiteArmor" : "hostileBit", { ...hostileWho(self), target: victim.character });
    damage(state, victim, dealt, "assassinated");
    coldBloodHit(victim, dealt);
    if (!victim.alive) return;
    if (rollFloat(state) < cfg.rabiesChance) addDisease(state, victim, SPACE_RABIES);
    const sporeReady = self.sporedOn === undefined || state.cycle - self.sporedOn >= cfg.sporeCooldownCycles;
    if (self.mush && victim.role === "human" && sporeReady && rollFloat(state) < cfg.sporeChance) {
      contaminate(state, victim, 1);
      self.sporedOn = state.cycle;
    }
  }

  override fail(state: GameState, self: HostileState, data: BiteHostileData): void {
    const victim = state.players.find((p) => p.id === data.target)!;
    logPublic(state, self.room, "hostileBiteMissed", { ...hostileWho(self), target: victim.character });
  }
}

export const HOSTILE_BITE: HostileAction = new BiteAction() as HostileAction;
