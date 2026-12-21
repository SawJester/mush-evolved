import { Action, COOLDOWN, isString } from "./action.ts";
import { equipmentHere, NEROX_EQUIPMENT } from "../equipment.ts";
import { dayOf } from "../helpers.ts";
import { BLUEPRINT_ITEM } from "../itemIds.ts";
import { produceItem } from "../items.ts";
import { logPublic } from "../log.ts";
import { rollWeighted } from "../rng.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type PrintBlueprintActionData = { type: "print_blueprint"; equipment: string };

/**
 * Print a random blueprint at the Nerox machine (NEROX project; owner, 2026-11-29; inspired by Mush: Respored):
 * `config.project.nerox.cost.ap` (0) AP, always succeeds, any living player (including Mush) at a working Nerox
 * machine in their room. Ship-wide cooldown: usable once per even day (`day % 2 === 0` and not yet used today);
 * shown disabled with remaining cycles on odd days and after use on an even day. Hands the blueprint to the actor
 * (inventory if there is room, else the room floor) and logs publicly in the room naming the blueprint.
 */
export class PrintBlueprintAction extends Action<PrintBlueprintActionData> {
  constructor() {
    super("print_blueprint", { equipment: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.project.nerox.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): PrintBlueprintActionData[] {
    return equipmentHere(state, player, NEROX_EQUIPMENT).map((e) => ({ type: "print_blueprint", equipment: e.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: PrintBlueprintActionData): string | null {
    if (!equipmentHere(state, player, NEROX_EQUIPMENT).some((e) => e.id === target.equipment)) return "cant_print_blueprint";
    const { day } = dayOf(state);
    if (day % 2 !== 0 || state.neroxPrintDay === day) return COOLDOWN;
    return null;
  }

  override cooldownLeft(state: Readonly<GameState>): number {
    const n = state.config.cyclesPerDay;
    const { day, cycleOfDay } = dayOf(state);
    const toNextDay = n - cycleOfDay + 1;
    return day % 2 !== 0 ? toNextDay : toNextDay + n;
  }

  override apply(state: GameState, player: PlayerState): void {
    const choices = Object.entries(state.config.project.nerox.buildsWeights);
    const builds = choices[rollWeighted(state, choices.map(([, w]) => w))]![0];
    const { item } = produceItem(state, player, BLUEPRINT_ITEM);
    item.builds = builds;
    state.neroxPrintDay = dayOf(state).day;
    recordStat(state, player, "blueprints_printed");
    logPublic(state, player.room, "printedBlueprint", { name: player.character, item: BLUEPRINT_ITEM, builds });
  }
}
