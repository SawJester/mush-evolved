// Grid basics the isometric view's other modules share: the projection, the placed-sprite types,
// and which edges walls stand on. Pure, like the rest of placement.

import type { ShipLayout, SliceInfo, TileKind } from "@mush2/shared";

/** Half the width of one cell's diamond, in pixels (V2DIso.R). */
export const R = 16;

/** Grid cell -> pixel position of the cell's anchor (V2DIso.grid2px). */
export const gridToPx = (x: number, y: number) => ({ x: (x - y) * R, y: (x + y) * (R / 2) });

export interface PlacedSprite {
  key: string;
  /** Id of the room this sprite belongs to. */
  room: string;
  kind: TileKind | "actor";
  cell: { x: number; y: number };
  /** Top-left corner on screen, in unscaled pixels, relative to the room origin. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** Paint order; higher draws in front. */
  order: number;
  slice: string;
  sheet: string;
  /** Source rectangle of the frame in the sheet image. */
  sx: number;
  sy: number;
  flipX: boolean;
  flipY: boolean;
  door?: { target: string };
}

export interface Actor {
  id: string;
  cell: { x: number; y: number };
  /** Sprite frame size; the original drew characters at offset (2, -12). */
  width: number;
  height: number;
  /** Lies on the furniture it overlaps (a bed), so it is drawn over it. */
  onTop?: boolean;
  /** Extra screen offset in pixels, past the cell's (a bed's `ofsx`/`ofsy`, `lyingPose`). */
  shift?: { x: number; y: number };
  /** A body on the floor: the way its head points from `cell`, onto the next cell back (`headCell`). People there are drawn over it. */
  head?: "x" | "y";
}

/** Draw offset the original client used for 32x48 crew sprites (Data.hx regChar). */
export const ACTOR_OFFSET = { x: 2, y: -12 } as const;

/**
 * Which way each wall slice runs: along x (the main axis, on its cell's +y edge), along y (the cross
 * axis, on its +x edge), or both (`corner_02`, the original's front corner). Posts and front-edge doors
 * stand on no edge; doors run by their footprint (see `wallRuns`).
 */
export const WALL_RUNS: Readonly<Record<string, "x" | "y" | "xy">> = {
  BIG_WALL_L: "y",
  WALL_L_DECK: "y",
  BIG_WALL_R: "x",
  WALL_R_DECK: "x",
  corner_02: "xy",
};

/** The edges a wall or door tile stands on, as the cells whose +y edge (x) or +x edge (y) it is. */
export function wallRuns(layout: ShipLayout, t: { kind: TileKind | "actor"; slice: string; x: number; y: number }): { axis: "x" | "y"; x: number; y: number }[] {
  if (t.kind === "wall") {
    const run = WALL_RUNS[t.slice] ?? "";
    return [...(run.includes("x") ? [{ axis: "x" as const, x: t.x, y: t.y }] : []), ...(run.includes("y") ? [{ axis: "y" as const, x: t.x, y: t.y }] : [])];
  }
  if (t.kind !== "door" || FRONT_DOORS.has(t.slice)) return [];
  const [w] = layout.slices[t.slice]?.footprint ?? [1, 1];
  return w > 1
    ? [{ axis: "x", x: t.x, y: t.y }, { axis: "x", x: t.x - 1, y: t.y }]
    : [{ axis: "y", x: t.x, y: t.y }, { axis: "y", x: t.x, y: t.y - 1 }];
}

/**
 * Doors on a room's two front edges. The original drew no front walls, so
 * these are floor-level thresholds; once the room behind the door is drawn,
 * its own door on the same cell takes over and these are left out.
 */
export const FRONT_DOORS = new Set(["DOOR_BL", "DOOR_BR"]);

export function frameRect(slice: SliceInfo, frame: number) {
  return {
    sx: slice.x + (frame % slice.framesX) * slice.width,
    sy: slice.y + Math.floor(frame / slice.framesX) * slice.height,
  };
}

