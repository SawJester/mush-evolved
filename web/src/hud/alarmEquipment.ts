// Which broken equipment is an emergency (owner, 2026-12-05): a reported breakdown of one of these makes the alarm bar
// flash (`alarmOn` in ShipResources.tsx), and the minimap draws it orange instead of the broken-door gold.
import { GRAVITY_SIMULATOR, type PlayerView } from "@mush2/shared";

/**
 * Equipment whose reported breakdown trips the alarm. The Communications center also trips it through the Sol link
 * it drops (breakage.ts), even before anyone reports it.
 */
export const ALARM_EQUIPMENT: ReadonlySet<string> = new Set(["COM_CENTER", "OXYGEN_TANK", "EMERGENCY_REACTOR"]);

/** Equipment the minimap draws orange when broken: the alarm equipment plus the Gravity Simulator (owner, 2026-12-05). */
export const URGENT_EQUIPMENT: ReadonlySet<string> = new Set([...ALARM_EQUIPMENT, GRAVITY_SIMULATOR]);

/** Whether a reported breakdown should trip the alarm. */
export const alarmBreakdownReported = (alerts: Pick<PlayerView["alerts"], "reports">): boolean =>
  alerts.reports.some((r) => r.kind === "equipment" && ALARM_EQUIPMENT.has(r.equipment));
