import { changeAP } from "../../adjustStats.ts";
import type { Modifier } from "../../modifiers.ts";
import { hasSkill } from "../../skills.ts";
import { recordStat } from "../../stats.ts";
import { addStatus, removeStatus } from "../../statuses.ts";
import type { GameState, PlayerState, RoomId } from "../../types.ts";

/** The buff a Cold Blooded holder gets from a combat hit (private), shown with the skill's icon. */
export const COLD_BLOODED = "cold_blooded";

/** The actions the buff helps and a success ends: a weapon Attack and a Punch, on a player or a hostile. */
const ATTACKS: readonly string[] = ["attack", "punch"];

// Cold Blooded (Jin Su; owner, 2026-12-05). +`coldBlood.ap` AP (capped at max) each time a Mush or a hostile NPC dies in
// the holder's room, even when NERON doesn't announce the role, so it can tell the holder a crewmate was Mush (owner's
// choice). A hit taken from someone else's punch or weapon (splash included; not self-damage, Interrogate or expedition
// fights) gives a stack of the `cold_blooded` buff (`PlayerState.coldBloodStacks`, shown as a count on its icon): the
// next Attack or Punch has its success chance multiplied by `coldBlood.successFactor` once per stack (compounded), and
// the first one that succeeds ends every stack (owner, 2026-12-05).
export const cold_blood: Modifier = {
  actionSucessRate: (chance, { state, actor, action }) =>
    ATTACKS.includes(action.type) ? chance * state.config.coldBlood.successFactor ** coldBloodStacks(actor) : chance,
};

/** The holder's buff stacks: 0 without the status; a status stored before stacks existed counts as 1. */
export function coldBloodStacks(player: Readonly<PlayerState>): number {
  if (!player.statuses.includes(COLD_BLOODED)) return 0;
  return player.coldBloodStacks ?? 1;
}

/** `victim` took `dealt` combat damage from another player or a hostile: a living Cold Blooded holder gains a stack. */
export function coldBloodHit(victim: PlayerState, dealt: number): void {
  if (!(dealt > 0 && victim.alive && hasSkill(victim, "cold_blood"))) return;
  victim.coldBloodStacks = coldBloodStacks(victim) + 1;
  addStatus(victim, COLD_BLOODED);
}

/** An Attack or Punch by `player` succeeded: every stack is used up. */
export function coldBloodAttacked(player: PlayerState): void {
  removeStatus(player, COLD_BLOODED);
  delete player.coldBloodStacks;
}

/** A Mush or hostile NPC died in `room`: each living Cold Blooded holder there gains AP. */
export function coldBloodDeath(state: GameState, room: RoomId): void {
  for (const p of state.players) {
    if (p.alive && p.room === room && hasSkill(p, "cold_blood")) {
      recordStat(state, p, "skill_cold_blood_ap_gained", changeAP(state, p, state.config.coldBlood.ap));
    }
  }
}
