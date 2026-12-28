import { ICARUS_EQUIPMENT } from "./actions/icarus_takeoff.ts";
import { JUKEBOX_EQUIPMENT } from "./equipment.ts";
import { seesShield } from "./itemView.ts";
import { songAt } from "./jukebox.ts";
import { interfaceId, PATROL_INTERFACE, PATROL_SHIPS } from "./patrol.ts";
import type { Equipment, EquipmentView, GameState, PlayerState } from "./types.ts";

export interface EquipmentSight {
  jelly: boolean;
  shield: boolean;
  /** Knows every death (#464), so also a patrol ship lost with a pilot whose death is unknown. */
  deaths: boolean;
}

export const ALL_EQUIPMENT_SIGHT: EquipmentSight = { jelly: true, shield: true, deaths: true };
export const PUBLIC_EQUIPMENT_SIGHT: EquipmentSight = { jelly: false, shield: false, deaths: false };

export function equipmentSightFor(viewer: Readonly<PlayerState>): EquipmentSight {
  return {
    jelly: viewer.role === "mush" && viewer.alive,
    shield: seesShield(viewer),
    deaths: viewer.role === "mush" || !viewer.alive,
  };
}

export function projectEquipment(
  state: Readonly<GameState>,
  { id, type, broken, jelly, shield }: Readonly<Equipment>,
  sight: EquipmentSight,
): EquipmentView {
  // Out and destroyed are known in the bay, where the ship is missing (owner, 2026-10-24); a docked ship's armor too,
  // so Renovate being offered tells nothing new (owner, 2026-10-28).
  const ship = type === PATROL_INTERFACE ? PATROL_SHIPS.find((s) => interfaceId(s) === id) : undefined;
  const shipState = ship && state.patrolShips[ship.id];
  // A ship lost on a planet with its pilot still shows as out until their death is known (#466).
  const destroyed = shipState?.destroyed && (sight.deaths || !state.players.some((p) => p.deathHolds?.ship === ship!.id));
  // Its charges too (owner, 2026-12-12), except the unarmed Pasiphae's.
  const docked =
    shipState &&
    !shipState.out &&
    !shipState.destroyed && {
      armor: shipState.armor,
      maxArmor: state.config.patrol.armor[ship.kind],
      ...(ship.kind !== "pasiphae" && { charges: shipState.charges }),
    };
  // The Icarus is missing from its bay while away or once lost (owner, 2026-11-07); both are public anyway.
  const out = shipState?.out || (type === ICARUS_EQUIPMENT && ((state.expedition !== null && state.expedition.ship === null) || state.icarusLost));
  // The song playing this cycle, to anyone in the jukebox's room (they hear it); a broken jukebox plays nothing.
  const song = type === JUKEBOX_EQUIPMENT && !broken ? songAt(state)?.character : undefined;
  return {
    id,
    type,
    ...(broken && { broken }),
    ...(song !== undefined && { song }),
    ...(jelly !== undefined && sight.jelly && { jelly }),
    ...(shield !== undefined && sight.shield && { shield }),
    ...(out && { out: true as const }),
    ...(destroyed && { destroyed: true as const }),
    ...docked,
  };
}

/** One piece of room equipment as an all-seeing replay view sees it (exposes jelly and shield). Replay only. */
export function allSeeingEquipmentView(state: Readonly<GameState>, equipment: Readonly<Equipment>): EquipmentView {
  return projectEquipment(state, equipment, ALL_EQUIPMENT_SIGHT);
}

/** One piece of room equipment's public view (no jelly or shield), for room-public replay views (#652). */
export function publicEquipmentView(state: Readonly<GameState>, equipment: Readonly<Equipment>): EquipmentView {
  return projectEquipment(state, equipment, PUBLIC_EQUIPMENT_SIGHT);
}
