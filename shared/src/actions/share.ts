import { Action, peopleHere, type ActionVisibility, isString } from "./action.ts";
import { bondedBothWays, flirtedBothWays } from "./bond.ts";
import { logPrivate } from "../log.ts";
import { contaminate, passCarriedSpore } from "../infection.ts";
import type { GameState, PlayerState } from "../types.ts";
import { gainMorale } from "../adjustStats.ts";
import { spreadByTouch } from "../diseases.ts";
import { dayOf } from "../helpers.ts";
import { rollFloat } from "../rng.ts";
import { addStatus, hasImmunityTrait } from "../statuses.ts";
import { recordShipStat, recordStat } from "../stats.ts";
import { spendSpores } from "../mushLedger.ts";

/** Reason code: STT with someone you aren't bonded with both ways. Shown disabled (owner, 2026-12-16). */
export const NOT_BONDED = "not_bonded";
/** Reason code: you or your partner already did an STT or DTT today. Shown disabled. */
export const SHARED_TODAY = "shared_today";
/** Reason code: STT or DTT with any other living player in the room. Shown disabled (owner, 2026-12-16). */
export const NOT_ALONE = "not_alone";

export type ShareActionData = { type: "dtt" | "stt"; target: string };

export class ShareAction<T extends "dtt" | "stt" = "dtt" | "stt"> extends Action<{ type: T; target: string }> {
  override visibility: ActionVisibility = "private";

  constructor(type: T) {
    super(type, { target: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.share.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): { type: T; target: string }[] {
    return peopleHere(state, player).map((other) => ({ type: this.type as T, target: other.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: { type: T; target: string }): string | null {
    if (!peopleHere(state, player).some((other) => other.id === target.target)) return "cant_see";
    // Owner, 2026-12-16: STT needs a bond both ways (shown disabled without one); DTT a flirt both ways (hidden without).
    if (this.type === "stt" ? !bondedBothWays(state, player.id, target.target) : !flirtedBothWays(state, player.id, target.target))
      return this.type === "stt" ? NOT_BONDED : "not_flirted";
    // Owner, 2026-12-16: only the two of them in the room; every other living player counts, asleep or inactive too.
    if (peopleHere(state, player).length > 1) return NOT_ALONE;
    const { day } = dayOf(state);
    if (state.sharedOnDay[player.id] === day || state.sharedOnDay[target.target] === day) return SHARED_TODAY;
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: { type: T; target: string }): void {
    const other = state.players.find((o) => o.id === target.target)!;
    const { day } = dayOf(state);
    for (const who of [player, other]) {
      gainMorale(state, who, state.config.share.effect.morale);
      state.sharedOnDay[who.id] = day;
    }
    const [human, mush] = player.role === "human" ? [player, other] : [other, player];
    // STT contaminates like DTT (owner, 2026-12-16). It takes one of the Mush's spores; with none, the action still
    // happens but nothing is contaminated (owner, 2026-12-24).
    // Someone with the Immunity trait never receives a spore this way, only gives them (owner, 2026-12-28).
    const contaminating = player.role !== other.role && mush.spores >= 1 && !hasImmunityTrait(human);
    if (this.type === "stt") {
      recordStat(state, player, "stts_had");
      recordStat(state, other, "stts_had");
      recordShipStat(state, "ship_stts");
      logPrivate(state, player.id, "shareDid", { name: other.character });
      logPrivate(state, other.id, "shareDidToYou", { name: player.character });
    } else {
      // One line for both partners, naming both (#506); private, unlike eMush's public room log (owner, 2026-11-27).
      for (const who of [player, other]) logPrivate(state, who.id, "dttDone", { name: player.character, target: other.character });
    }
    // Derek's First Time trait (owner, 2026-12-04): his first STT or DTT, on either side, fills his morale; then it's gone.
    for (const who of [player, other]) {
      if (!who.alive || !who.modifiers.includes("first_time")) continue;
      who.modifiers = who.modifiers.filter((m) => m !== "first_time");
      const before = who.morale;
      who.morale = Math.max(who.morale, who.maxMorale);
      if (who.morale > before) recordStat(state, who, "morale_gained", who.morale - before);
      logPrivate(state, who.id, "firstTime");
    }
    // The spore is kept when the human is immune or resists (owner, 2026-12-24), unlike a spike's.
    if (contaminating && contaminate(state, human, 1, [mush.mind])) {
      spendSpores(state, mush, 1);
      recordStat(state, mush, "spores_placed");
    }
    if (player.role === "human" && other.role === "human") {
      const carrier = hasImmunityTrait(player) ? player : other;
      passCarriedSpore(state, carrier, carrier === player ? other : player);
    }
    // Owner, 2026-11-21: on DTT, each living non-pregnant partner rolls independently for pregnancy (everyone eligible).
    if (this.type === "dtt") {
      const { chance, mushExtraSpore } = state.config.share.pregnancy;
      for (const [who, partner] of [
        [player, other],
        [other, player],
      ] as const) {
        if (!who.alive || who.statuses.includes("pregnant")) continue;
        if (rollFloat(state) < chance) {
          addStatus(who, "pregnant");
          logPrivate(state, who.id, "becamePregnant");
          logPrivate(state, partner.id, "partnerBecamePregnant", { name: who.character });
          // Free, but only when the Mush had a spore for the contamination above (owner, 2026-12-24).
          if (contaminating && who.role === "human" && mushExtraSpore > 0) {
            contaminate(state, who, mushExtraSpore, Array<string>(mushExtraSpore).fill(partner.mind));
          }
        }
      }
    }
    spreadByTouch(state, player, other);
  }
}
