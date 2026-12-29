import { grantGlory } from "../glory.ts";
import { Action, AT_CAPACITY, IN_PRESELECTION, SPORES_FULL, type ActionVisibility } from "./action.ts";
import { CLEAN_EXTRACTION } from "../cleanExtraction.ts";
import { logSecret } from "../log.ts";
import { becameDirty, sporesPerDay } from "../modifiers.ts";
import { RESEARCH_COMPLETE } from "../research.ts";
import { hasSkill } from "../skills.ts";
import { addStatus, removeStack, stacksOf } from "../statuses.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";
import { pullSpores } from "../mushLedger.ts";

export type ExtractSporeActionData = { type: "extract_spore" };

/** Fertile (innate for every Mush) makes the first daily extraction free of AP (owner, 2026-10-27, 2026-11-11, 2026-11-21). */
function freeExtraction(player: Readonly<PlayerState>): boolean {
  return hasSkill(player, "fertile") && !player.fertileToday;
}

/** Constipaspore serum's extra AP on every paid extraction, and on drawing from a Fairy Ring (owner, 2026-11-25). */
export function extractionExtraAp(state: Readonly<GameState>): number {
  return (state.research.CONSTIPASPORE_SERUM ?? 0) >= RESEARCH_COMPLETE ? state.config.spores.constipasporeExtraAp : 0;
}

export class ExtractSporeAction extends Action<ExtractSporeActionData> {
  override mushOnly = true;
  override visibility: ActionVisibility = "secret";

  constructor() {
    super("extract_spore");
  }

  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>): { ap: number; mp: number } {
    if (freeExtraction(player)) return { ap: 0, mp: 0 };
    return { ap: state.config.spores.cost.ap + extractionExtraAp(state), mp: 0 };
  }

  override getCandidates(): ExtractSporeActionData[] {
    return [{ type: "extract_spore" }];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    if (state.preselection) return IN_PRESELECTION;
    if (player.role !== "mush") return "not_mush";
    // The personal holding limit (owner, 2026-11-10) is checked first: a full Mush can't extract whatever the faction's cap.
    if (player.spores >= state.config.spores.max) return SPORES_FULL;
    if (state.sporesToday >= sporesPerDay(state, player)) return AT_CAPACITY;
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: ExtractSporeActionData): void {
    if (freeExtraction(player)) {
      player.fertileToday = true;
      recordStat(state, player, "skill_fertile_free_extractions");
    }
    pullSpores(state, player, state.config.spores.effect.spores);
    recordStat(state, player, "spores_extracted", state.config.spores.effect.spores);
    grantGlory(state, "SPORE_EXTRACTED", player.id);
    // A Clean extraction stack is used whenever there is one, even by a Mush who is already dirty (owner, 2026-12-27, #917).
    const clean = stacksOf(player, CLEAN_EXTRACTION) > 0;
    logSecret(state, player.id, clean ? "sporeExtractedClean" : "sporeExtracted", { name: player.character });
    if (clean) {
      removeStack(player, CLEAN_EXTRACTION);
      return;
    }
    const wasDirty = player.statuses.includes("dirty");
    addStatus(player, "dirty");
    if (!wasDirty) becameDirty(state, player);
  }
}
