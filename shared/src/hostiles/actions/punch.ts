// Punch, a hostile NPC's action (owner, 2026-11-23): the same as a player's Punch (actions/punch.ts) with the hostile
// as the puncher. `punch.cost.ap`, a living person in its room, lands at `punch.successChance`
// (`inactiveTargetSuccessChance` on an inactive target); a hit removes `punch.effect.damage` HP, or `punch.crit.damage`
// at `punch.crit.chance`, which goes through Plastenite Armor and Hard-boiled. The nose critical and the fumble are
// a player's too (punchRoll.ts). Tagged aggressive and melee like a
// player's, so a Ceasefire stops it and Pacifist, Bodyguard and Elusive weigh on it (hostile.ts). Every outcome is
// public room history.

import { HostileAction } from "./action.ts";
import type { ActionTag } from "../../actions/action.ts";
import { damage } from "../../death.ts";
import { coldBloodHit } from "../../modifiers/skills/cold_blood.ts";
import { isInactive } from "../../inactivity.ts";
import { combatDamage } from "../../modifiers.ts";
import { logPublic } from "../../log.ts";
import { maybeBreakNose, rollPunch, rollPunchFumble } from "../../punchRoll.ts";
import type { GameState, PlayerState } from "../../types.ts";
import { hostileWho, type HostileState } from "../hostile.ts";

export type PunchHostileData = { type: "punch"; target: string };

/** The living people in a hostile's room. */
const peopleNear = (state: Readonly<GameState>, self: Readonly<HostileState>): PlayerState[] =>
  state.players.filter((p) => p.alive && p.room === self.room);

class PunchAction extends HostileAction<PunchHostileData> {
  override readonly tags: readonly ActionTag[] = ["aggressive", "melee"];

  constructor() {
    super("punch");
  }

  override candidates(state: Readonly<GameState>, self: Readonly<HostileState>): PunchHostileData[] {
    return peopleNear(state, self).map((p) => ({ type: "punch", target: p.id }));
  }

  override cost(state: Readonly<GameState>) {
    return { ap: state.config.punch.cost.ap, mp: 0 };
  }

  override successChance(state: Readonly<GameState>, _self: Readonly<HostileState>, data: PunchHostileData): number {
    const victim = state.players.find((p) => p.id === data.target);
    return victim && isInactive(victim) ? state.config.punch.inactiveTargetSuccessChance : state.config.punch.successChance;
  }

  override apply(state: GameState, self: HostileState, data: PunchHostileData): void {
    const victim = state.players.find((p) => p.id === data.target)!; // a candidate, so it exists
    const { kind, critical, amount: hit } = rollPunch(state);
    const dealt = critical ? hit : combatDamage(state, victim, hit, "hit");
    const key = kind === "crit" ? "hostilePunchCrit" : kind === "nose" ? "hostilePunchNose" : hit > 0 && dealt === 0 ? "hostilePunchArmor" : "hostilePunched";
    logPublic(state, self.room, key, { ...hostileWho(self), target: victim.character });
    damage(state, victim, dealt, "assassinated");
    coldBloodHit(victim, dealt);
    if (kind === "nose") maybeBreakNose(state, victim);
  }

  override fail(state: GameState, self: HostileState, data: PunchHostileData): void {
    const victim = state.players.find((p) => p.id === data.target)!;
    logPublic(state, self.room, rollPunchFumble(state) ? "hostilePunchFumbled" : "hostilePunchMissed", { ...hostileWho(self), target: victim.character });
  }
}

export const HOSTILE_PUNCH: HostileAction = new PunchAction() as HostileAction;
