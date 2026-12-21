import { Action, type ActionCost, type ActionVisibility, isString } from "./action.ts";
import { advanceNeron, canUseComms, comTerminalsHere, rollNeronGain } from "../comms.ts";
import { logPrivate } from "../log.ts";
import { neronProgress } from "../modifiers.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type UpdateNeronActionData = { type: "update_neron"; equipment: string };

/**
 * Work on NERON's next update at the Com center terminal (owner, 2026-10-21; curve matched to eMush, 2026-11-29):
 * 2 AP (free with a Computer point), adding `ceil(roll(1..100) / version)` percent per action, for the Comms Officer
 * while the link with Sol is up, not dirty, Mush included. It repeats: each update raises NERON's version and
 * completes a random unfinished NERON project (comms.ts). Private: only the actor gets a log line.
 */
export class UpdateNeronAction extends Action<UpdateNeronActionData> {
  override terminal = true;

  override visibility: ActionVisibility = "private";

  constructor() {
    super("update_neron", { equipment: isString });
  }

  /** A Computer point (`resources.comp`) makes one use free (owner, 2026-11-09). */
  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>): ActionCost {
    return player.resources.comp > 0 ? { ap: 0, mp: 0, paidBy: "comp" } : { ap: state.config.comms.neron.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): UpdateNeronActionData[] {
    if (!canUseComms(state, player)) return [];
    return comTerminalsHere(state, player).map((terminal): UpdateNeronActionData => ({ type: "update_neron", equipment: terminal.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: UpdateNeronActionData): string | null {
    if (!comTerminalsHere(state, player).some((terminal) => terminal.id === target.equipment)) return "cant_use_comms";
    if (!state.comms.linked) return "no_link";
    if (!canUseComms(state, player)) return "not_comms_officer";
    if (player.statuses.includes("dirty")) return "dirty";
    return null;
  }

  override apply(state: GameState, player: PlayerState, _target: UpdateNeronActionData): void {
    const version = state.comms.neron.version;
    const project = advanceNeron(state, neronProgress(state, player, rollNeronGain(state)));
    if (state.comms.neron.version === version) {
      logPrivate(state, player.id, "neronUpdating", { percent: state.comms.neron.progress });
      return;
    }
    recordStat(state, player, "neron_updates", state.comms.neron.version - version);
    const params = { version: state.comms.neron.version };
    if (project) logPrivate(state, player.id, "neronUpdatedProject", { ...params, project });
    else logPrivate(state, player.id, "neronUpdated", params);
  }
}
