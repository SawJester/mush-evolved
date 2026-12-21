// The post-game page's Stats tab (#567, #764): the crew's stats as one table (a row per stat, grouped as `STAT_GROUPS`
// in statIds.ts; a column per seat, headed by the bust), then skill stats grouped by skill (`SKILL_STATS`, empty seats
// blank), then the ship's as a third (a row per stat). Only stats someone recorded are listed.
// The tables scroll inside .end-scroll when the seats don't fit; the column headers (busts and names) stay pinned to
// the top edge while scrolling down, and the stat names and group labels stay pinned to the left while scrolling sideways.
// Seats are headed by the character's given name. Phones show every seat too, scrolling sideways. Rows are striped.

import {
  PURE_SHIP_STAT_IDS,
  SKILL_STATS,
  STAT_GROUPS,
  type CrewReveal,
  type PlayerView,
  type StatGroupId,
  type StatId,
} from "@mush2/shared";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { bustIcon, ownSkillIcon } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";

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
  /** The viewer's seat, highlighted; absent where there is no viewer (the finished game page, #792). */
  youId?: string | undefined;
  fmt: Intl.NumberFormat;
}) {
  const { t, i18n } = useTranslation();
  const names = useNames();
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
          youId={youId}
          fmt={fmt}
        />
      )}
      {skillGroups.length > 0 && (
        <CrewStatTable
          heading={t(($) => $.postGame.skillStats)}
          groups={skillGroups}
          crew={crew}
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

/** One per-seat stats table (Crew or Skills), with sticky stat/group labels. */
function CrewStatTable({
  heading,
  groups,
  crew,
  youId,
  fmt,
  blankEmpty = false,
}: {
  heading: string;
  groups: readonly StatGroupRow[];
  crew: readonly CrewReveal[];
  youId: string | undefined;
  fmt: Intl.NumberFormat;
  blankEmpty?: boolean;
}) {
  const { t } = useTranslation();
  const names = useNames();
  return (
    <section className="end-stats-section">
      <h3 className="end-stats-heading">{heading}</h3>
      <table className="end-stats-table">
        <thead>
          <tr>
            <th scope="col" className="end-stats-name">
              {t(($) => $.postGame.statColumn)}
            </th>
            {crew.map((m) => (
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
              <th scope="colgroup" colSpan={crew.length + 1}>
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
                {crew.map((m) => {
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
