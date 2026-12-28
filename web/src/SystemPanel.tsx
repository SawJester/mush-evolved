// A full-page state that isn't part of the game: connecting, or a crash. It takes the page's place and sits in the
// middle of the window, always the same size, in the original pop-up box's art (`.pop-box`, shared with PopPanel), so
// its text reads over the star field. Not a dialog: there is nothing behind it to go back to.

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** The box, its content centred both ways: a line of text, and any buttons under it. */
export function SystemPanel({ children }: { children: ReactNode }) {
  return <main className="pop-box system-panel">{children}</main>;
}

/** The loading spinner over "Connecting…", while the game or a watched ship has nothing to show yet. */
export function ConnectingPanel() {
  const { t } = useTranslation();
  return (
    <SystemPanel>
      <p className="loading" role="status">
        {t(($) => $.common.connecting)}
      </p>
    </SystemPanel>
  );
}
