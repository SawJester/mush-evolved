import { Action, type ActionVisibility, isString } from "./action.ts";
import { recordStat } from "../stats.ts";
import { CORPSE_ITEM } from "../itemIds.ts";
import { removeItem, itemsIn } from "../items.ts";
import { logSecret } from "../log.ts";
import type { GameState, ItemState, PlayerState } from "../types.ts";

export type JettisonActionData = { type: "jettison"; item: string };

/**
 * Jettison (decided 2026-10-16, #28): destroys a corpse you carry, in a `jettison.rooms` room (the four bays).
 * 0 AP by default. Secret (decided 2026-10-18, was covert): room history if another living player is in the room or a camera is.
 */
export class JettisonAction extends Action<JettisonActionData> {
  override visibility: ActionVisibility = "secret";

  constructor() {
    super("jettison", { item: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.jettison.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): JettisonActionData[] {
    if (!state.config.jettison.rooms.includes(player.room)) return [];
    return carriedCorpses(state, player).map((item) => ({ type: "jettison", item: item.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: JettisonActionData): string | null {
    if (!state.config.jettison.rooms.includes(player.room)) return "cant_jettison";
    if (!carriedCorpses(state, player).some((i) => i.id === target.item)) return "cant_jettison";
    return null;
  }

  override dirtChance(state: Readonly<GameState>): number {
    return state.config.jettison.dirtyChance;
  }

  override injuryChance(state: Readonly<GameState>): number {
    return state.config.jettison.injuryChance;
  }

  override apply(state: GameState, player: PlayerState, target: JettisonActionData): void {
    const corpse = removeItem(state, target.item);
    recordStat(state, player, "corpses_jettisoned");
    const body = state.players.find((p) => p.id === corpse.of)?.character ?? "";
    logSecret(state, player.id, "jettisoned", { name: player.character, body });
  }
}

function carriedCorpses(state: Readonly<GameState>, player: Readonly<PlayerState>): ItemState[] {
  return itemsIn(state, { kind: "player", id: player.id }).filter((i) => i.type === CORPSE_ITEM);
}
