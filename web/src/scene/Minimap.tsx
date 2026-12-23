// The whole ship as a small deck plan in the corner of the room view. Your
// room is drawn in color; every other room is fogged to a grey silhouette,
// with the iTrackies in it as faded markers (their owners may be elsewhere, #802). Doors
// are marked in the walls. Each person is a small character bust. Without ACTOPI you
// only know who is in your own room; everyone else is a mush.png icon. A marker you can see is wrong has an X badge.
//
// Collapsed by default. A mouse expands it on hover, and hovering a room
// names it and the people in it; leaving the map collapses it. Touch has no
// hover, so a tap expands it (with a close button) and tapping a room names it
// the same way. Keyboard focus on a room names it too. In development, with the infiniteMp cheat on, a double click
// on a room teleports you there through the Superkube's teleport option. Presentational only: whether it is open is the room view's
// focus (useRoomFocus), so it never expands over the inventory or notes, and arriving in a room keeps it open. In a replay,
// a double press on a room (two clicks or taps) switches the room camera to it.

import { memo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import type { DoorId, InvalidMarker, RoomId } from "@mush2/shared";
import { RoomCaption, SHIP_PLAN, ShipPlanSvg, type MinimapPerson } from "./ShipPlanMap.tsx";
import type { MinimapBrokenEquipment } from "./plan.ts";
import { DOUBLE_PRESS_MS } from "../hud/DoublePress.tsx";
import { sameArrayShallow, sameInvalidMarkers, sameMinimapPeople, sameSet } from "../hud/viewCompare.ts";

export const Minimap = memo(function Minimap({
  here,
  youId,
  people,
  unidentified,
  invalidMarkers,
  reachable,
  burningRooms = [],
  brokenDoors = [],
  brokenEquipment = [],
  open,
  onOpenChange,
  hoverable,
  onTeleport,
  onWatchRoom,
}: {
  /** The room you are in. */
  here: RoomId;
  /** Your id, or nothing when the view has no self (an observer): no dot is highlighted as you. */
  youId?: string | undefined;
  /** Everyone you can place, including you when there is a you. */
  people: MinimapPerson[];
  /** Rooms of people you can't identify (ACTOPI off), one entry each. */
  unidentified: RoomId[];
  /** iTrackies you can see are away from their owner (#802). */
  invalidMarkers: readonly InvalidMarker[];
  reachable: Set<RoomId>;
  /** Rooms on fire revealed ship-wide by Fire Detectors or player reports. */
  burningRooms?: readonly RoomId[];
  /** Broken doors revealed ship-wide by Defective piston sensors. */
  brokenDoors?: readonly DoorId[];
  /** Reported broken equipment (by players, the Anomaly detector, or the public Gravity Simulator). */
  brokenEquipment?: readonly MinimapBrokenEquipment[];
  /** Expanded by a tap (touch), with a close button. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A mouse hovering expands it; off while another overlay is open. */
  hoverable: boolean;
  /** Development only, with the infiniteMp cheat: a double click on a room teleports you there (the Superkube's teleport). */
  onTeleport?: ((room: RoomId) => void) | undefined;
  /** A replay: a double press on a room (two clicks, taps or Enter presses) watches it with the room camera. */
  onWatchRoom?: ((room: RoomId) => void) | undefined;
}) {
  const { t } = useTranslation();
  const [hovering, setHovering] = useState(false);
  const [pointed, setPointed] = useState<RoomId | null>(null);
  const expanded = open || (hovering && hoverable);

  // Arriving somewhere new keeps the map open but forgets the room you pointed at (the derived-state pattern).
  const [lastHere, setLastHere] = useState(here);
  if (lastHere !== here) {
    setLastHere(here);
    setPointed(null);
  }
  // Closed from outside (Escape, another overlay opening, a tab switch): reopening starts from your own room.
  if (!expanded && pointed !== null) setPointed(null);

  const close = () => {
    onOpenChange(false);
    setPointed(null);
  };

  // Counted from clicks, not the dblclick event, so two taps work too (as the action buttons count them).
  const lastPress = useRef<{ room: RoomId; at: number } | null>(null);
  const pressRoom = (room: RoomId) => {
    const last = lastPress.current;
    const now = performance.now();
    if (last && last.room === room && now - last.at < DOUBLE_PRESS_MS) {
      lastPress.current = null;
      if (room !== here) onWatchRoom?.(room);
      return;
    }
    lastPress.current = { room, at: now };
  };

  // Only real pointers hover; touch taps instead.
  const touch = (e: PointerEvent) => e.pointerType === "touch";

  return (
    <section
      className={`minimap${expanded ? " expanded" : ""}`}
      style={{ "--cols": SHIP_PLAN.width } as CSSProperties}
      aria-label={t(($) => $.minimap.title)}
      onPointerEnter={(e) => !touch(e) && setHovering(true)}
      onPointerLeave={(e) => {
        if (touch(e)) return;
        setHovering(false);
        setPointed(null);
      }}
    >
      <ShipPlanSvg
        here={here}
        youId={youId}
        people={people}
        unidentified={unidentified}
        invalidMarkers={invalidMarkers}
        reachable={reachable}
        burningRooms={burningRooms}
        brokenDoors={brokenDoors}
        brokenEquipment={brokenEquipment}
        pointed={pointed}
        interactive={expanded}
        onPoint={setPointed}
        onDoubleClickRoom={onTeleport ? (room) => room !== here && onTeleport(room) : undefined}
        onSelectRoom={onWatchRoom ? pressRoom : undefined}
        onPointerUpSvg={(e) => touch(e) && !expanded && onOpenChange(true)}
        onPointerUpRoom={(room, e) => touch(e) && expanded && setPointed(room)}
      />
      {expanded && (
        <RoomCaption
          pointed={pointed}
          here={here}
          youId={youId}
          people={people}
          unidentified={unidentified}
          invalidMarkers={invalidMarkers}
          burningRooms={burningRooms}
          brokenEquipment={brokenEquipment}
          emptyText={t(($) => $.minimap.selectRoom)}
          onClose={open ? close : undefined}
          closeLabel={t(($) => $.minimap.close)}
        />
      )}
    </section>
  );
}, (a, b) =>
  a.here === b.here &&
  a.youId === b.youId &&
  a.open === b.open &&
  a.onOpenChange === b.onOpenChange &&
  a.hoverable === b.hoverable &&
  a.onTeleport === b.onTeleport &&
  a.onWatchRoom === b.onWatchRoom &&
  a.brokenEquipment === b.brokenEquipment &&
  sameMinimapPeople(a.people, b.people) &&
  sameArrayShallow(a.unidentified, b.unidentified) &&
  sameInvalidMarkers(a.invalidMarkers, b.invalidMarkers) &&
  sameSet(a.reachable, b.reachable) &&
  sameArrayShallow(a.burningRooms, b.burningRooms) &&
  sameArrayShallow(a.brokenDoors, b.brokenDoors));
