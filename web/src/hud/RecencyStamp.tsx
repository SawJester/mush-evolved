// The small "47m" caption on iTrackie log lines and chat messages.
// Hovering, focusing or tapping it shows the exact time in the player's own
// time zone (a popover rather than a tooltip, so touch can open it too).
// Hundreds of these are mounted at once, so they read one shared clock and
// only re-render when their text changes (sharedClock.ts), and the popover is
// mounted on first use (lazyPopup.ts).

import { Popover } from "@base-ui/react/popover";
import { useTranslation } from "react-i18next";
import { useLazyPopup } from "./lazyPopup.ts";
import { recency } from "./recency.ts";
import { useClock } from "./sharedClock.ts";

/** Renders nothing for an entry without a time (a game from before timestamps). */
export function RecencyStamp({ at }: { at: number | undefined }) {
  const { t, i18n } = useTranslation();
  const label = useClock((now) => {
    if (at === undefined) return null;
    const { key, ...params } = recency(at, now);
    return t(($) => $.itrackie.ago[key], params);
  });
  const lazy = useLazyPopup();
  if (at === undefined) return null;
  if (!lazy.armed)
    return (
      <button type="button" className="recency" {...lazy.standIn}>
        {label}
      </button>
    );
  const exact = new Date(at).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "medium" });
  return (
    <Popover.Root>
      <Popover.Trigger ref={lazy.triggerRef} openOnHover delay={200} className="recency">
        {label}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip">{exact}</Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
