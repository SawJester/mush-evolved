import { Action, type ActionCost, isString } from "./action.ts";
import { canReachItem, itemsIn, isWorking, removeItem } from "../items.ts";
import { CAMERA_EQUIPMENT, cameraEquipmentId, hasCamera } from "../equipment.ts";
import { INPUT_TUBE_ITEM, OUTPUT_TUBE_ITEM, type ItemTypeId } from "../itemIds.ts";
import { logPublic } from "../log.ts";
import { offShip } from "../patrol.ts";
import { recordStat } from "../stats.ts";
import type { GameState, ItemState, PlayerState, RoomId } from "../types.ts";

export type InstallActionData = { type: "install"; item: string };

/** Whether an item type is one of the pneumatic tubes (`input_tube` or `output_tube`). */
export const isTubeItem = (type: ItemTypeId): boolean => type === INPUT_TUBE_ITEM || type === OUTPUT_TUBE_ITEM;

/** Whether `room` already has an installed pneumatic tube of `type`. */
export const hasInstalledTube = (state: Readonly<GameState>, room: RoomId, type: ItemTypeId): boolean =>
  state.items.some((i) => i.type === type && i.installed === true && i.at.kind === "room" && i.at.id === room);

/**
 * Install (approved 2026-10-17, #35; pneumatic tubes added 2026-12-05, owner):
 * - Camera: turns a carried working camera into `CAMERA` equipment of the room (at most one per room).
 * - Pneumatic tube (`input_tube` / `output_tube`): installs a reachable (carried or room floor) working tube
 *   onto the room floor with `installed: true` (at most one input and one output per room; stays visible as an item).
 * `install.cost.ap` AP (or 1 Engineer point), no tools, logged publicly. Never aboard a patrol ship or on a planet.
 */
export class InstallAction extends Action<InstallActionData> {
  constructor() {
    super("install", { item: isString });
  }

  /** An Engineer point (`resources.eng`) makes one use free (owner, 2026-11-09). */
  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>): ActionCost {
    return player.resources.eng > 0 ? { ap: 0, mp: 0, paidBy: "eng" } : { ap: state.config.install.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): InstallActionData[] {
    if (offShip(player.room)) return [];
    const items = [
      ...(hasCamera(state, player.room) ? [] : carriedCameras(state, player)),
      ...installableTubes(state, player),
    ];
    return items.map((item) => ({ type: "install", item: item.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: InstallActionData): string | null {
    if (offShip(player.room)) return "in_patrol_ship";
    const item = state.items.find((i) => i.id === target.item);
    if (!item || !isWorking(item)) return "cant_install";
    if (item.type === "camera") {
      if (item.at.kind !== "player" || item.at.id !== player.id) return "cant_install";
      if (hasCamera(state, player.room)) return "camera_already_installed";
      return null;
    }
    if (isTubeItem(item.type)) {
      if (item.installed || !canReachItem(state, player, item)) return "cant_install";
      if (hasInstalledTube(state, player.room, item.type)) return "tube_already_installed";
      return null;
    }
    return "cant_install";
  }

  override dirtChance(state: Readonly<GameState>): number {
    return state.config.install.dirtyChance;
  }

  override injuryChance(state: Readonly<GameState>): number {
    return state.config.install.injuryChance;
  }

  override apply(state: GameState, player: PlayerState, target: InstallActionData): void {
    const item = state.items.find((i) => i.id === target.item)!;
    recordStat(state, player, "equipment_installed");
    if (isTubeItem(item.type)) {
      const index = state.items.indexOf(item);
      state.items.splice(index, 1);
      delete item.hiddenBy;
      item.at = { kind: "room", id: player.room };
      item.installed = true;
      state.items.push(item);
      logPublic(state, player.room, "tubeInstalled", { name: player.character, item: item.type });
      return;
    }
    removeItem(state, target.item);
    (state.equipment[player.room] ??= []).push({ id: cameraEquipmentId(player.room), type: CAMERA_EQUIPMENT });
    logPublic(state, player.room, "cameraInstalled", { name: player.character });
  }
}

function carriedCameras(state: Readonly<GameState>, player: Readonly<PlayerState>): ItemState[] {
  return itemsIn(state, { kind: "player", id: player.id }).filter((i) => i.type === "camera" && isWorking(i));
}

function installableTubes(state: Readonly<GameState>, player: Readonly<PlayerState>): ItemState[] {
  return state.items.filter(
    (i) => isTubeItem(i.type) && !i.installed && isWorking(i) && canReachItem(state, player, i) && !hasInstalledTube(state, player.room, i.type),
  );
}
