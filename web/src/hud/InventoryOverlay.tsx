// A sack button in the room view's lower-right corner that opens your inventory and the room's items
// over the isometric scene (the same InventoryPanel the old self panel used to hold). It stays open while you
// take and drop (from the panel or the peek bar), and closes on the button, the panel's ×, Escape, or a press
// elsewhere in the room view. GameView owns whether it is open (useRoomFocus).
// Open, the panel spans the room view's width in the band between your ID card and the bottom row of buttons, over the
// minimap's card and the zoom buttons (owner, 2026-11-27), on both layouts; RoomOverlay (useBand) measures that band.
// The zoom buttons above the sack are their own component (ZoomControls, #727).

import { memo, type Ref } from "react";
import { useTranslation } from "react-i18next";
import type { Action, PlayerView, Target } from "@mush2/shared";
import { TAB_ICONS } from "../art/assets.ts";
import { Hint } from "./IconButton.tsx";
import { InventoryPanel } from "./InventoryPanel.tsx";
import { RoomOverlay } from "./RoomOverlay.tsx";
import { sameTarget } from "./targets.ts";
import { sameViewExceptSpots } from "./viewCompare.ts";

/** The peek bar's Take and Drop (ActionButton tags each button with its action): the panel stays open for them, so you can
 * keep moving items. */
const KEEP_OPEN = '.peek-bar [data-action="take"], .peek-bar [data-action="drop"]';

export const InventoryOverlay = memo(function InventoryOverlay({
  view,
  selected,
  onAction,
  onSelect,
  open,
  onOpenChange,
  observer = false,
}: {
  view: PlayerView;
  selected: Target | null;
  onAction: (action: Action) => void;
  onSelect: (target: Target | null) => void;
  /** Controlled by the room view's focus (useRoomFocus): at most one overlay is open. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Watching a room, not a seat (#652): hides personal carried inventory and shows room items only. */
  observer?: boolean | undefined;
}) {
  const { t } = useTranslation();
  return (
    <RoomOverlay
      name="inventory"
      label={t(($) => $.inventory.button)}
      open={open}
      onOpenChange={onOpenChange}
      keepOpen={KEEP_OPEN}
      panel={(closePanel) => (
        <InventoryPanel view={view} selected={selected} onAction={onAction} onSelect={onSelect} onClose={closePanel} observer={observer} />
      )}
      controls={(panelId) => <InventoryToggle view={view} open={open} glow={!open && selected?.kind === "item"} controls={panelId} onClick={() => onOpenChange(!open)} />}
    />
  );
}, (a, b) => {
  if (a.open !== b.open || a.onOpenChange !== b.onOpenChange) return false;
  if (!a.open) {
    return a.view.roomItems.length === b.view.roomItems.length && (a.selected?.kind === "item") === (b.selected?.kind === "item");
  }
  return (
    a.observer === b.observer &&
    a.onAction === b.onAction &&
    a.onSelect === b.onSelect &&
    (a.selected === b.selected || (a.selected !== null && b.selected !== null && sameTarget(a.selected, b.selected))) &&
    sameViewExceptSpots(a.view, b.view)
  );
});

/**
 * The sack: opens your inventory and the room's items, with a badge counting the room's items. Shared by the room view's
 * corner and an open terminal (TerminalDialog), which keeps it usable over its backdrop.
 */
export function InventoryToggle({
  view,
  open,
  glow,
  controls,
  onClick,
  ref,
}: {
  view: Pick<PlayerView, "roomItems">;
  open: boolean;
  /** An item has no sprite in the room to glow, so while one is selected and the sack is shut, the sack glows. */
  glow: boolean;
  /** The open panel's id. */
  controls?: string;
  onClick: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const roomCount = view.roomItems.length;
  const label = roomCount > 0 ? t(($) => $.inventory.buttonCount, { count: roomCount }) : t(($) => $.inventory.button);
  return (
    <Hint label={label}>
      <button ref={ref} type="button" className="inventory-toggle icon-regular" data-selection={glow ? "" : undefined} aria-label={label} aria-expanded={open} aria-controls={controls} onClick={onClick}>
        <img src={TAB_ICONS.inventory} alt="" />
        {roomCount > 0 && (
          <span className="inventory-badge" aria-hidden="true">
            {roomCount}
          </span>
        )}
      </button>
    </Hint>
  );
}
