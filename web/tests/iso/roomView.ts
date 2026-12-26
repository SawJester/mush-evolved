// Props for tests that render the room view: an empty, quiet room, changed a value at a time.

import type { RoomId, ShipLayout } from "@mush2/shared";
import type { RoomViewProps } from "../../src/iso/roomViewProps.ts";

type Group = "room" | "ship" | "you" | "camera" | "selection" | "on";
/** Changes to some props: only the values named in each group. */
export type Changes = { [G in Group]?: Partial<RoomViewProps[G]> } & Pick<RoomViewProps, "snap">;

/** The props with the changes made. Every group is a new object, as `GameView` passes them. */
export const changed = (props: RoomViewProps, { room, ship, you, camera, selection, on, ...top }: Changes = {}): RoomViewProps => ({
  ...props,
  ...top,
  room: { ...props.room, ...room },
  ship: { ...props.ship, ...ship },
  you: { ...props.you, ...you },
  camera: { ...props.camera, ...camera },
  selection: { ...props.selection, ...selection },
  on: { ...props.on, ...on },
});

export const quietRoom = (layout: ShipLayout, id: RoomId): RoomViewProps => ({
  layout,
  titleId: "title",
  room: { id, occupants: [], nearby: {}, corpses: [], drones: [], equipment: [], brokenDoors: new Set(), doorMoves: new Map(), bubbles: new Map() },
  ship: { pilgredRepaired: false, pace: "orbiting", planet: null, turn: null },
  you: { reachable: new Set(), actingOn: null, sentCount: 0, teleport: false },
  camera: { zoom: 1, fogDepth: 1 },
  selection: { target: null, door: null },
  on: { move: () => {}, walk: () => {}, select: () => {}, clear: () => {}, doorTap: () => {}, zoomStep: () => {} },
});
