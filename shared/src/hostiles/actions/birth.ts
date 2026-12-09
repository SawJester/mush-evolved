// Birth, a pregnant vermin's action (owner, 2026-12-08; `vermin.birth`): 2 AP, then 1, 2 or 3 babies (weights 60/30/10)
// in its room, each a new vermin of its kind with 0 AP and 0 MP. A Mush mother's babies are Mush, starting on their
// spore cooldown. It is no longer pregnant. Public room history.

import { HostileAction } from "./action.ts";
import { verminStats } from "./bite.ts";
import { spawnHostile } from "../../hostiles.ts";
import { logPublic } from "../../log.ts";
import { rollWeighted } from "../../rng.ts";
import type { GameState } from "../../types.ts";
import { hostileWho, type HostileState } from "../hostile.ts";

export type BirthHostileData = { type: "birth" };

class BirthAction extends HostileAction<BirthHostileData> {
  constructor() {
    super("birth");
  }

  override candidates(_state: Readonly<GameState>, self: Readonly<HostileState>): BirthHostileData[] {
    return self.pregnant ? [{ type: "birth" }] : [];
  }

  override cost(state: Readonly<GameState>, self: Readonly<HostileState>) {
    return { ap: verminStats(state, self).birth.cost.ap, mp: 0 };
  }

  override apply(state: GameState, self: HostileState): void {
    const count = rollWeighted(state, [...verminStats(state, self).birth.litterWeights]) + 1;
    delete self.pregnant;
    logPublic(state, self.room, "hostileGaveBirth", { ...hostileWho(self), count });
    for (let i = 0; i < count; i++) {
      const baby = spawnHostile(state, self.kind, self.room);
      baby.ap = 0;
      baby.mp = 0;
      if (self.mush) {
        baby.mush = true;
        baby.sporedOn = state.cycle;
      }
    }
  }
}

export const HOSTILE_BIRTH: HostileAction = new BirthAction() as HostileAction;
