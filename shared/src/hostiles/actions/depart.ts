// Depart, a hostile NPC's action (owner, 2026-12-06): a hostile with every inventory slot full, in a room a ship of its
// kind boards into (the pirate ship's four bays), while such a ship is among the hunters (any one, not only the ship
// that brought it), leaves the Daedalus with everything it holds. It boards the oldest such ship, and its items become
// that ship's `loot`, a growing plant as an empty hydropot: shot down, the ship leaves them in space for scrapping
// (hunters.ts `damageHunter`); leaving on its own, it takes them away for good. Its kind's
// `depart.cost` (the pirate's 2 AP); a kind without `depart` never departs. Public room history: "Pirate (Steve) leaves
// aboard the pirate ship with their loot." Only the pirate has it so far, and it departs before anything else (../pirate.ts).

import { HostileAction } from "./action.ts";
import { hostileHasRoom } from "../../hostiles.ts";
import { logPublic } from "../../log.ts";
import type { GameState } from "../../types.ts";
import { hostileWho, type HostileState } from "../hostile.ts";

export type DepartHostileData = { type: "depart" };

/** The oldest hunter that takes this hostile's kind aboard and boards into its room, if one is out there (the list is in arrival order). */
const shipFor = (state: Readonly<GameState>, self: Readonly<HostileState>) =>
  state.hunters.list.find((h) => {
    const boarding = state.config.hunters.types[h.type].boarding;
    return boarding !== null && boarding.hostile === self.kind && boarding.rooms.includes(self.room);
  });

class DepartAction extends HostileAction<DepartHostileData> {
  constructor() {
    super("depart");
  }

  override candidates(state: Readonly<GameState>, self: Readonly<HostileState>): DepartHostileData[] {
    if (!state.config.hostiles.kinds[self.kind]?.depart) return [];
    return !hostileHasRoom(state, self) && shipFor(state, self) !== undefined ? [{ type: "depart" }] : [];
  }

  override cost(state: Readonly<GameState>, self: Readonly<HostileState>) {
    return { ap: state.config.hostiles.kinds[self.kind]!.depart!.cost.ap, mp: 0 };
  }

  override apply(state: GameState, self: HostileState): void {
    const ship = shipFor(state, self)!; // a candidate, so there is one
    const held = state.items.filter((i) => i.at.kind === "hostile" && i.at.id === self.id);
    // Only a hydropot holds a plant; it goes as an empty pot, as when its plant dies (botany.ts).
    for (const { at: _at, hiddenBy: _hiddenBy, privateTo: _privateTo, installed: _installed, spot: _spot, plant: _plant, ...item } of held) (ship.loot ??= []).push(item);
    state.items = state.items.filter((i) => !held.includes(i));
    state.hostiles = state.hostiles.filter((h) => h.id !== self.id);
    logPublic(state, self.room, "hostileDeparted", hostileWho(self));
  }
}

export const HOSTILE_DEPART: HostileAction = new DepartAction() as HostileAction;
