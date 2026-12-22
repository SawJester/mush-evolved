// Phones only: a button in the room view's lower-right corner, beside the sack, that opens the ship card (resources,
// titles, then the alerts: hunters, fires, breakdowns, broken doors, gravity and the Sol link, each with its own popover
// as on desktop), which sits in the top bar on desktop. One of the room view's overlays (RoomOverlay), so opening it
// closes the others. The button glows red while the desktop alert bar would flash, and its badge counts the alerts (red
// then, blue otherwise).

import { memo } from "react";
import { useTranslation } from "react-i18next";
import type { PlayerView } from "@mush2/shared";
import { SHIP_RESOURCE_ICONS } from "../art/assets.ts";
import { Hint } from "./IconButton.tsx";
import { RoomOverlay } from "./RoomOverlay.tsx";
import { AlertRow, alarmOn, alertTotal, ShipResources } from "./ShipResources.tsx";
import { deadCharacters } from "./TitleChip.tsx";
import { sameCrewState } from "./viewCompare.ts";

export const ShipOverlay = memo(function ShipOverlay({
  view,
  open,
  onOpenChange,
  observer = false,
}: {
  view: PlayerView;
  /** Controlled by the room view's focus (useRoomFocus): at most one overlay is open. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The view has no self (a replay's room camera, #652). */
  observer?: boolean | undefined;
}) {
  const { t } = useTranslation();
  const label = t(($) => $.shipResources.button);
  const ship = view.ship;
  if (!ship) return null;
  // In a coma the top bar hid the alerts; the card keeps that.
  const comatose = !observer && view.you.alive && view.statuses.includes("coma") && view.phase !== "ended";
  const alarm = !comatose && alarmOn(view.hunters, view.alerts, view.comms.linked);
  const total = comatose ? 0 : alertTotal(view.hunters, view.alerts, view.comms.linked, view.lost);
  const buttonLabel = total > 0 ? `${label}, ${t(($) => $.shipResources.alertBar)}: ${total}` : label;
  return (
    <RoomOverlay
      name="ship"
      label={label}
      open={open}
      onOpenChange={onOpenChange}
      panel={() => (
        <>
          <ShipResources ship={ship} hunters={view.hunters} titles={view.titles} dead={deadCharacters(view, observer)} preselection={view.preselection} alertsApart alerts={view.alerts} />
          {!comatose && <AlertRow ship={ship} hunters={view.hunters} alerts={view.alerts} solLinked={view.comms.linked} lost={view.lost} />}
        </>
      )}
      controls={(panelId) => (
        <Hint label={label}>
          <button
            type="button"
            className="inventory-toggle icon-regular"
            aria-label={buttonLabel}
            aria-expanded={open}
            aria-controls={panelId}
            data-alarm={alarm || undefined}
            onClick={() => onOpenChange(!open)}
          >
            <img src={SHIP_RESOURCE_ICONS.hull} alt="" />
            {/* The alerts in the card: red while the alarm is on, informational blue otherwise (the tab badges' style). */}
            {total > 0 && (
              <span className={alarm ? "tab-badge alert" : "tab-badge"} aria-hidden="true">
                {total > 99 ? "99+" : total}
              </span>
            )}
          </button>
        </Hint>
      )}
    />
  );
}, (a, b) => {
  const [v, w] = [a.view, b.view];
  return (
    a.open === b.open &&
    a.onOpenChange === b.onOpenChange &&
    a.observer === b.observer &&
    v.ship === w.ship &&
    v.hunters === w.hunters &&
    v.alerts === w.alerts &&
    v.comms.linked === w.comms.linked &&
    v.lost === w.lost &&
    v.titles === w.titles &&
    v.preselection === w.preselection &&
    v.you.alive === w.you.alive &&
    v.statuses === w.statuses &&
    v.phase === w.phase &&
    sameCrewState(v.players, w.players)
  );
});
