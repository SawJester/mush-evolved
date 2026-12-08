// Mate, the vermin's DTT (owner, 2026-12-08; `vermin.mate`): a full vermin with any other vermin in its room, for 1 AP.
// It loses Full and becomes pregnant; the partner is unchanged. Public room history, with the players' DTT wording (owner, 2026-12-08); the statuses themselves are hidden.

import { HostileAction } from "./action.ts";
import { verminStats } from "./bite.ts";
import { logPublic } from "../../log.ts";
import type { GameState } from "../../types.ts";
import { hostileWho, type HostileState } from "../hostile.ts";

export type MateHostileData = { type: "mate"; partner: string };

class MateAction extends HostileAction<MateHostileData> {
  constructor() {
    super("mate");
  }

  override candidates(state: Readonly<GameState>, self: Readonly<HostileState>): MateHostileData[] {
    if (!self.full || self.pregnant) return [];
    return state.hostiles.filter((h) => h.id !== self.id && h.kind === self.kind && h.room === self.room).map((h) => ({ type: "mate", partner: h.id }));
  }

  override cost(state: Readonly<GameState>, self: Readonly<HostileState>) {
    return { ap: verminStats(state, self).mate.cost.ap, mp: 0 };
  }

  override apply(state: GameState, self: HostileState, data: MateHostileData): void {
    const partner = state.hostiles.find((h) => h.id === data.partner)!; // a candidate, so it is here
    delete self.full;
    self.pregnant = true;
    // The players' DTT line (owner, 2026-12-08), naming both vermin.
    logPublic(state, self.room, "hostileMated", { ...hostileWho(self), partner: partner.kind });
  }
}

export const HOSTILE_MATE: HostileAction = new MateAction() as HostileAction;
