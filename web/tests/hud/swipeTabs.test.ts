// @vitest-environment jsdom
//
// Pure decision logic for touch-swiping between iTrackie tabs (#715).

import { describe, expect, it } from "vitest";
import {
  adjacentTab,
  decideLock,
  decideSwipe,
  dragOffset,
  EDGE_DAMPING,
  EDGE_MARGIN_PX,
  isIgnoredTarget,
  isNearEdge,
} from "../../src/hud/useSwipeTabs.ts";

describe("useSwipeTabs pure helpers (#715)", () => {
  it("excludes touches within EDGE_MARGIN_PX of either viewport edge", () => {
    expect(isNearEdge(0, 360)).toBe(true);
    expect(isNearEdge(EDGE_MARGIN_PX - 1, 360)).toBe(true);
    expect(isNearEdge(EDGE_MARGIN_PX, 360)).toBe(false);
    expect(isNearEdge(180, 360)).toBe(false);
    expect(isNearEdge(360 - EDGE_MARGIN_PX, 360)).toBe(false);
    expect(isNearEdge(360 - EDGE_MARGIN_PX + 1, 360)).toBe(true);
    expect(isNearEdge(360, 360)).toBe(true);
  });

  it("locks direction only past threshold and distinguishes horizontal from vertical", () => {
    expect(decideLock(4, 3)).toBeNull();
    expect(decideLock(-12, 3)).toBe("horizontal");
    expect(decideLock(12, -5)).toBe("horizontal");
    expect(decideLock(4, 12)).toBe("vertical");
    expect(decideLock(10, 10)).toBe("vertical"); // diagonal prefers vertical scroll
  });

  it("moves to adjacent tabs without wrapping around", () => {
    const tabs = ["room", "announcements", "global", "threads"] as const;
    expect(adjacentTab(tabs, "room", -1)).toBeNull();
    expect(adjacentTab(tabs, "room", 1)).toBe("announcements");
    expect(adjacentTab(tabs, "threads", -1)).toBe("global");
    expect(adjacentTab(tabs, "threads", 1)).toBeNull();
  });

  it("damps drag offset past the first or last tab", () => {
    expect(dragOffset(-60, true, true)).toBe(-60);
    expect(dragOffset(60, true, true)).toBe(60);
    expect(dragOffset(60, false, true)).toBe(60 * EDGE_DAMPING);
    expect(dragOffset(-60, true, false)).toBe(-60 * EDGE_DAMPING);
  });

  it("commits on >= 25% width or fast flick, snaps back on short slow drag, and respects ends", () => {
    // 25% of 360 = 90px
    expect(decideSwipe({ dx: -90, elapsedMs: 500, cardWidth: 360, hasPrev: true, hasNext: true })).toBe(1);
    expect(decideSwipe({ dx: 90, elapsedMs: 500, cardWidth: 360, hasPrev: true, hasNext: true })).toBe(-1);
    // Short slow drag snaps back
    expect(decideSwipe({ dx: -60, elapsedMs: 400, cardWidth: 360, hasPrev: true, hasNext: true })).toBe(0);
    expect(decideSwipe({ dx: 60, elapsedMs: 400, cardWidth: 360, hasPrev: true, hasNext: true })).toBe(0);
    // Fast flick commits even below 25% width
    expect(decideSwipe({ dx: -40, elapsedMs: 50, cardWidth: 360, hasPrev: true, hasNext: true })).toBe(1);
    expect(decideSwipe({ dx: 40, elapsedMs: 50, cardWidth: 360, hasPrev: true, hasNext: true })).toBe(-1);
    // Tiny jittery tap never counts as a flick
    expect(decideSwipe({ dx: -10, elapsedMs: 5, cardWidth: 360, hasPrev: true, hasNext: true })).toBe(0);
    // Stops at first and last tab
    expect(decideSwipe({ dx: 150, elapsedMs: 100, cardWidth: 360, hasPrev: false, hasNext: true })).toBe(0);
    expect(decideSwipe({ dx: -150, elapsedMs: 100, cardWidth: 360, hasPrev: true, hasNext: false })).toBe(0);
  });

  it("ignores text fields, open popups/menus, and horizontal scrollers", () => {
    const card = document.createElement("div");
    const plain = document.createElement("div");
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    const scroller = document.createElement("pre");
    scroller.style.overflowX = "auto";
    Object.defineProperty(scroller, "scrollWidth", { value: 500 });
    Object.defineProperty(scroller, "clientWidth", { value: 200 });
    const code = document.createElement("code");
    scroller.appendChild(code);

    card.append(plain, input, textarea, checkbox, scroller);
    document.body.appendChild(card);

    try {
      expect(isIgnoredTarget(plain, card)).toBe(false);
      expect(isIgnoredTarget(checkbox, card)).toBe(false);
      expect(isIgnoredTarget(input, card)).toBe(true);
      expect(isIgnoredTarget(textarea, card)).toBe(true);
      expect(isIgnoredTarget(code, card)).toBe(true);

      // An open menu anywhere in the document blocks starting a swipe.
      const menu = document.createElement("div");
      menu.setAttribute("role", "menu");
      document.body.appendChild(menu);
      try {
        expect(isIgnoredTarget(plain, card)).toBe(true);
      } finally {
        menu.remove();
      }

      // A dialog holding the card (the tracker panel) doesn't block it.
      const dialog = document.createElement("section");
      dialog.setAttribute("role", "dialog");
      document.body.appendChild(dialog);
      dialog.appendChild(card);
      try {
        expect(isIgnoredTarget(plain, card)).toBe(false);
      } finally {
        document.body.appendChild(card);
        dialog.remove();
      }
    } finally {
      card.remove();
    }
  });
});
