// Which way someone sits on a chair, and where the chairs are. Pure.

import type { RoomLayout, ShipLayout } from "@mush2/shared";
import type { Seat } from "./scene.ts";

/**
 * The seat for a chair that faces the given way. The art has two sitting poses, facing down-right
 * (+x) and up-left (-x); the other two directions mirror them. Chairs without a direction (stools)
 * are sat on facing down-right.
 */
export function seatFor(dir: string | undefined): Seat {
  if (dir === "left") return { facing: "back", flip: false };
  if (dir === "up") return { facing: "back", flip: true };
  if (dir === "down") return { facing: "face", flip: true };
  return { facing: "face", flip: false };
}

/**
 * The direction of the chair on a cell of the room, "" for one without a direction (a stool), or undefined
 * if there's no chair there.
 */
export function chairAt(layout: ShipLayout, room: RoomLayout | undefined, cell: { x: number; y: number }): string | undefined {
  const t = room?.tiles.find((t) => t.kind === "entity" && t.x === cell.x && t.y === cell.y && layout.slices[t.slice]?.flags.includes("chair"));
  return t ? layout.slices[t.slice]?.dir ?? "" : undefined;
}
