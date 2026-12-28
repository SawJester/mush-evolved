// Reports and the alert bar (owner, 2026-11-14, #444; docs/rules/rules-design.md "Reports and the alert bar").
// A player reports a fire or a broken piece of equipment in their own room (actions/report.ts); the report lasts until
// the problem is fixed. Fire detectors (`FIRE_SENSOR`) report every fire and the Anomaly detector (`EQUIPMENT_SENSOR`)
// every broken piece of equipment; that coverage is derived here, never stored. The alert bar counts every fire and
// every broken piece of equipment, reported or not, but locates only the reported ones (`alertsFor`). The Gravity
// Simulator is never reported, by anyone or any detector (owner, 2026-11-22): its state is public, on its own gravity
// row (`Alerts.gravity`, gravity.ts), and it still counts as broken.

import type { CharacterId } from "./characters.ts";
import { GRAVITY_SIMULATOR, gravityAlert } from "./gravity.ts";
import { findPlayer, seemsAlive } from "./helpers.ts";
import { lostSeen } from "./patrol.ts";
import { projectActive } from "./projects.ts";
import { wouldBeHungry } from "./statuses.ts";
import type { DoorId, Equipment, GameState, Report, RoomId } from "./types.ts";

/** Who reported a problem: a crew member, or the detector that covers its kind. */
export type ReportSource = CharacterId | "FIRE_SENSOR" | "EQUIPMENT_SENSOR" | "DOOR_SENSOR";

/** One located problem on the alert bar. `id` is the broken equipment's, so the room view can smoke it from next door. */
export type AlertReport =
  | { kind: "fire"; room: RoomId; by: ReportSource }
  | { kind: "equipment"; room: RoomId; equipment: string; id: string; by: ReportSource }
  | { kind: "door"; door: DoorId; by: ReportSource };

/**
 * The alert bar (`PlayerView.alerts`): every fire, broken equipment and broken door counted, the reported ones located.
 * Broken doors are counted apart from equipment, as eMush's separate `broken_doors` alert does, for the alert bar's
 * doors section.
 */
export interface Alerts {
  fires: number;
  /** Broken equipment, doors not included. */
  broken: number;
  /** Broken doors. */
  doors: number;
  reports: AlertReport[];
  /** The Gravity Simulator: broken, restarting after a repair (gravity.ts), or null when gravity is on. */
  gravity: "broken" | "restarting" | null;
  /** Oxygen at `alerts.lowOxygen` or below (owner, 2026-12-08). Ship-wide, like `gravity`. */
  lowOxygen: boolean;
  /** Hull at `alerts.lowHull` or below (owner, 2026-12-08). Ship-wide. */
  lowHull: boolean;
  /** `alerts.famineHungry` or more living players hungry, Mush counted as if human (owner, 2026-12-08; Mush 2026-12-11). Ship-wide; never who, nor how many. */
  famine: boolean;
}

/** Equipment whose state is public, so it is never reported (owner, 2026-11-22): the Gravity Simulator. */
export const selfReported = (equipment: Readonly<Equipment>): boolean => equipment.type === GRAVITY_SIMULATOR;

/** Whether Fire detectors report every fire. */
export const firesDetected = (state: Readonly<GameState>): boolean => projectActive(state, "FIRE_SENSOR");

/** Whether the Anomaly detector reports every broken piece of equipment. */
export const breakdownsDetected = (state: Readonly<GameState>): boolean => projectActive(state, "EQUIPMENT_SENSOR");

/** Whether Defective piston sensors report every broken door. */
export const doorsDetected = (state: Readonly<GameState>): boolean => projectActive(state, "DOOR_SENSOR");

/** Every broken piece of equipment aboard, with its room. Items never count. */
export function brokenEquipment(state: Readonly<GameState>): { room: RoomId; equipment: Readonly<Equipment> }[] {
  return Object.entries(state.equipment).flatMap(([room, list]) => list.filter((e) => e.broken).map((equipment) => ({ room, equipment })));
}

/** Every broken door aboard. */
export function brokenDoors(state: Readonly<GameState>): DoorId[] {
  return Object.entries(state.doors)
    .filter(([, d]) => d.broken)
    .map(([id]) => id as DoorId);
}

/** Whether a fire in `room` is reported, by a player or by Fire detectors. */
export const fireReported = (state: Readonly<GameState>, room: RoomId): boolean =>
  firesDetected(state) || state.reports.some((r) => r.kind === "fire" && r.room === room);

/** Whether broken equipment `id` is reported, by a player or by the Anomaly detector. */
export const breakdownReported = (state: Readonly<GameState>, id: string): boolean =>
  breakdownsDetected(state) || state.reports.some((r) => r.kind === "equipment" && r.equipment === id);

/** Whether broken door `id` is reported, by a player or by Defective piston sensors. */
export const doorReported = (state: Readonly<GameState>, id: DoorId): boolean =>
  doorsDetected(state) || state.reports.some((r) => r.kind === "door" && r.door === id);

/** Whether a stored report's problem still exists (and no detector has taken it over). */
function stillOpen(state: Readonly<GameState>, report: Readonly<Report>): boolean {
  if (report.kind === "fire") return !firesDetected(state) && state.fires.includes(report.room);
  if (report.kind === "door") return !doorsDetected(state) && state.doors[report.door]?.broken === true;
  return !breakdownsDetected(state) && Object.values(state.equipment).some((list) => list.some((e) => e.id === report.equipment && e.broken));
}

/**
 * Drops every report whose problem is fixed (the fire out, the equipment or door working) or that a detector now covers,
 * so a fire that relights or equipment/door that breaks again starts unreported. Runs after every input (replay.ts
 * `applyInput`), which catches every way a problem gets fixed (actions, drones, Superkube) without hooking each one.
 * Returns `state` itself when nothing is stale, or a shallow copy with the new list (never mutates its input).
 */
export function pruneReports(state: GameState): GameState {
  const kept = state.reports.filter((r) => stillOpen(state, r));
  return kept.length === state.reports.length ? state : { ...state, reports: kept };
}

/** Drops the reports on a problem that is starting again (fire.ts, breakage.ts, doors.ts). Mutates a state the caller already cloned. */
export function forgetReports(state: GameState, problem: { room: RoomId } | { equipment: string } | { door: DoorId }): void {
  state.reports = state.reports.filter((r) =>
    "room" in problem
      ? !(r.kind === "fire" && r.room === problem.room)
      : "equipment" in problem
        ? !(r.kind === "equipment" && r.equipment === problem.equipment)
        : !(r.kind === "door" && r.door === problem.door),
  );
}

/** Every player hungry who is alive as far as the crew knows (an unknown death stays as it was, #466), Mush included as if they were human (`wouldBeHungry`). */
const hungryCount = (state: Readonly<GameState>): number => state.players.filter((p) => seemsAlive(p) && wouldBeHungry(state, p)).length;

/** The ship-wide alerts that are on or off (owner, 2026-12-08): low oxygen, low hull and famine. */
export function shipCrises(state: Readonly<GameState>): Pick<Alerts, "lowOxygen" | "lowHull" | "famine"> {
  const { lowOxygen, lowHull, famineHungry } = state.config.alerts;
  return { lowOxygen: state.ship.oxygen <= lowOxygen, lowHull: state.ship.hull <= lowHull, famine: hungryCount(state) >= famineHungry };
}

/** The alert bar for a living player; the same for every living player. The dead get none (view.ts `viewFor`). */
export function alertsFor(state: Readonly<GameState>): Alerts {
  const reporter = (by: string): CharacterId => findPlayer(state, by)!.character;
  const broken = brokenEquipment(state);
  const doors = brokenDoors(state);
  const fireReports: AlertReport[] = firesDetected(state)
    ? state.fires.map((room) => ({ kind: "fire", room, by: "FIRE_SENSOR" }))
    : state.reports.flatMap((r): AlertReport[] => (r.kind === "fire" && state.fires.includes(r.room) ? [{ kind: "fire", room: r.room, by: reporter(r.by) }] : []));
  const equipmentReports: AlertReport[] = breakdownsDetected(state)
    ? broken.flatMap(({ room, equipment }): AlertReport[] =>
        selfReported(equipment) ? [] : [{ kind: "equipment", room, equipment: equipment.type, id: equipment.id, by: "EQUIPMENT_SENSOR" }],
      )
    : state.reports.flatMap((r): AlertReport[] => {
        if (r.kind !== "equipment") return [];
        const found = broken.find((b) => b.equipment.id === r.equipment);
        return found ? [{ kind: "equipment", room: found.room, equipment: found.equipment.type, id: found.equipment.id, by: reporter(r.by) }] : [];
      });
  const doorReports: AlertReport[] = doorsDetected(state)
    ? doors.map((door) => ({ kind: "door", door, by: "DOOR_SENSOR" }))
    : state.reports.flatMap((r): AlertReport[] =>
        r.kind === "door" && state.doors[r.door]?.broken ? [{ kind: "door", door: r.door, by: reporter(r.by) }] : [],
      );
  return {
    fires: state.fires.length,
    broken: broken.length,
    doors: doors.length,
    reports: [...fireReports, ...equipmentReports, ...doorReports],
    gravity: gravityAlert(state),
    ...shipCrises(state),
  };
}

/**
 * Every alert on the ship-wide alert bar, as the web client's `alertTotal` counts them: each hunter, hostile aboard,
 * fire, broken piece of equipment, broken door and crew member lost on a planet, plus one each for the Gravity Simulator
 * while gravity is down (instead of counting it as broken equipment), the Sol link while it is down, low oxygen, low hull
 * and famine. Whatever any one player sees (Panic, owner 2026-12-08).
 */
export function shipAlertTotal(state: Readonly<GameState>): number {
  const a = alertsFor(state);
  const gravityBroken = a.gravity === "broken" ? 1 : 0;
  const lost = lostSeen(state, () => false).length; // as the crew sees it, or the count would give a death away (#466)
  const on = (flag: boolean) => (flag ? 1 : 0);
  return (
    state.hunters.list.length +
    state.hostiles.length +
    a.fires +
    a.broken -
    gravityBroken +
    a.doors +
    lost +
    on(a.gravity !== null) +
    on(!state.comms.linked) +
    on(a.lowOxygen) +
    on(a.lowHull) +
    on(a.famine)
  );
}

/** Whether door `id` (`A|B`, doors.ts `doorId`) is one of `room`'s. */
export const doorTouches = (id: DoorId, room: RoomId): boolean => id.split("|").includes(room);

/**
 * The alert bar of a living player without an iTrackie (owner, 2026-12-08): only what they see from their own room, its
 * fire, broken equipment and broken doors, counted and located as in `alerts`. The Gravity Simulator's state stays, as
 * it is public (`selfReported`), and so do the ship-wide low oxygen, low hull and famine.
 */
export function alertsInRoom(alerts: Readonly<Alerts>, state: Readonly<GameState>, room: RoomId): Alerts {
  const here = (r: AlertReport) => (r.kind === "door" ? doorTouches(r.door, room) : r.room === room);
  return {
    fires: state.fires.includes(room) ? 1 : 0,
    broken: (state.equipment[room] ?? []).filter((e) => e.broken).length,
    doors: brokenDoors(state).filter((d) => doorTouches(d, room)).length,
    reports: alerts.reports.filter(here),
    gravity: alerts.gravity,
    lowOxygen: alerts.lowOxygen,
    lowHull: alerts.lowHull,
    famine: alerts.famine,
  };
}
