// The gold outline (edge, gold, edge, 1px each) of the iTrackie and the terminals as one SVG path: the card's sides and
// cut bottom corners, its top rim, and the selected tab rising out of the rim. In a terminal the rim is the tab line,
// under the title bar and login banner, which have no outline; a terminal without tabs gets a flat rim there. Drawing it as one shape is the point: separate elements round their
// 1px lines independently at a fractional zoom, so the tab's outline never met the card's rim flush. Purely decorative;
// it measures the DOM it sits in (the Tabs.Root) and redraws when anything there moves or resizes. It writes the path
// straight into the SVG from the ResizeObserver callback (after layout, before paint) rather than through React state,
// which would paint a frame after the card, so the outline trailed the card while the iTrackie was dragged wider (#710).

import { useLayoutEffect, useRef } from "react";
import { useDevicePixelRatio } from "../iso/useDevicePixelRatio.ts";
import { useUiScale } from "../uiScale.ts";

/** The selected tab's top corner radius (itrackie.css's .itrackie-tab border-radius). */
const TAB_RADIUS = 8;
/** The terminals' tabs' cut top corners (settings.css's .settings-tab, from kit.css's .kit-tab). */
const TAB_CUT = 13;

/** The selected tab's top corners: the iTrackie's are rounded, the terminals' (kit big tabs) cut at 45°. */
export type TabShape = "round" | "cut";

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The outline's centreline, clockwise from the card's top-left corner. `cut` is the card's bottom corner cut and `radius`
 * its top-right corner radius (cut-card.css); `tab` is the selected tab, whose bottom overlaps the card's top.
 * `unit` scales the 3px band (1px edge, 1px gold, 1px edge) with the UI scale, snapped to device pixels.
 */
export function outlinePath(card: Box, tab: Box | null, cut: number, radius: number, shape: TabShape = "round", unit = 1): string {
  const { left: l, top: t, right: r, bottom: b } = card;
  const d = 1.5 * unit;
  const diag = d * Math.SQRT2 - d;
  const f = (n: number) => +n.toFixed(2);
  const p: string[] = [`M${f(l + d)} ${f(t + d)}`];
  if (tab && shape === "cut") {
    const c = TAB_CUT + diag;
    p.push(
      `L${f(tab.left + d)} ${f(t + d)}`,
      `L${f(tab.left + d)} ${f(tab.top + c)}`,
      `L${f(tab.left + c)} ${f(tab.top + d)}`,
      `L${f(tab.right - c)} ${f(tab.top + d)}`,
      `L${f(tab.right - d)} ${f(tab.top + c)}`,
      `L${f(tab.right - d)} ${f(t + d)}`,
    );
  } else if (tab) {
    const tr = Math.max(TAB_RADIUS - d, 0);
    p.push(
      `L${f(tab.left + d)} ${f(t + d)}`,
      `L${f(tab.left + d)} ${f(tab.top + TAB_RADIUS)}`,
      `A${tr} ${tr} 0 0 1 ${f(tab.left + TAB_RADIUS)} ${f(tab.top + d)}`,
      `L${f(tab.right - TAB_RADIUS)} ${f(tab.top + d)}`,
      `A${tr} ${tr} 0 0 1 ${f(tab.right - d)} ${f(tab.top + TAB_RADIUS)}`,
      `L${f(tab.right - d)} ${f(t + d)}`,
    );
  }
  const cr = Math.max(radius - d, 0);
  p.push(
    `L${f(r - Math.max(radius, d))} ${f(t + d)}`,
    cr > 0 ? `A${cr} ${cr} 0 0 1 ${f(r - d)} ${f(t + radius)}` : `L${f(r - d)} ${f(t + d)}`,
    ...(cut > 0
      ? [
          `L${f(r - d)} ${f(b - cut + d - d * Math.SQRT2)}`,
          `L${f(r - cut - diag)} ${f(b - d)}`,
          `L${f(l + cut + diag)} ${f(b - d)}`,
          `L${f(l + d)} ${f(b - cut + d - d * Math.SQRT2)}`,
        ]
      : [`L${f(r - d)} ${f(b - d)}`, `L${f(l + d)} ${f(b - d)}`]),
    "Z",
  );
  return p.join("");
}

/**
 * A clip-path that hides the outline behind `badge`, a rounded pill, and shows it everywhere else. A terminal's card is
 * its own stacking context under the outline, so a badge on the selected tab can't be raised over the line instead.
 */
export function badgeGap(badge: Box): string {
  const r = (badge.bottom - badge.top) / 2;
  const f = (n: number) => +n.toFixed(2);
  const all = "M-9999 -9999H9999V9999H-9999Z";
  const arc = `A${f(r)} ${f(r)} 0 0 1`;
  const top = `M${f(badge.left + r)} ${f(badge.top)}H${f(badge.right - r)}`;
  const right = `${arc} ${f(badge.right - r)} ${f(badge.bottom)}`;
  const bottom = `H${f(badge.left + r)}`;
  const left = `${arc} ${f(badge.left + r)} ${f(badge.top)}Z`;
  return `path(evenodd, "${all}${top}${right}${bottom}${left}")`;
}

interface Props {
  shape?: TabShape;
  /**
   * The element the rim runs along the top of, when that isn't the card's top (a terminal's body, under its title bar).
   * A tab list at the top of it moves the rim down to the tabs' bottom, less the 3px the selected tab overlaps it by.
   */
  line?: string;
}

/** Put it after the card, in the element holding the card and its tabs (the iTrackie's Tabs.Root, a terminal's popup). */
export function TabOutline({ shape = "round", line }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const dpr = useDevicePixelRatio();
  const uiScale = useUiScale();
  // biome-ignore lint/correctness/useExhaustiveDependencies: dpr and uiScale are triggers to re-measure --ui-art-1 when scaling changes.
  useLayoutEffect(() => {
    const svg = ref.current;
    const root = svg?.parentElement;
    const card = root?.querySelector<HTMLElement>(".cut-card");
    if (!svg || !root || !card) return;
    const [edge, gold] = svg.querySelectorAll("path");
    const measure = () => {
      const o = root.getBoundingClientRect();
      if (o.width === 0) return; // hidden (another phone panel is showing)
      const rawUnit = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-art-1"));
      const unit = Number.isFinite(rawUnit) && rawUnit > 0 ? rawUnit : 1;
      const rel = (e: Element): Box => {
        const b = e.getBoundingClientRect();
        return { left: b.left - o.left, top: b.top - o.top, right: b.right - o.left, bottom: b.bottom - o.top };
      };
      const selected = root.querySelector('[role="tab"][aria-selected="true"]');
      // Tabs are as wide as their labels, a fraction of a pixel; snap their sides to device pixels so those lines stay crisp.
      const px = window.devicePixelRatio || 1;
      const snap = (x: number, origin: number) => Math.round(x * px) / px - origin;
      // A tab row that scrolls sideways (settings.css, the notes) can hide part of the selected tab: outline only what shows.
      const clip = selected?.closest('[role="tablist"]');
      const strip = clip && clip.scrollWidth <= clip.clientWidth ? clip.parentElement : clip;
      const tab = selected && (() => {
        const b = selected.getBoundingClientRect();
        let left = b.left;
        let right = b.right;
        if (strip && strip.scrollWidth > strip.clientWidth) {
          const s = strip.getBoundingClientRect();
          left = Math.max(left, s.left + strip.clientLeft);
          right = Math.min(right, s.left + strip.clientLeft + strip.clientWidth);
        }
        if (right - left < 2 * TAB_CUT) return null;
        return { left: snap(left, o.left), top: b.top - o.top, right: snap(right, o.left), bottom: b.bottom - o.top };
      })();
      const box = rel(card);
      const top = line ? root.querySelector(line) : null;
      if (top) {
        const list = top.querySelector<HTMLElement>('[role="tablist"]');
        // The tabs' bottom, not the list's: a desktop scrollbar under a scrolling row isn't part of the tab line.
        box.top = list ? rel(list).top + list.clientTop + list.clientHeight - 3 : rel(top).top;
      }
      const panel = getComputedStyle(root.closest(".kit-panel") ?? root);
      // cut-card.css's --c: the panel's cut less the padding's share of it, to a whole pixel; none when the panel is square (phones).
      const cut = Math.max(0, Math.round(parseFloat(panel.getPropertyValue("--cut")) - parseFloat(panel.getPropertyValue("--pad")) * 0.5858));
      const radius = parseFloat(getComputedStyle(card).borderTopRightRadius) || 0;
      const badge = shape === "cut" && tab ? selected?.querySelector(".tab-badge") : null;
      svg.style.clipPath = badge ? badgeGap(rel(badge)) : "";
      const d = outlinePath(box, tab, cut, radius, shape, unit);
      edge?.setAttribute("d", d);
      edge?.setAttribute("stroke-width", String(3 * unit));
      gold?.setAttribute("d", d);
      gold?.setAttribute("stroke-width", String(unit));
    };
    const resized = new ResizeObserver(measure);
    // Tabs come and go (Mush, graveyard) and change width (unread badges), so watch each one, and re-watch when the list changes.
    const watch = () => {
      resized.disconnect();
      resized.observe(root);
      resized.observe(card);
      for (const tab of root.querySelectorAll('[role="tab"], [role="tab"] > .tab-badge')) resized.observe(tab);
      const top = line ? root.querySelector(line) : null;
      if (top) resized.observe(top);
      measure();
    };
    const changed = new MutationObserver(watch);
    // A terminal's tabs can arrive after it opens (the Com center waits for its screen), so watch its whole body.
    const list = line ? root.querySelector(line) : root.querySelector('[role="tablist"]');
    if (list) changed.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
    watch();
    // A tab row that scrolls sideways (the notes' wrapper, or the tab list itself) moves the selected tab without
    // resizing anything. Scroll doesn't bubble, so listen in the capture phase on the root for either.
    // Panels scroll too, so only a row holding the tabs triggers it.
    const scrolled = (e: Event) => {
      const t = e.target;
      if (t instanceof Element && (t.matches('[role="tablist"]') || t.querySelector(':scope > [role="tablist"]'))) measure();
    };
    root.addEventListener("scroll", scrolled, { capture: true, passive: true });
    return () => {
      resized.disconnect();
      changed.disconnect();
      root.removeEventListener("scroll", scrolled, { capture: true });
    };
  }, [shape, line, dpr, uiScale]);
  return (
    <svg ref={ref} className="tab-outline" aria-hidden="true">
      {/* d and stroke-width are set by measure, not React. */}
      <path fill="none" stroke="var(--gold-edge)" />
      <path fill="none" stroke="var(--gold-mid)" />
    </svg>
  );
}
