import { Action, AT_CAPACITY, RING_TAPPED, SPORES_FULL, type ActionVisibility } from "./action.ts";
import { extractionExtraAp } from "./extract_spore.ts";
import { fairyRingIn } from "../fairyRings.ts";
import { grantGlory } from "../glory.ts";
import { logSecret } from "../log.ts";
import { bodyOf } from "../mind.ts";
import { sporesPerDay } from "../modifiers.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";
import { pullSpores } from "../mushLedger.ts";

export type TapFairyRingActionData = { type: "tap_fairy_ring" };

/**
 * Drawing a spore from a Fairy Ring (Mycelium Spirit; owner, 2026-11-25). Any Mush in a room with a ring, once per
 * ring per day (`FairyRing.tapped`, cleared at day change): `myceliumSpirit.tap.ap` (1 AP, plus Constipaspore's extra
 * like extraction; Fertile's free pull doesn't apply) for 1 spore. No dirt; counted in the faction's daily cap and
 * refused once it is spent (owner, 2026-12-19; each ring raises that cap by 1, `sporesPerDay`), and refused at
 * the holding limit. Secret; no `spore` tag, so it doesn't ring Myco-alarms (owner, 2026-12-19).
 */
export class TapFairyRingAction extends Action<TapFairyRingActionData> {
  override mushOnly = true;
  override visibility: ActionVisibility = "secret";

  constructor() {
    super("tap_fairy_ring");
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.myceliumSpirit.tap.ap + extractionExtraAp(state), mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): TapFairyRingActionData[] {
    return player.role === "mush" && fairyRingIn(state, player.room) ? [{ type: "tap_fairy_ring" }] : [];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    if (player.role !== "mush") return "not_mush";
    const ring = fairyRingIn(state, player.room);
    if (!ring) return "no_fairy_ring";
    if (ring.tapped) return RING_TAPPED;
    if (player.spores + state.config.myceliumSpirit.tap.spores > state.config.spores.max) return SPORES_FULL; // holding limit
    if (state.sporesToday + state.config.myceliumSpirit.tap.spores > sporesPerDay(state, player)) return AT_CAPACITY;
    return null;
  }

  override apply(state: GameState, player: PlayerState): void {
    const ring = state.fairyRings.find((r) => r.room === player.room)!;
    ring.tapped = true;
    pullSpores(state, player, state.config.myceliumSpirit.tap.spores);
    grantGlory(state, "SPORE_EXTRACTED", player.id);
    recordStat(state, player, "fairy_rings_tapped");
    const owner = state.players.find((p) => p.id === bodyOf(state, ring.owner));
    if (owner) recordStat(state, owner, "skill_mycellium_spirit_ring_uses");
    logSecret(state, player.id, "fairyRingTapped", { name: player.character });
  }
}
