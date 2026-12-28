import { Action, isString } from "./action.ts";
import { deathBecameKnown } from "../death.ts";
import { CORPSE_ITEM } from "../itemIds.ts";
import { canReachItem } from "../items.ts";
import { logPublic } from "../log.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type ReportBodyActionData = { type: "report_body"; item: string };

/**
 * Report a body in your room or your own inventory whose death the crew doesn't know of (owner, 2026-12-06, #643). The room
 * sees who reports it, then the death becomes known (death.ts). A body hidden by someone else is refused like one that
 * isn't there.
 */
export class ReportBodyAction extends Action<ReportBodyActionData> {
  override instant = true;

  constructor() {
    super("report_body", { item: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.report.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): ReportBodyActionData[] {
    return state.items
      .map((i): ReportBodyActionData => ({ type: "report_body", item: i.id }))
      .filter((a) => this.validate(state, player, a) === null);
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: ReportBodyActionData): string | null {
    const body = state.items.find((i) => i.id === target.item);
    if (body?.type !== CORPSE_ITEM || !canReachItem(state, player, body)) return "no_body";
    return state.players.find((p) => p.id === body.of)?.deathUnknown ? null : "already_reported";
  }

  override apply(state: GameState, player: PlayerState, target: ReportBodyActionData): void {
    const body = state.items.find((i) => i.id === target.item)!; // checked, so it exists
    const dead = state.players.find((p) => p.id === body.of)!;
    recordStat(state, player, "reports_filed");
    logPublic(state, player.room, "reportedBody", { name: player.character, body: dead.character });
    deathBecameKnown(state, dead);
  }
}
