// @vitest-environment jsdom
import { createGame, DEFAULT_CONFIG, viewFor, type PlayerView } from "@mush2/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();

const mediaState = vi.hoisted(() => {
  const matches = { mobile: false, coarse: false };
  const listeners = new Set<() => void>();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      get matches() {
        if (query.includes("max-width")) return matches.mobile;
        if (query.includes("pointer: coarse")) return matches.coarse;
        return false;
      },
      media: query,
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    }),
  });
  return {
    set(next: Partial<typeof matches>) {
      Object.assign(matches, next);
      for (const fn of listeners) fn();
    },
  };
});

import { ActionQueue } from "../../src/hud/ActionQueue.tsx";
import { ServerClockContext } from "../../src/hud/serverClock.ts";
import { TopBar } from "../../src/hud/TopBar.tsx";

afterEach(() => {
  cleanup();
  mediaState.set({ mobile: false, coarse: false });
});

function baseView(): PlayerView {
  const state = createGame(
    [
      { id: "p0", character: "jinsu" },
      { id: "p1", character: "hua" },
      { id: "p2", character: "ian" },
    ],
    DEFAULT_CONFIG,
    1,
  );
  return viewFor(state, "p0");
}

function withQueue(view: PlayerView, current: PlayerView["you"]["current"], queue: PlayerView["you"]["queue"] = []): PlayerView {
  return { ...view, you: { ...view.you, current, queue } };
}

describe("ActionQueue", () => {
  it("renders nothing when no action is under way or queued", () => {
    const { container } = render(<ActionQueue view={baseView()} onClear={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows a click-to-cancel progress bar on desktop with optional queued count and calls onClear", () => {
    const onClear = vi.fn();
    const view = withQueue(
      baseView(),
      { action: { type: "search" }, since: 1000, until: 3000 },
      [{ type: "search" }, { type: "search" }],
    );
    const { container } = render(
      <ServerClockContext.Provider value={{ frozen: 2000 }}>
        <ActionQueue view={view} onClear={onClear} />
      </ServerClockContext.Provider>,
    );
    const btn = screen.getByRole("button");
    expect(btn.textContent).toContain("Click to cancel:");
    expect(btn.textContent).toContain("Search");
    expect(btn.textContent).toContain("(+2)");
    expect(container.querySelector(".kit-progress.counter.action-queue-progress")).not.toBeNull();
    expect(container.querySelector(".action-queue-label")).not.toBeNull();
    fireEvent.click(btn);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("omits the (+N) suffix when nothing is waiting behind the current action", () => {
    const view = withQueue(baseView(), { action: { type: "search" }, since: 1000, until: 3000 });
    render(
      <ServerClockContext.Provider value={{ frozen: 1500 }}>
        <ActionQueue view={view} onClear={vi.fn()} />
      </ServerClockContext.Provider>,
    );
    const btn = screen.getByRole("button");
    expect(btn.textContent).toContain("Click to cancel:");
    expect(btn.textContent).not.toContain("(+");
  });

  it("uses tap wording on mobile and coarse-pointer devices", () => {
    mediaState.set({ mobile: true });
    const view = withQueue(baseView(), { action: { type: "search" }, since: 1000, until: 3000 });
    render(
      <ServerClockContext.Provider value={{ frozen: 1500 }}>
        <ActionQueue view={view} onClear={vi.fn()} />
      </ServerClockContext.Provider>,
    );
    expect(screen.getByRole("button").textContent).toContain("Tap to cancel:");
  });

  it("renders a read-only status bar without cancel wording when onClear is omitted", () => {
    const view = withQueue(baseView(), { action: { type: "search" }, since: 1000, until: 3000 }, [{ type: "search" }]);
    render(
      <ServerClockContext.Provider value={{ frozen: 1500 }}>
        <ActionQueue view={view} />
      </ServerClockContext.Provider>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Search");
    expect(status.textContent).toContain("(+1)");
    expect(status.textContent).not.toContain("cancel");
  });
});

describe("TopBar action queue takeover", () => {
  const noop = () => {};

  it("covers the top-bar elements with the cancel bar while an action is under way on mobile", () => {
    mediaState.set({ mobile: true });
    const onClearQueue = vi.fn();
    const view = withQueue(baseView(), { action: { type: "search" }, since: 1000, until: 3000 });
    const { container } = render(
      <ServerClockContext.Provider value={{ frozen: 1500 }}>
        <TopBar
          view={view}
          strip
          canReady={false}
          onReady={noop}
          nextCycleAt={null}
          botsPaused={null}
          onLeave={noop}
          onResults={noop}
          cheatsAllowed={false}
          onCheat={noop}
          onRoleCheat={noop}
          onLeaveShip={noop}
          onClearQueue={onClearQueue}
        />
      </ServerClockContext.Provider>,
    );
    expect(container.querySelector("header.top-bar.top-bar-queue")).not.toBeNull();
    // The strip stays laid out under the cancel bar (so the bar keeps its height), but inert and hidden.
    const contents = container.querySelector(".top-bar-contents");
    expect(contents?.hasAttribute("inert")).toBe(true);
    expect(contents?.getAttribute("aria-hidden")).toBe("true");
    expect(contents?.querySelector(".summary-strip")).not.toBeNull();
    const btn = screen.getByRole("button");
    expect(btn.textContent).toContain("Tap to cancel:");
    fireEvent.click(btn);
    expect(onClearQueue).toHaveBeenCalledTimes(1);
  });
});
