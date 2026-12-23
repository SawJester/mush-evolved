import type { Modifier } from "../../../modifiers.ts";
import type { PlayerState } from "../../../types.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.stunned_injury;

/** The Stun Stick's injury id (config/weaponOutcomes.ts). On a hostile NPC it is `HostileState.stunned` instead. */
export const STUNNED = "stunned_injury";

export const isStunned = (player: Readonly<PlayerState>): boolean => player.modifiers.includes(STUNNED);

// Stunned (owner, 2026-12-05): from a charged Stun Stick, and it lasts until the next cycle change (its `allDiseaseStats`
// entry). Private, like the other injuries. While stunned you can't do aggressive actions (`refusedStunned` in
// actions/action.ts) or be made to attack (Space Rabies, `attackWithHeldWeapon`), and each room-to-room move costs 1
// more MP. A wheelchair doesn't spare you the MP, since this isn't a leg injury.
export const stunned_injury: Modifier = {
  movement: (rules) => ({ ...rules, mpPerMove: rules.mpPerMove + N.moveMp }),
};
