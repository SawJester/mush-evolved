import { Action, COOLDOWN, IN_PRESELECTION, type ActionTag, type ActionVisibility } from "./action.ts";
import { biosFreezeCooldown } from "../bios.ts";
import { neronAnnounce } from "../chat.ts";
import { logCovert } from "../log.ts";
import { hasSkill } from "../skills.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type NeronDepressActionData = { type: "neron_depress" };

/**
 * NERON's Depression, the Mush skill `nerondepress` (owner, 2026-12-25): from any room aboard, `neronDepress.cost.ap`
 * (2) AP freezes every manual BIOS change, for everyone, for `neronDepress.freezeCycles` (4) cycles (`biosFrozenFor` in
 * bios.ts; `set_bios` refuses). The settings keep their values and effects. The cooldown,
 * `neronDepress.cooldownCycles` (6) from the use, is shared by all Mush (`GameState.biosFrozenOn`). Covert, but
 * NERON announces the intrusion to the whole crew at once, naming nobody.
 */
export class NeronDepressAction extends Action<NeronDepressActionData> {
  override visibility: ActionVisibility = "covert";
  override tags: readonly ActionTag[] = ["mush"];
  override mushOnly = true;

  constructor() {
    super("neron_depress");
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.neronDepress.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): NeronDepressActionData[] {
    const refused = this.validate(state, player);
    return refused === null || refused === COOLDOWN ? [{ type: "neron_depress" }] : [];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    if (state.preselection) return IN_PRESELECTION;
    if (player.role !== "mush") return "not_mush";
    if (!hasSkill(player, "nerondepress")) return "no_skill";
    return biosFreezeCooldown(state) > 0 ? COOLDOWN : null;
  }

  override cooldownLeft(state: Readonly<GameState>): number {
    return biosFreezeCooldown(state);
  }

  override apply(state: GameState, player: PlayerState): void {
    state.biosFrozenOn = state.cycle;
    recordStat(state, player, "skill_nerondepress_uses");
    logCovert(state, player.id, "neronDepressed", { name: player.character });
    neronAnnounce(state, "neronIntrusion");
  }
}
