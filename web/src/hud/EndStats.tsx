// The post-game page's Stats tab (#567): the crew's stats as one table (a row per stat, grouped as `StatId` is; a column
// per seat, headed by the bust), then the ship's as a second (a row per stat). Only stats someone recorded are listed.
// The table scrolls sideways inside its own box when the seats don't fit; the stat names and group labels stay put
// (sticky). Seats are headed by the character's given name. On a phone the crew table shows one seat at a time, picked
// from a portrait button's drop-down (as the dead Mush's watch button, WatchSelect), starting on your own seat.

import { Select } from "@base-ui/react/select";
import type { CrewReveal, PlayerId, PlayerView, PureShipStatId, ShipStatId, StatId } from "@mush2/shared";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { bustIcon } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { useMobile } from "../useMobile.ts";
import { Hint } from "./IconButton.tsx";

/** The crew stats in `StatId`'s order and groups (types/player.ts). */
const CREW_GROUPS = {
  movement: ["rooms_moved", "ap_spent", "mp_spent", "cycles_survived", "cycles_slept", "actions_performed", "actions_failed"],
  food: ["rations_eaten", "coffees_drunk", "meals_cooked", "showers_taken", "spiked_food_eaten"],
  health: ["hp_lost", "hp_healed", "heals_given", "diseases_treated", "surgeries_performed", "diseases_caught", "injuries_sustained", "disorders_gained"],
  engineering: ["repairs_completed", "hull_repaired", "fires_extinguished", "fires_started", "fuel_injected"],
  science: [
    "research_progress_added",
    "research_completed",
    "projects_progress_added",
    "projects_completed",
    "pilgred_progress_added",
    "pilgred_repaired",
    "plants_watered",
  ],
  navigation: ["planets_scanned", "planets_analyzed", "sectors_explored", "expeditions_joined", "hunters_killed", "asteroids_destroyed", "patrol_takeoffs"],
  social: ["chat_messages_total", "jokes_told", "comforts_given"],
  combat: ["damage_dealt_to_crew", "humans_killed", "mush_killed", "hostiles_killed"],
  mush: ["spores_extracted", "spores_placed", "conversions", "sabotages", "secret_actions_leaked"],
} as const satisfies Record<string, readonly StatId[]>;

/** The ship-wide stats that only the ship has, in `PureShipStatId`'s order. The crew's totals are the crew table's sums. */
const SHIP_STATS = [
  "total_days",
  "total_cycles",
  "humans_survived",
  "mush_survived",
  "total_deaths",
  "total_conversions",
  "total_mush_cured",
  "hull_lost_total",
  "lowest_hull_reached",
  "lowest_oxygen_reached",
  "lowest_fuel_reached",
  "cycles_at_zero_oxygen",
  "hunters_arrived",
  "hunters_destroyed",
  "hunters_escaped",
  "asteroids_arrived",
  "asteroids_hit",
  "asteroids_escaped",
  "incidents_occurred",
  "jumps_completed",
  "planets_orbited",
  "ship_sectors_explored",
  "expeditions_launched",
  "expeditions_lost_or_stranded",
  "patrol_ships_lost",
  "icarus_lost",
  "fruits_harvested",
] as const satisfies readonly PureShipStatId[];

// Every id listed exactly once: a new stat fails typecheck here until it has a place.
type Listed = (typeof CREW_GROUPS)[keyof typeof CREW_GROUPS][number] | (typeof SHIP_STATS)[number];
const _allListed: Exclude<StatId | PureShipStatId, Listed> extends never ? true : never = true;
void _allListed;

type GroupId = keyof typeof CREW_GROUPS;
const GROUP_IDS = Object.keys(CREW_GROUPS) as GroupId[];

export const EndStats = memo(function EndStats({
  crew,
  shipStats,
  youId,
  fmt,
}: {
  crew: readonly CrewReveal[];
  shipStats: PlayerView["shipStats"];
  youId: string;
  fmt: Intl.NumberFormat;
}) {
  const { t } = useTranslation();
  const names = useNames();
  const mobile = useMobile();
  const [picked, setPicked] = useState<PlayerId | undefined>(() => (crew.some((m) => m.id === youId) ? youId : crew[0]?.id));
  const seat = crew.find((m) => m.id === picked) ?? crew[0];
  const shown = mobile && seat ? [seat] : crew;
  const groups = GROUP_IDS.map((g) => ({ id: g, stats: CREW_GROUPS[g].filter((s) => crew.some((m) => (m.stats[s] ?? 0) > 0)) })).filter((g) => g.stats.length > 0);
  const ship = SHIP_STATS.filter((s) => shipStats?.[s as ShipStatId] !== undefined);
  if (groups.length === 0 && ship.length === 0) return <p>{t(($) => $.postGame.noStats)}</p>;
  return (
    <div className="end-stats">
      {groups.length > 0 && (
        <section className="end-stats-section">
          <div className="end-stats-head">
            <h3 className="end-stats-heading">{t(($) => $.postGame.crewStats)}</h3>
            {mobile && seat && <SeatPicker crew={crew} seat={seat} onPick={setPicked} />}
          </div>
          <div className="end-stats-scroll">
            <table className="end-stats-table">
              <thead>
                <tr>
                  <th scope="col" className="end-stats-name">
                    {t(($) => $.postGame.statColumn)}
                  </th>
                  {shown.map((m) => (
                    <th key={m.id} scope="col" className={m.id === youId ? "end-stats-seat you" : "end-stats-seat"} data-alive={String(m.alive)}>
                      <img className="end-stats-bust" src={bustIcon(m.character)} alt="" />
                      <span className="end-stats-seat-name">{names.characterGiven(m.character)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g.id}>
                  <tr className="end-stats-group">
                    <th scope="colgroup" colSpan={shown.length + 1}>
                      {/* The cell spans the whole table, so its label (not the cell) sticks to the box's left edge. */}
                      <span className="end-stats-group-label">{t(($) => $.endStats.group[g.id])}</span>
                    </th>
                  </tr>
                  {g.stats.map((s) => (
                    <tr key={s}>
                      <th scope="row" className="end-stats-name sub">
                        {t(($) => $.endStats.name[s])}
                      </th>
                      {shown.map((m) => (
                        <td key={m.id} className={m.id === youId ? "you" : undefined}>
                          {fmt.format(m.stats[s] ?? 0)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        </section>
      )}
      {ship.length > 0 && (
        <section className="end-stats-section">
          <h3 className="end-stats-heading">{t(($) => $.postGame.shipStats)}</h3>
          <table className="end-stats-table end-stats-ship">
            <tbody>
              {ship.map((s) => (
                <tr key={s}>
                  <th scope="row" className="end-stats-name sub">
                    {t(($) => $.endStats.name[s])}
                  </th>
                  <td>{fmt.format(shipStats![s as ShipStatId]!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
});

/** The phone's seat picker: a button with the picked seat's bust, opening a list of every seat (bust and given name). */
function SeatPicker({ crew, seat, onPick }: { crew: readonly CrewReveal[]; seat: CrewReveal; onPick: (id: PlayerId) => void }) {
  const { t } = useTranslation();
  const names = useNames();
  const label = t(($) => $.postGame.seatPicker, { name: names.characterGiven(seat.character) });
  return (
    <Select.Root value={seat.id} onValueChange={(v) => v !== null && onPick(v)}>
      <Hint label={label}>
        <Select.Trigger className="icon-regular end-stats-picker" aria-label={label}>
          <img className="end-stats-picker-bust" src={bustIcon(seat.character)} alt="" />
        </Select.Trigger>
      </Hint>
      <Select.Portal>
        <Select.Positioner sideOffset={4} alignItemWithTrigger={false} className="feature-select-positioner">
          <Select.Popup className="feature-select-popup">
            <Select.List>
              {crew.map((m) => (
                <Select.Item key={m.id} value={m.id} className="feature-select-item watch-option">
                  <img className="watch-bust" src={bustIcon(m.character)} alt="" />
                  <Select.ItemText>{names.characterGiven(m.character)}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
