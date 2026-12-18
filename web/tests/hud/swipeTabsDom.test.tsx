// @vitest-environment jsdom
//
// Component tests for touch-swiping between iTrackie tabs, and the tracker panel's (#673), in the phone layout (#715).

import { act, cleanup, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mediaState = vi.hoisted(() => {
  const listeners = new Map<string, Set<() => void>>();
  const state = { mobile: true, reducedMotion: false };
  window.matchMedia = (query: string) => {
    const set = listeners.get(query) ?? new Set<() => void>();
    listeners.set(query, set);
    return {
      get matches() {
        if (query.includes("max-width")) return state.mobile;
        if (query.includes("prefers-reduced-motion")) return state.reducedMotion;
        return false;
      },
      media: query,
      onchange: null,
      addEventListener: (_: string, cb: () => void) => set.add(cb),
      removeEventListener: (_: string, cb: () => void) => set.delete(cb),
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    } as unknown as MediaQueryList;
  };
  const setMobile = (next: boolean) => {
    state.mobile = next;
    for (const [q, set] of listeners) {
      if (q.includes("max-width")) for (const cb of set) cb();
    }
  };
  return { state, setMobile };
});

vi.hoisted(() => {
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { TrackersOverlay } from "../../src/hud/TrackersOverlay.tsx";
import type { TrackedFeature } from "../../src/hud/trackers.ts";
import { kill, sampleState, sampleView } from "../../src/designKit/sampleView.ts";

function pointerEvent(type: string, opts: { clientX: number; clientY: number; pointerType?: string; pointerId?: number; timeStamp?: number }): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(ev, {
    clientX: { value: opts.clientX },
    clientY: { value: opts.clientY },
    pointerType: { value: opts.pointerType ?? "touch" },
    pointerId: { value: opts.pointerId ?? 1 },
    ...(opts.timeStamp !== undefined ? { timeStamp: { value: opts.timeStamp } } : {}),
  });
  return ev;
}

function swipe(
  target: Element,
  { fromX, toX, fromY = 200, toY = 200, durationMs = 150, pointerType = "touch" }: { fromX: number; toX: number; fromY?: number; toY?: number; durationMs?: number; pointerType?: string },
) {
  const t0 = 1000;
  act(() => {
    target.dispatchEvent(pointerEvent("pointerdown", { clientX: fromX, clientY: fromY, pointerType, timeStamp: t0 }));
    window.dispatchEvent(pointerEvent("pointermove", { clientX: (fromX + toX) / 2, clientY: (fromY + toY) / 2, pointerType, timeStamp: t0 + durationMs / 2 }));
    window.dispatchEvent(pointerEvent("pointermove", { clientX: toX, clientY: toY, pointerType, timeStamp: t0 + durationMs }));
    window.dispatchEvent(pointerEvent("pointerup", { clientX: toX, clientY: toY, pointerType, timeStamp: t0 + durationMs }));
  });
}

function selectedTabName(): string | null {
  return screen.getAllByRole("tab").find((el) => el.getAttribute("aria-selected") === "true")?.getAttribute("aria-label") ?? null;
}

beforeEach(() => {
  vi.useFakeTimers();
  mediaState.setMobile(true);
  mediaState.state.reducedMotion = false;
  Object.defineProperty(window, "innerWidth", { value: 360, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ITrackie swipe between tabs (#715)", () => {
  it("swipes left and right across visible tabs and stops at the ends", () => {
    const view = sampleView(sampleState());
    const { container } = render(<ITrackie view={view} roomLogRequest={0} onChat={vi.fn()} onCreateThread={vi.fn()} onToggle={() => {}} quiet />);
    const card = container.querySelector(".itrackie-card")!;
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue({ width: 360, height: 500, left: 0, top: 0, right: 360, bottom: 500, x: 0, y: 0, toJSON() {} });

    expect(selectedTabName()).toBe("Room log");

    // Swiping right on the first tab does not wrap around.
    swipe(card, { fromX: 100, toX: 260 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe("Room log");

    // Swiping left advances to Announcements, then Global chat.
    swipe(card, { fromX: 260, toX: 100 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe("Announcements");

    swipe(card, { fromX: 260, toX: 100 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe("Global chat");

    // Swiping right goes back to Announcements.
    swipe(card, { fromX: 100, toX: 260 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe("Announcements");
  });

  it("skips tabs that are not shown (dead player has Graveyard instead of Private)", () => {
    const view = sampleView(kill(sampleState()));
    const { container } = render(<ITrackie view={view} roomLogRequest={0} onChat={vi.fn()} onCreateThread={vi.fn()} onToggle={() => {}} quiet />);
    const card = container.querySelector(".itrackie-card")!;
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue({ width: 360, height: 500, left: 0, top: 0, right: 360, bottom: 500, x: 0, y: 0, toJSON() {} });

    // Rendered tabs for a dead human without search: Room log, Announcements, Global chat, Threads, Graveyard.
    const names = screen.getAllByRole("tab").map((el) => el.getAttribute("aria-label"));
    expect(names).toEqual(["Room log", "Announcements", "Global chat", "Threads", "Graveyard"]);

    // Swipe left 4 times to reach Graveyard (skipping absent Private and Mush).
    for (let i = 0; i < 4; i++) {
      swipe(card, { fromX: 260, toX: 100 });
      act(() => { vi.advanceTimersByTime(300); });
    }
    expect(selectedTabName()).toBe("Graveyard");

    // Swiping left past the last tab does not wrap.
    swipe(card, { fromX: 260, toX: 100 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe("Graveyard");
  });

  it("ignores vertical drags, mouse input, desktop layout, and edge touches", () => {
    const view = sampleView(sampleState());
    const { container } = render(<ITrackie view={view} roomLogRequest={0} onChat={vi.fn()} onCreateThread={vi.fn()} onToggle={() => {}} quiet />);
    const card = container.querySelector(".itrackie-card")!;
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue({ width: 360, height: 500, left: 0, top: 0, right: 360, bottom: 500, x: 0, y: 0, toJSON() {} });

    // Mostly vertical drag does not switch tabs.
    swipe(card, { fromX: 200, toX: 170, fromY: 100, toY: 320 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe("Room log");

    // Mouse pointer events do not switch tabs.
    swipe(card, { fromX: 260, toX: 100, pointerType: "mouse" });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe("Room log");

    // Touch starting within 20px of the screen edge does not switch tabs.
    swipe(card, { fromX: 350, toX: 150 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe("Room log");

    // Desktop layout disables touch swiping.
    act(() => { mediaState.setMobile(false); });
    swipe(card, { fromX: 260, toX: 100 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe("Room log");
  });

  it("switches immediately with no movement when prefers-reduced-motion is set", () => {
    mediaState.state.reducedMotion = true;
    const view = sampleView(sampleState());
    const { container } = render(<ITrackie view={view} roomLogRequest={0} onChat={vi.fn()} onCreateThread={vi.fn()} onToggle={() => {}} quiet />);
    const card = container.querySelector(".itrackie-card")!;
    const slide = container.querySelector<HTMLDivElement>(".itrackie-slide")!;
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue({ width: 360, height: 500, left: 0, top: 0, right: 360, bottom: 500, x: 0, y: 0, toJSON() {} });

    swipe(card, { fromX: 260, toX: 100 });
    // Switched immediately without waiting for slide-out timer, and no transform applied.
    expect(selectedTabName()).toBe("Announcements");
    expect(slide.style.transform).toBe("");
  });

  it("ignores swipes starting on a text field and preserves an open thread across swipes", () => {
    mediaState.state.reducedMotion = true;
    const view = sampleView(sampleState());
    const { container } = render(<ITrackie view={view} roomLogRequest={0} onChat={vi.fn()} onCreateThread={vi.fn()} onToggle={() => {}} quiet />);
    const card = container.querySelector(".itrackie-card")!;
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue({ width: 360, height: 500, left: 0, top: 0, right: 360, bottom: 500, x: 0, y: 0, toJSON() {} });

    // Swipe to Global chat (Room -> Announcements -> Global chat).
    swipe(card, { fromX: 260, toX: 100 });
    swipe(card, { fromX: 260, toX: 100 });
    expect(selectedTabName()).toBe("Global chat");

    // Swiping starting on the composer textarea does not switch tabs.
    const composer = screen.getByRole("tabpanel", { name: "Global chat" }).querySelector("textarea")!;
    swipe(composer, { fromX: 260, toX: 100 });
    expect(selectedTabName()).toBe("Global chat");

    // Swipe to Threads, open a feature thread (e.g. NERON), swipe away and back: it stays open.
    swipe(card, { fromX: 260, toX: 100 });
    act(() => { vi.advanceTimersByTime(1); });
    expect(selectedTabName()).toBe("Threads");
    const neronRow = screen.getByRole("button", { name: /NERON/i });
    act(() => { neronRow.click(); });
    expect(screen.getByRole("button", { name: "All threads" })).toBeTruthy();

    swipe(card, { fromX: 100, toX: 260 });
    expect(selectedTabName()).toBe("Global chat");
    swipe(card, { fromX: 260, toX: 100 });
    expect(selectedTabName()).toBe("Threads");
    expect(screen.getByRole("button", { name: "All threads" })).toBeTruthy();
  });
});

describe("tracker panel swipe between tabs", () => {
  // The panel's tab state lives in GameView; this holds it the same way.
  function Panel() {
    const [tab, setTab] = useState<TrackedFeature>("research");
    return <TrackersOverlay view={sampleView(sampleState())} open onOpenChange={() => {}} tab={tab} onTab={setTab} />;
  }

  it("swipes across the feature tabs inside the open panel and stops at the ends", () => {
    const { container } = render(<Panel />);
    const card = container.querySelector(".trackers-card")!;
    expect(card.closest('[role="dialog"]')).not.toBeNull();
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue({ width: 360, height: 500, left: 0, top: 0, right: 360, bottom: 500, x: 0, y: 0, toJSON() {} });
    const tabs = screen.getAllByRole("tab").map((el) => el.getAttribute("aria-label"));
    expect(selectedTabName()).toBe(tabs[0]);

    // Swiping right on the first tab does not wrap around.
    swipe(card, { fromX: 100, toX: 260 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe(tabs[0]);

    for (let i = 1; i < tabs.length; i++) {
      swipe(card, { fromX: 260, toX: 100 });
      act(() => { vi.advanceTimersByTime(300); });
      expect(selectedTabName()).toBe(tabs[i]);
    }

    // Swiping left past the last tab does not wrap.
    swipe(card, { fromX: 260, toX: 100 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe(tabs.at(-1));

    swipe(card, { fromX: 100, toX: 260 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe(tabs.at(-2));
  });

  it("does nothing in the desktop layout", () => {
    mediaState.setMobile(false);
    const { container } = render(<Panel />);
    const card = container.querySelector(".trackers-card")!;
    const first = selectedTabName();
    swipe(card, { fromX: 260, toX: 100 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(selectedTabName()).toBe(first);
  });
});
