// The room view, as the rest of the client uses it: the only way in from outside `iso/` (props in roomViewProps.ts).
//
// Leaving a room, you first walk to its door. The move has already happened (the view says you're
// in the new room), so this is display only: the room view keeps showing the room you left, as you
// last saw it, until you reach the door to where you went, then switches. Nothing waits for it.
// With the instant actions cheat (`you.teleport`), or `snap` (a replay's jump), it switches at once.

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RoomId } from "@mush2/shared";
import { IsoRoom } from "./IsoRoom.tsx";
import { companionOf } from "./party.ts";
import type { RoomScene, RoomSelection, RoomViewProps } from "./roomViewProps.ts";
import type { DoorTrip } from "./walkGoals.ts";

/** The parts of the room that stay live while you walk out of it; the rest is frozen as you last saw it. */
type LivePart = "hostiles" | "gas" | "brokenDoors" | "doorMoves" | "bubbles" | "flashes";
type Frozen = Omit<RoomScene, LivePart>;

const NOTHING_REACHABLE = new Set<RoomId>();
const NOTHING_SELECTED: Pick<RoomSelection, "target" | "door"> = { target: null, door: null };

export function RoomView(props: RoomViewProps) {
  const { room, you, selection, snap } = props;
  const { hostiles, gas, brokenDoors, doorMoves, bubbles, flashes, ...live } = room;
  // The room as last drawn live, and the one being walked out of, if any.
  const last = useRef<Frozen>(live);
  const [leaving, setLeaving] = useState<{ scene: Frozen; with: DoorTrip["with"] } | null>(null);
  // Whoever you go about with in the new room walks out with you (not one the move parted you from).
  // With the instant actions cheat you teleport, so there's no walk out to show; nor when snapping (a replay's jump).
  if (!leaving && !you.teleport && !snap && room.id !== last.current.id) {
    const companion = companionOf(room.occupants);
    const me = last.current.occupants.find((o) => o.you)?.id;
    const occupants = last.current.occupants.map((o) => {
      const goes = o.you || o.id === companion;
      const parted = companion === undefined && (o.you || o.follows === me);
      // Whoever goes is up: they can be taken out of bed.
      return { ...o, ...(goes && { lying: undefined }), ...(parted && { follows: undefined }) };
    });
    setLeaving({ scene: { ...last.current, occupants }, with: companion });
  }
  // Back in the room being left before reaching its door, or snapping mid-walk: just stay.
  if (leaving && (leaving.scene.id === room.id || snap)) setLeaving(null);
  useLayoutEffect(() => {
    if (!leaving) last.current = live;
  });
  /** At the door: show where you are now. */
  const arrived = () => {
    last.current = live;
    setLeaving(null);
  };
  // Whoever goes has done with the move: their bar is what they're busy with now, if anything.
  const occupants = useMemo(
    () => leaving?.scene.occupants.map((o) => (o.you || o.id === leaving.with ? { ...o, busy: room.occupants.find((l) => l.id === o.id)?.busy } : o)),
    [leaving, room.occupants],
  );

  if (!leaving || !occupants || leaving.scene.id === room.id) return <IsoRoom {...props} leaving={null} onLeft={arrived} />;
  // Walking out: the old room, with nothing to select or go through.
  return (
    <IsoRoom
      {...props}
      room={{ ...leaving.scene, occupants, hostiles, gas, brokenDoors, doorMoves, bubbles, flashes }}
      you={{ ...you, reachable: NOTHING_REACHABLE }}
      selection={{ ...selection, ...NOTHING_SELECTED }}
      leaving={{ room: room.id, with: leaving.with }}
      onLeft={arrived}
    />
  );
}
