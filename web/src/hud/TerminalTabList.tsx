// The tab row of a terminal or framed modal (settings.css's .settings-tab-list). When the tabs don't fit, the row
// scrolls sideways (owner, 2026-12-17). This adds two things to Base UI's Tabs.List:
// - The selected tab is kept fully in view, clear of the edge fades: on opening (the Settings dialog can open on its
//   last tab), and whenever the selection changes, including by tapping a half-hidden tab.
// - `data-more-start` / `data-more-end` mark a side with tabs scrolled out of view; settings.css fades that edge.

import { Tabs } from "@base-ui/react/tabs";
import { type ReactNode, useLayoutEffect, useRef } from "react";

/** The edge fade's width (settings.css's --tab-fade), so a revealed tab stops clear of it. */
const FADE = 24;

interface Props {
  /** Extra classes beside settings-tab-list (progress-tab-list for tighter tabs). */
  className?: string;
  "aria-label"?: string;
  children: ReactNode;
}

export function TerminalTabList({ className, children, ...rest }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const edges = () => {
      const max = list.scrollWidth - list.clientWidth;
      list.toggleAttribute("data-more-start", max > 0 && list.scrollLeft > 1);
      list.toggleAttribute("data-more-end", max > 0 && list.scrollLeft < max - 1);
    };
    let first = true;
    const reveal = () => {
      const tab = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (tab && list.scrollWidth > list.clientWidth) {
        const lr = list.getBoundingClientRect();
        const tr = tab.getBoundingClientRect();
        const left = tr.left - lr.left - list.clientLeft + list.scrollLeft;
        const right = left + tr.width;
        const target =
          left < list.scrollLeft + FADE ? left - FADE
          : right > list.scrollLeft + list.clientWidth - FADE ? right - list.clientWidth + FADE
          : null;
        if (target !== null) {
          const still = first || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
          list.scrollTo({ left: target, behavior: still ? "instant" : "smooth" });
        }
      }
      first = false;
      edges();
    };
    // Tabs come and go (planets, cheats) and change selection, which moves or hides the selected one.
    const changed = new MutationObserver(reveal);
    changed.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reveal);
    resized?.observe(list);
    list.addEventListener("scroll", edges, { passive: true });
    reveal();
    return () => {
      changed.disconnect();
      resized?.disconnect();
      list.removeEventListener("scroll", edges);
    };
  }, []);
  return (
    <Tabs.List ref={ref} className={className ? `settings-tab-list ${className}` : "settings-tab-list"} {...rest}>
      {children}
    </Tabs.List>
  );
}
