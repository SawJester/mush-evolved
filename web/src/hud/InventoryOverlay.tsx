// A sack button in the room view's lower-right corner that opens your inventory and the room's items
// over the isometric scene (the same InventoryPanel the old self panel used to hold). It stays open while you
// take and drop (from the panel or the peek bar), and closes on the button, Escape, or a press elsewhere in the room
// view. GameView owns whether it is open (useRoomFocus).
// Open, the panel spans the room view's width in the band between your ID card and the bottom row of buttons, over the
// minimap's card and the zoom buttons (owner, 2026-11-27), on both layouts; RoomOverlay (useBand) measures that band.

import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import type { Action, PlayerView, Target } from "@mush2/shared";
import { TAB_ICONS } from "../art/assets.ts";
import { Hint, StrokeIcon } from "./IconButton.tsx";
import { InventoryPanel } from "./InventoryPanel.tsx";
import { RoomOverlay } from "./RoomOverlay.tsx";

/** The magnifications the room view steps through. */
export const ZOOM_STEPS = [1 / 2, 1, 2];

/** The magnification one step in (1) or out (-1) from `zoom`, or undefined at the end. */
export const stepZoom = (zoom: number, dir: 1 | -1): number | undefined => ZOOM_STEPS[ZOOM_STEPS.indexOf(zoom) + dir];

/** Wide desktop monitors (e.g. 2K/4K), where 1x art is small. */
export const WIDE_ROOM_QUERY = "(min-width: 2000px) and (min-height: 900px)";

/** Starts the room at 2x on wide desktop monitors, 1x elsewhere (including mobile). */
export const defaultRoomZoom = (): number =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(WIDE_ROOM_QUERY).matches ? 2 : 1;

/** The zoom buttons' plus and minus (StrokeIcon). */
const ZOOM_IN_PATH = "M2 8h12M8 2v12";
const ZOOM_OUT_PATH = "M2 8h12";

/** The peek bar's Take and Drop (ActionButton tags each button with its action): the panel stays open for them, so you can
 * keep moving items. */
const KEEP_OPEN = '.peek-bar [data-action="take"], .peek-bar [data-action="drop"]';

export function InventoryOverlay({
  view,
  selected,
  onAction,
  onSelect,
  zoom,
  onZoom,
  onRecenter,
  open,
  onOpenChange,
}: {
  view: PlayerView;
  selected: Target;
  onAction: (action: Action) => void;
  onSelect: (target: Target | null) => void;
  zoom: number;
  onZoom: (zoom: number) => void;
  /** Lets the camera follow you again; set only while a middle-button drag has it pinned, so the button shows only then. */
  onRecenter?: (() => void) | undefined;
  /** Controlled by the room view's focus (useRoomFocus): at most one overlay is open. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <RoomOverlay
      name="inventory"
      label={t("inventory.button")}
      open={open}
      onOpenChange={onOpenChange}
      keepOpen={KEEP_OPEN}
      panel={() => <InventoryPanel view={view} selected={selected} onAction={onAction} onSelect={onSelect} />}
      controls={(panelId) => (
        <>
          <div className="zoom-controls icon-strip-vertical">
            {(["in", "out"] as const).map((way) => {
              const next = stepZoom(zoom, way === "in" ? 1 : -1);
              return (
                <Hint key={way} label={`${t(`zoom.${way}`)} (${way === "in" ? "+" : "−"})`}>
                  {/* Hidden from screen readers and out of the Tab order: the + and - keys on the room view do the same. */}
                  <button type="button" className="icon-regular" aria-hidden="true" tabIndex={-1} aria-label={t(`zoom.${way}`)} disabled={next === undefined} onClick={() => next && onZoom(next)}>
                    <StrokeIcon d={way === "in" ? ZOOM_IN_PATH : ZOOM_OUT_PATH} />
                  </button>
                </Hint>
              );
            })}
            {onRecenter && (
              <Hint label={t("zoom.recenter")}>
                {/* Free and undone by panning again, so one press, like the zoom buttons. */}
                <button type="button" className="icon-regular" aria-label={t("zoom.recenter")} onClick={onRecenter}>
                  ⌖
                </button>
              </Hint>
            )}
          </div>
          <InventoryToggle view={view} open={open} glow={!open && selected.kind === "item"} controls={panelId} onClick={() => onOpenChange(!open)} />
        </>
      )}
    />
  );
}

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
  const label = roomCount > 0 ? t("inventory.buttonCount", { count: roomCount }) : t("inventory.button");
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
