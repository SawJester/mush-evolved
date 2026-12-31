// Left panel for a replay's room camera when nothing is selected (#652): lists the living characters in the shown room,
// stacked vertically. Clicking a row selects that character (switching the left panel to InspectPanel), as clicking
// their sprite does.

import type { PlayerView, Target } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { bustIcon } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { knownName } from "../i18n/playerName.ts";
import { roleKey, useReplayHud } from "./replayHud.tsx";

export function RoomOccupants({
  view,
  onSelect,
}: {
  view: PlayerView;
  onSelect: (target: Target) => void;
}) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const hud = useReplayHud();
  const reveal = hud?.reveal ?? null;
  const here = view.you.room;
  const occupants = view.players
    .filter((p) => p.alive && p.room === here)
    .sort((a, b) => names.character(a.character).localeCompare(names.character(b.character), i18n.language));

  return (
    <aside className="panel inspect room-occupants" aria-label={t(($) => $.replay.occupants.heading)}>
      <div className="panel-head">
        <h2>{t(($) => $.replay.occupants.heading)}</h2>
      </div>
      {occupants.length === 0 ? (
        <p className="sub room-occupants-empty">{t(($) => $.replay.occupants.empty)}</p>
      ) : (
        <ul className="room-occupants-list">
          {occupants.map((p) => {
            const charName = names.character(p.character);
            const seat = reveal?.seats[p.id];
            if (reveal && seat) {
              const role = roleKey(seat);
              const roleLabel = t(($) => $.replay.role[role]);
              const { name = null, deleted } = seat;
              const playerName = p.isBot ? null : knownName(t, { name, ...(deleted && { deleted }) });
              const top = playerName ?? charName;
              const label =
                playerName !== null && playerName !== charName
                  ? t(($) => $.replay.occupants.rowAllSeeing, { name: playerName, character: charName, role: roleLabel })
                  : t(($) => $.replay.withRole, { name: charName, role: roleLabel });
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className="room-occupant-row"
                    aria-label={label}
                    onClick={() => onSelect({ kind: "player", id: p.id })}
                  >
                    <img className="room-occupant-bust" src={bustIcon(p.character)} alt="" />
                    <span className="room-occupant-text">
                      <span className="room-occupant-name">{top}</span>
                      <span className={`room-occupant-role ${role === "human" ? "human" : "mush"}`}>{roleLabel}</span>
                    </span>
                  </button>
                </li>
              );
            }
            const shownName = hud?.playerNames?.[p.id];
            const playerName = p.isBot || !shownName ? null : knownName(t, shownName);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className="room-occupant-row"
                  onClick={() => onSelect({ kind: "player", id: p.id })}
                >
                  <img className="room-occupant-bust" src={bustIcon(p.character)} alt="" />
                  <span className="room-occupant-text">
                    <span className="room-occupant-name">{charName}</span>
                    {playerName !== null && <span className="sub room-occupant-sub">{playerName}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
