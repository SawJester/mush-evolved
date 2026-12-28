import { Action, peopleHere, isString } from "./action.ts";
import { grantGlory } from "../glory.ts";
import { logPrivate, logPublic } from "../log.ts";
import { hasSkill } from "../skills.ts";
import { refreshTitles } from "../titles.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type AnathemaActionData = { type: "anathema"; target: string };

/**
 * Anathema, the Persecutor's (`juge`) action (owner, 2026-10-24, eMushpedia): `anathema.cost.ap` (1), on a living
 * other player in your room, Mush included. The target becomes an **Outcast** (`PlayerState.outcastBy` = you): their
 * actions that roll succeed at `anathema.successFactor` (x0.8, `actionSuccessRate`), and their covert and secret
 * actions are logged publicly (`logCovert`, `logSecret`, `activitySeen`). One Outcast per Persecutor: a new curse moves
 * it. It ends when either's death becomes known (`endTies` in death.ts, #465) or the Outcast goes inactive (inactivity.ts). No daily or per-game limit. The `outcast` status is
 * public to the room; no view names the Persecutor (the Outcast's own log says when they die, #868). Public room log. While cursed, the Outcast sits at the
 * bottom of every title line (`successionLine`) and loses any title they hold at once (owner, 2026-11-25); a curse moved
 * off someone puts them back in their usual place without giving back a title.
 */
export class AnathemaAction extends Action<AnathemaActionData> {
  constructor() {
    super("anathema", { target: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.anathema.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): AnathemaActionData[] {
    if (!hasSkill(player, "juge")) return [];
    return peopleHere(state, player)
      .filter((o) => o.outcastBy !== player.id)
      .map((o) => ({ type: "anathema", target: o.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: AnathemaActionData): string | null {
    if (!hasSkill(player, "juge")) return "no_skill";
    const victim = peopleHere(state, player).find((o) => o.id === target.target);
    if (!victim) return "cant_see";
    if (victim.outcastBy === player.id) return "already_outcast";
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: AnathemaActionData): void {
    const victim = state.players.find((o) => o.id === target.target)!; // checked, so it exists
    for (const o of state.players) {
      if (o.outcastBy !== player.id) continue;
      delete o.outcastBy;
      if (o.alive) logPrivate(state, o.id, "outcastEnded");
    }
    victim.outcastBy = player.id;
    recordStat(state, player, "anathemata_cast");
    // The Persecutor's glory (#546; owner, 2026-12-04): each curse, ±8 by the target's role now, sealed.
    grantGlory(state, "TR_ANATHEM", player.id, { negate: victim.role !== "mush" });
    logPublic(state, player.room, "anathema", { name: player.character, target: victim.character });
    refreshTitles(state, victim.id);
  }
}
