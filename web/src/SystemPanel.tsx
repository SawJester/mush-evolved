// A full-page state that isn't part of the game: connecting, a crash, or why a watched ship or a replay can't be shown.
// It takes the page's place and sits in the middle of the window, the same size unless its text needs more, in the original pop-up box's art (`.pop-box`, shared with PopPanel), so
// its text reads over the star field. Not a dialog: there is nothing behind it to go back to.

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** The page's `<main>`: the box, its content centred both ways: a line of text, and any buttons under it. */
export function SystemPanel({ children }: { children: ReactNode }) {
  return (
    <main className="pop-box system-panel">
      <div className="system-panel-body">{children}</div>
    </main>
  );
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
