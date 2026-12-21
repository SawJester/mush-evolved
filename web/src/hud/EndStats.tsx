// The post-game page's Stats tab (#567, #764): the crew's stats as one table (a row per stat, grouped as `STAT_GROUPS`
// in statIds.ts; a column per seat, headed by the bust), then skill stats grouped by skill (`SKILL_STATS`, empty seats
// blank), then the ship's as a third (a row per stat). Only stats someone recorded are listed.
// The tables scroll inside .end-scroll when the seats don't fit; the column headers (busts and names) stay pinned to
// the top edge while scrolling down, and the stat names and group labels stay pinned to the left while scrolling sideways.
// Seats are headed by the character's given name. On a phone the per-seat tables show one seat at a time,
// picked from a portrait button's drop-down (as the dead Mush's watch button, WatchSelect), starting on your own seat.

import { Select } from "@base-ui/react/select";
import {
  PURE_SHIP_STAT_IDS,
  SKILL_STATS,
  STAT_GROUPS,
  type CrewReveal,
  type PlayerId,
  type PlayerView,
  type StatGroupId,
  type StatId,
} from "@mush2/shared";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { bustIcon, ownSkillIcon } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { useMobile } from "../useMobile.ts";
import { Hint } from "./IconButton.tsx";

const GROUP_IDS = Object.keys(STAT_GROUPS) as StatGroupId[];
type SkillWithStatsId = keyof typeof SKILL_STATS;
const SKILL_IDS = Object.keys(SKILL_STATS) as SkillWithStatsId[];

type StatGroupRow = {
  key: string;
  label: string;
  icon?: string | undefined;
  stats: readonly StatId[];
};

export const EndStats = memo(function EndStats({
  crew,
  shipStats,
  youId,
  fmt,
}: {
  crew: readonly CrewReveal[];
  shipStats: PlayerView["shipStats"];
  /** The viewer's seat, picked first; absent where there is no viewer (the finished game page, #792): the first seat. */
  youId?: string | undefined;
  fmt: Intl.NumberFormat;
}) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const mobile = useMobile();
  const [picked, setPicked] = useState<PlayerId | undefined>(() => (crew.some((m) => m.id === youId) ? youId : crew[0]?.id));
  const seat = crew.find((m) => m.id === picked) ?? crew[0];
  const shown = mobile && seat ? [seat] : crew;
  const groups: StatGroupRow[] = GROUP_IDS.map((g) => ({
    key: g,
    label: t(($) => $.endStats.group[g]),
    stats: STAT_GROUPS[g].filter((s) => crew.some((m) => (m.stats[s] ?? 0) > 0)),
  })).filter((g) => g.stats.length > 0);
  const skillGroups: StatGroupRow[] = SKILL_IDS.map((id) => ({
    key: id,
    label: names.skill(id),
    icon: ownSkillIcon(id),
    stats: SKILL_STATS[id].filter((s) => crew.some((m) => (m.stats[s] ?? 0) > 0)),
  }))
    .filter((g) => g.stats.length > 0)
    .sort((a, b) => a.label.localeCompare(b.label, i18n.language));
  const ship = PURE_SHIP_STAT_IDS.filter((s) => shipStats?.[s] !== undefined);
  if (groups.length === 0 && skillGroups.length === 0 && ship.length === 0) return <p>{t(($) => $.postGame.noStats)}</p>;
  return (
    <div className="end-stats">
      {groups.length > 0 && (
        <CrewStatTable
          heading={t(($) => $.postGame.crewStats)}
          groups={groups}
          crew={crew}
          shown={shown}
          seat={mobile ? seat : undefined}
          onPick={setPicked}
          youId={youId}
          fmt={fmt}
        />
      )}
      {skillGroups.length > 0 && (
        <CrewStatTable
          heading={t(($) => $.postGame.skillStats)}
          groups={skillGroups}
          crew={crew}
          shown={shown}
          seat={mobile ? seat : undefined}
          onPick={setPicked}
          youId={youId}
          fmt={fmt}
          blankEmpty
        />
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
                  <td>{fmt.format(shipStats![s]!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
});

/** One per-seat stats table (Crew or Skills), with sticky stat/group labels and the phone seat picker. */
function CrewStatTable({
  heading,
  groups,
  crew,
  shown,
  seat,
  onPick,
  youId,
  fmt,
  blankEmpty = false,
}: {
  heading: string;
  groups: readonly StatGroupRow[];
  crew: readonly CrewReveal[];
  shown: readonly CrewReveal[];
  seat: CrewReveal | undefined;
  onPick: (id: PlayerId) => void;
  youId: string | undefined;
  fmt: Intl.NumberFormat;
  blankEmpty?: boolean;
}) {
  const { t } = useTranslation();
  const names = useNames();
  return (
    <section className="end-stats-section">
      <div className="end-stats-head">
        <h3 className="end-stats-heading">{heading}</h3>
        {seat && <SeatPicker crew={crew} seat={seat} onPick={onPick} />}
      </div>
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
          <tbody key={g.key}>
            <tr className="end-stats-group">
              <th scope="colgroup" colSpan={shown.length + 1}>
                {/* The cell spans the whole table, so its label (not the cell) sticks to the box's left edge. */}
                <span className="end-stats-group-label">
                  {g.icon && <img className="end-stats-skill-icon" src={g.icon} alt="" />}
                  {g.label}
                </span>
              </th>
            </tr>
            {g.stats.map((s) => (
              <tr key={s}>
                <th scope="row" className="end-stats-name sub">
                  {t(($) => $.endStats.name[s])}
                </th>
                {shown.map((m) => {
                  const value = m.stats[s] ?? 0;
                  return (
                    <td key={m.id} className={m.id === youId ? "you" : undefined}>
                      {blankEmpty && value === 0 ? null : fmt.format(value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </section>
  );
}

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
