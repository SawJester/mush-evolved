// Sharing with the crew: the one button every terminal posts a report with, and the message icon that marks both the
// button and what it shared (a share's title in chat, a shared planet's card), so players link the two.

import { Popover } from "@base-ui/react/popover";
import type { RefObject } from "react";
import { SHARE_ICON } from "../art/assets.ts";
import { ActionLabel } from "./ActionLabel.tsx";
import { DoublePressButton } from "./DoublePress.tsx";

/** The message icon, at the left of a shared report's title. */
export function ShareIcon() {
  return <img className="share-icon" src={SHARE_ICON} alt="" />;
}

/**
 * A terminal's share button: big, centred, last on its screen. Shares that post straight away (no form) set
 * `postsAtOnce`, which takes a double press. `forbidden` is why you can't share now: the button shows disabled with it.
 */
export function ShareButton({
  label,
  onShare,
  postsAtOnce = false,
  forbidden,
  refocus,
}: {
  label: string;
  onShare: () => void;
  postsAtOnce?: boolean;
  forbidden?: string | undefined;
  /** Set when Back leaves the share form: the button takes focus as it reappears, and clears it. */
  refocus?: RefObject<boolean>;
}) {
  const content = <ActionLabel icon={SHARE_ICON} text={label} cost={{ ap: 0, mp: 0 }} />;

  function takeFocus(button: HTMLButtonElement | null) {
    if (!button || !refocus?.current) return;
    refocus.current = false;
    button.focus();
  }

  function button() {
    if (forbidden !== undefined) {
      return (
        <Popover.Root>
          <Popover.Trigger openOnHover delay={200} className="action-disabled big" aria-disabled="true" render={<button type="button" />}>
            {content}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner sideOffset={6}>
              <Popover.Popup className="tooltip">{forbidden}</Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      );
    }
    if (postsAtOnce) {
      return (
        <DoublePressButton className="big" onPress={onShare}>
          {content}
        </DoublePressButton>
      );
    }
    return (
      <button type="button" className="big" ref={takeFocus} onClick={onShare}>
        {content}
      </button>
    );
  }

  return <div className="share-action">{button()}</div>;
}
