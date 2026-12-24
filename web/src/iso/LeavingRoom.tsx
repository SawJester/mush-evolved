// Leaving a room, you first walk to its door. The move has already happened (the view says you're
// in the new room), so this is display only: the room view keeps showing the room you left, as you
// last saw it, until you reach the door to where you went, then switches. Nothing waits for it.
// With the instant actions cheat (`teleport`), or `snap` (a replay's jump), it switches at once.

import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import type { RoomId } from "@mush2/shared";
import { IsoRoom } from "./IsoRoom.tsx";
import { companionOf } from "./party.ts";
import type { DoorTrip } from "./walkGoals.ts";

type Props = ComponentProps<typeof IsoRoom>;
/** The part of the props that describes the room itself, frozen while walking out of it. */
type Scene = Pick<Props, "room" | "occupants" | "nearby" | "corpses" | "drones" | "equipment" | "onFire" | "defaced">;

const NOTHING_REACHABLE = new Set<RoomId>();

export function LeavingIsoRoom(props: Omit<Props, "leaving" | "onLeft">) {
  const live: Scene = { room: props.room, occupants: props.occupants, nearby: props.nearby, corpses: props.corpses, drones: props.drones, equipment: props.equipment, onFire: props.onFire, defaced: props.defaced };
  // The room as last drawn live, and the one being walked out of, if any.
  const last = useRef(live);
  const [leaving, setLeaving] = useState<(Scene & { with: DoorTrip["with"] }) | null>(null);
  // Whoever you go about with in the new room walks out with you (not one the move parted you from).
  // With the instant actions cheat you teleport, so there's no walk out to show; nor when snapping (a replay's jump).
  if (!leaving && !props.teleport && !props.snap && live.room !== last.current.room) {
    const companion = companionOf(live.occupants);
    const me = last.current.occupants.find((o) => o.you)?.id;
    const occupants = last.current.occupants.map((o) => {
      const goes = o.you || o.id === companion;
      const parted = companion === undefined && (o.you || o.follows === me);
      // Whoever goes is up: they can be taken out of bed.
      return { ...o, ...(goes && { lying: undefined }), ...(parted && { follows: undefined }) };
    });
    setLeaving({ ...last.current, occupants, with: companion });
  }
  // Back in the room being left before reaching its door, or snapping mid-walk: just stay.
  if (leaving && (leaving.room === live.room || props.snap)) setLeaving(null);
  useLayoutEffect(() => {
    if (!leaving) last.current = live;
  });
  /** At the door: show where you are now. */
  const arrived = () => {
    last.current = live;
    setLeaving(null);
  };

  if (!leaving || leaving.room === live.room) return <IsoRoom {...props} leaving={null} onLeft={arrived} />;
  // Walking out: the old room, with nothing to select or go through.
  const { with: companion, ...scene } = leaving;
  // Whoever goes has done with the move: their bar is what they're busy with now, if anything.
  const occupants = scene.occupants.map((o) => (o.you || o.id === companion ? { ...o, busy: live.occupants.find((l) => l.id === o.id)?.busy } : o));
  return (
    <IsoRoom
      {...props}
      {...scene}
      occupants={occupants}
      reachable={NOTHING_REACHABLE}
      selected={null}
      selectedDoor={null}
      leaving={{ room: props.room, with: companion }}
      onLeft={arrived}
    />
  );
}
