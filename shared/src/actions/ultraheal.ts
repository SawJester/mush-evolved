import { Action, type ActionCost, isString } from "./action.ts";
import { heal as healHp } from "../death.ts";
import { logDiseaseEnded, removeDisease } from "../diseases.ts";
import { ALIEN_OIL_ITEM } from "../itemIds.ts";
import { isWorking, itemsIn, removeItem } from "../items.ts";
import { logPublic } from "../log.ts";
import { recordStat } from "../stats.ts";
import type { GameState, ItemState, PlayerState } from "../types.ts";

export type UltrahealActionData = { type: "ultraheal"; item: string };

/**
 * Ultraheal (owner, 2026-11-28, eMushpedia "Jar of Alien Oil"): use up a carried jar of alien oil on yourself, for
 * `alienOil.ultraheal.cost.ap` (0) AP, to go to full HP and lose every injury and disease (`config.diseases.allInjuries`
 * and `allDiseases`). Disorders and curses stay. Mush and humans alike; offered even when healthy. Public room history.
 * It always makes you dirty (`alienOil.ultraheal.dirtyChance` = 1; the apron and the usual dirt modifiers still apply).
 */
export class UltrahealAction extends Action<UltrahealActionData> {
  constructor() {
    super("ultraheal", { item: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): UltrahealActionData[] {
    const jar = jarOf(state, player);
    return jar ? [{ type: "ultraheal", item: jar.id }] : [];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: UltrahealActionData): string | null {
    return jarsOf(state, player).some((i) => i.id === target.item) ? null : "no_alien_oil";
  }

  override getCost(state: Readonly<GameState>): ActionCost {
    return { ap: state.config.alienOil.ultraheal.cost.ap, mp: 0 };
  }

  override dirtChance(state: Readonly<GameState>): number {
    return state.config.alienOil.ultraheal.dirtyChance;
  }

  override apply(state: GameState, player: PlayerState, target: UltrahealActionData): void {
    removeItem(state, target.item);
    const { allDiseases, allInjuries } = state.config.diseases;
    const cured = player.modifiers.filter((m) => allDiseases.includes(m) || allInjuries.includes(m));
    for (const name of cured) removeDisease(state, player, name);
    healHp(state, player, player.maxHp); // after the cures, which may raise max HP
    recordStat(state, player, "ultraheals_used");
    logPublic(state, player.room, "ultrahealed", { name: player.character });
    for (const name of cured) logDiseaseEnded(state, player, name);
  }
}

const jarsOf = (state: Readonly<GameState>, p: Readonly<PlayerState>): ItemState[] =>
  itemsIn(state, { kind: "player", id: p.id }).filter((i) => i.type === ALIEN_OIL_ITEM && isWorking(i));

/** The carried working jar of alien oil Ultraheal and Inject fuel use up. */
export const jarOf = (state: Readonly<GameState>, p: Readonly<PlayerState>): ItemState | undefined => jarsOf(state, p)[0];
