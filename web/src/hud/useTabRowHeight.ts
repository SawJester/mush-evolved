// Shared by TerminalFrame and FramedDialog, whose title bars (terminal.css) both reach down behind their tabs.

import { type RefObject, useLayoutEffect, useRef } from "react";

/**
 * A tabbed terminal's or framed dialog's tab row height, as `--tab-row` on the card, for terminal.css's title bar colour
 * behind the tabs and the icon sitting on the tab line. The tabs grow with the UI scale and wrap on a narrow window, so
 * it is measured rather than fixed. Checked after every render, since a body can swap its tab list.
 */
export function useTabRowHeight(cardRef: RefObject<HTMLDivElement | null>) {
  const watched = useRef<{ list: Element; ro: ResizeObserver } | null>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    const list = card?.querySelector(":scope > .terminal-body > .settings-tabs > .settings-tab-list") ?? null;
    if (watched.current?.list === list) return;
    watched.current?.ro.disconnect();
    watched.current = null;
    if (!card || !list) return;
    // The border box from the entry, not getBoundingClientRect, which would be scaled while the dialog animates open.
    const ro = new ResizeObserver(([entry]) => {
      const height = entry?.borderBoxSize[0]?.blockSize;
      if (height) card.style.setProperty("--tab-row", `${height}px`);
    });
    ro.observe(list);
    watched.current = { list, ro };
  });
  useLayoutEffect(
    () => () => {
      watched.current?.ro.disconnect();
      watched.current = null;
    },
    [],
  );
}
