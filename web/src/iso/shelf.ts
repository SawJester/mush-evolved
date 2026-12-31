// Where to stand at a room's shelf, for taking and dropping items (useActingOn.ts). Pure.

import type { RoomLayout, ShipLayout } from "@mush2/shared";
import { isLockerSlice } from "./equipmentTiles.ts";
import { standSpots, walkPath } from "./placement.ts";

type Cell = { x: number; y: number };

/**
 * The cells to stand on at any side of any of the room's shelves (a storage room draws several), fewest steps from
 * `from` first. Already at one, `from` itself comes first, so moving several items doesn't shuffle you along it. Empty in
 * a room with no shelf.
 */
export function shelfSpots(layout: ShipLayout, room: RoomLayout, cells: readonly Cell[], from: Cell): Cell[] {
  const spots = room.tiles.flatMap((tile, index) => {
    const isShelf = tile.kind === "entity" && isLockerSlice(layout, tile.slice);
    return isShelf ? standSpots(layout, room, index, cells) : [];
  });
  // From a seat off the floor there is no path to measure: every spot counts as equally far, and keeps its order.
  const unreachable = cells.length + 1;
  const measured = spots.map((cell) => ({ cell, steps: walkPath(cells, from, cell)?.length ?? unreachable }));
  measured.sort((a, b) => a.steps - b.steps);
  return measured.map(({ cell }) => cell);
}
