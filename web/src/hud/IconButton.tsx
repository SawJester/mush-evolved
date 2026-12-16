// An emoji button (and tab) whose text label shows in a tooltip (hover or keyboard focus)
// and is the accessible name. Emoji are placeholders until there is icon art.
// Uses the global Mush `button` style; only layout is set here.

import { Tabs } from "@base-ui/react/tabs";
import { Tooltip } from "@base-ui/react/tooltip";
import { useState } from "react";
import { RichText } from "../emotes/Emote.tsx";
import { ArtImg } from "../art/ArtImg.tsx";

export function IconButton({
  icon,
  src,
  label,
  onClick,
  disabled,
  type = "button",
  className = "icon-button",
}: {
  /** An emoji or glyph, or an inline SVG (`ArrowIcon`). */
  icon?: React.ReactNode;
  src?: string;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  /** Defaults to the emoji button's layout; `icon-regular` or `icon-small` for the sized icon buttons (styles/buttons.css). */
  className?: string;
}) {
  return (
    <Tooltip.Provider delay={300}>
      <Tooltip.Root>
        <Tooltip.Trigger
          className={className}
          type={type}
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
          render={<button type={type} />}
        >
          {src ? <img className={className === "icon-button" ? "tab-icon" : undefined} src={src} alt="" /> : <span aria-hidden="true">{icon}</span>}
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Positioner sideOffset={6}>
            <Tooltip.Popup className="tooltip">{typeof label === "string" ? <RichText text={label} /> : label}</Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

/** A 16px icon drawn with thick strokes (`d` on a 16x16 grid), for the regular icon buttons (End cycle, Back, zoom): a text
    glyph's strokes are too thin at 32px. Scaled with the UI (`.stroke-icon` in styles/buttons.css). */
export function StrokeIcon({ d }: { d: string }) {
  return (
    <svg className="stroke-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" />
    </svg>
  );
}

/** A left or right arrow (StrokeIcon). */
export function ArrowIcon({ direction }: { direction: "left" | "right" }) {
  return <StrokeIcon d={direction === "right" ? "M1 8h13M9 3l5 5-5 5" : "M15 8H2M7 3 2 8l5 5"} />;
}

/** A tab for a Base UI `Tabs.List` with the same tooltip and accessible name: pixel-art `src`, or an emoji `icon` placeholder. `badge` is a count drawn on the tab (it is already in `label` for a screen reader); `badgeAlert` highlights it in red (e.g. an unread danger log line). `artFit` centers or trims art that doesn't fill its file (`ArtImg`). */
export function IconTab({ value, icon, src, label, className, badge, badgeAlert, artFit }: { value: string; icon?: string; src?: string; label: string; className?: string; badge?: number; badgeAlert?: boolean; artFit?: "center" | "trim" }) {
  return (
    <Tooltip.Provider delay={300}>
      <Tooltip.Root>
        <Tooltip.Trigger className={className ? `itrackie-tab kit-minitab ${className}` : "itrackie-tab kit-minitab"} aria-label={label} render={<Tabs.Tab value={value} />}>
          {src ? artFit ? <ArtImg className="tab-icon" src={src} fit={artFit} /> : <img className="tab-icon" src={src} alt="" /> : <span aria-hidden="true">{icon}</span>}
          {badge ? (
            <span className={badgeAlert ? "tab-badge alert" : "tab-badge"} aria-hidden="true">
              {badge > 99 ? "99+" : badge}
            </span>
          ) : null}
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Positioner sideOffset={6}>
            <Tooltip.Popup className="tooltip">{typeof label === "string" ? <RichText text={label} /> : label}</Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

/** Wraps one existing element (a button, a dialog trigger) in a tooltip. The element keeps its own accessible name. */
/** `open` forces the tooltip open (a selected item tile on touch, which has no hover); otherwise hover and focus open it. */
export function Hint({ label, children, open: forced = false }: { label: React.ReactNode; children: React.ReactElement; open?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip.Provider delay={300}>
      <Tooltip.Root open={forced || open} onOpenChange={setOpen}>
        <Tooltip.Trigger render={children} />
        <Tooltip.Portal>
          <Tooltip.Positioner sideOffset={6}>
            <Tooltip.Popup className="tooltip">{typeof label === "string" ? <RichText text={label} /> : label}</Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
