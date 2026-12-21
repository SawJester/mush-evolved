import { Action, type ActionVisibility } from "./action.ts";
import { equipmentHere } from "../equipment.ts";
import { logSecret } from "../log.ts";
import { hasSkill } from "../skills.ts";
import { recordStat } from "../stats.ts";
import { isTitleId, TITLE_IDS, type TitleId } from "../titles.ts";
import type { GameState, PlayerState } from "../types.ts";

export type CoupActionData = { type: "coup"; equipment: string; title: TitleId };

/**
 * The Politician's Coup (owner, 2026-11-12; any title + switchable, 2026-12-06): in a room with a NERON core (not a
 * terminal action: no need to open its window), `coup.cost.ap` (3) AP and `coup.dirtyChance` (50%) to get dirty, any
 * living player with the skill, Mush and the dirty included. It never fails and has no use limit, targeting any title
 * the actor does not already hold. Refused for a title already held or already pending; staging a coup for a different
 * title overwrites `PlayerState.coupPending`. `coupCycle` (coup.ts) grants the title at the next cycle change. Secret,
 * so roommates see it happen (generic log, does not reveal which title).
 */
export class CoupAction extends Action<CoupActionData> {
  override visibility: ActionVisibility = "secret";

  constructor() {
    super("coup", {
      equipment: (v): v is string => typeof v === "string",
      title: isTitleId,
    });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.coup.cost.ap, mp: 0 };
  }

  override dirtChance(state: Readonly<GameState>): number {
    return state.config.coup.dirtyChance;
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): CoupActionData[] {
    if (!hasSkill(player, "politician")) return [];
    const cores = equipmentHere(state, player, "NERON_CORE");
    if (cores.length === 0) return [];
    const titles = TITLE_IDS.filter((title) => state.titles[title] !== player.id && player.coupPending !== title);
    return cores.flatMap((core) => titles.map((title): CoupActionData => ({ type: "coup", equipment: core.id, title })));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: CoupActionData): string | null {
    if (!hasSkill(player, "politician")) return "no_skill";
    if (!equipmentHere(state, player, "NERON_CORE").some((core) => core.id === target.equipment)) return "cant_coup";
    if (state.titles[target.title] === player.id) return "already_holds_title";
    if (player.coupPending === target.title) return "coup_pending";
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: CoupActionData): void {
    player.coupPending = target.title;
    recordStat(state, player, "coups_staged");
    logSecret(state, player.id, "coup", { name: player.character });
  }
}
