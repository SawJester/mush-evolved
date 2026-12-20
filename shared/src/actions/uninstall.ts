import { Action, type ActionCost, isString } from "./action.ts";
import { isTubeItem } from "./install.ts";
import { CAMERA_EQUIPMENT } from "../equipment.ts";
import { hasSpace, produceItem } from "../items.ts";
import { logPublic } from "../log.ts";
import { recordStat } from "../stats.ts";
import type { Container, GameState, ItemState, PlayerState } from "../types.ts";

export type UninstallActionData = { type: "uninstall"; equipment: string } | { type: "uninstall"; item: string };

/**
 * Uninstall (#35, owner 2026-10-17; pneumatic tubes 2026-12-05, owner):
 * - Camera (`equipment`): takes the room's camera out of the room's equipment and gives you a `camera` item
 *   (into the room if you have no space, like `produceItem` everywhere).
 * - Pneumatic tube (`item`): removes `installed` from the tube in your room and puts it into your inventory
 *   (or leaves it on the room floor if your inventory is full).
 * Logged publicly.
 */
export class UninstallAction extends Action<UninstallActionData> {
  override onBrokenItem = true;

  constructor() {
    super("uninstall");
  }

  /** An installed item (pneumatic tube) or equipment (camera); an item wins if both are sent. */
  override parse(raw: Readonly<Record<string, unknown>>): UninstallActionData | null {
    if (isString(raw.item)) return { type: "uninstall", item: raw.item };
    if (isString(raw.equipment)) return { type: "uninstall", equipment: raw.equipment };
    return null;
  }

  /** An Engineer point (`resources.eng`) makes one use free (owner, 2026-11-09). */
  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>): ActionCost {
    return player.resources.eng > 0 ? { ap: 0, mp: 0, paidBy: "eng" } : { ap: state.config.uninstall.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): UninstallActionData[] {
    return [
      ...cameras(state, player).map((e): UninstallActionData => ({ type: "uninstall", equipment: e.id })),
      ...installedTubes(state, player).map((i): UninstallActionData => ({ type: "uninstall", item: i.id })),
    ];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: UninstallActionData): string | null {
    if ("equipment" in target) {
      return cameras(state, player).some((e) => e.id === target.equipment) ? null : "cant_uninstall";
    }
    return installedTubes(state, player).some((i) => i.id === target.item) ? null : "cant_uninstall";
  }

  override dirtChance(state: Readonly<GameState>): number {
    return state.config.uninstall.dirtyChance;
  }

  override injuryChance(state: Readonly<GameState>): number {
    return state.config.uninstall.injuryChance;
  }

  override apply(state: GameState, player: PlayerState, target: UninstallActionData): void {
    recordStat(state, player, "equipment_uninstalled");
    if ("item" in target) {
      const index = state.items.findIndex((i) => i.id === target.item);
      const [item] = state.items.splice(index, 1) as [ItemState];
      delete item.installed;
      const mine: Container = { kind: "player", id: player.id };
      item.at = hasSpace(state, mine) ? mine : { kind: "room", id: player.room };
      state.items.push(item);
      logPublic(state, player.room, "tubeUninstalled", { name: player.character, item: item.type });
      return;
    }
    const list = state.equipment[player.room]!;
    list.splice(list.findIndex((e) => e.id === target.equipment), 1);
    produceItem(state, player, "camera");
    logPublic(state, player.room, "cameraUninstalled", { name: player.character });
  }
}

function cameras(state: Readonly<GameState>, player: Readonly<PlayerState>) {
  return (state.equipment[player.room] ?? []).filter((e) => e.type === CAMERA_EQUIPMENT);
}

function installedTubes(state: Readonly<GameState>, player: Readonly<PlayerState>): ItemState[] {
  return state.items.filter((i) => isTubeItem(i.type) && i.installed === true && i.at.kind === "room" && i.at.id === player.room);
}
