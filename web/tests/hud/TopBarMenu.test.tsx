// @vitest-environment jsdom
//
// Mobile top-bar menu (#361): every Menu.Item rendered as a native <button> passes `nativeButton` so Base UI
// logs no console errors when the menu opens.

import { createGame, DEFAULT_CONFIG, viewFor } from "@mush2/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MeProvider } from "../../src/account/api.ts";
import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { TopBar } from "../../src/hud/TopBar.tsx";

vi.hoisted(() => {
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

vi.mock("../../src/useMobile.ts", () => ({ useMobile: () => true }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const state = createGame(
  [
    { id: "p0", name: "Alice", character: "jinsu", isBot: false },
    { id: "p1", name: "Bob", character: "chun", isBot: false },
    { id: "p2", name: "Carol", character: "hua", isBot: false },
    { id: "p3", name: "Dan", character: "ian", isBot: false },
  ],
  { ...DEFAULT_CONFIG, mushCount: 1 },
  1,
);
const baseView = viewFor(state, "p0");
const noop = () => {};

describe("TopBar mobile menu", () => {
  it("opens all menu items without Base UI nativeButton console errors", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(noop);
    const endedView = { ...baseView, phase: "ended" as const };

    render(
      <MeProvider>
        <TopBar
          view={endedView}
          strip
          canReady
          onReady={noop}
          nextCycleAt={null}
          botsPaused={null}
          onLeave={noop}
          onResults={noop}
          cheatsAllowed={false}
          onCheat={noop}
          onRoleCheat={noop}
          onLeaveShip={noop}
        />
      </MeProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.getByRole("menuitem", { name: "Results" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "End cycle" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Settings" })).toBeTruthy();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  // #727: a read-only view (a replay) gets no onLeaveShip, and Settings never offers Leave ship, even in pre-selection.
  it("offers Leave ship in pre-selection only when onLeaveShip is given", () => {
    const preView = { ...baseView, preselection: true };
    const openSettings = () => {
      fireEvent.click(screen.getByRole("button", { name: "Menu" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "Settings" }));
    };
    const bar = (onLeaveShip?: () => void) => (
      <MeProvider>
        <TopBar view={preView} strip canReady={false} onReady={noop} nextCycleAt={null} botsPaused={null} onLeave={noop} onResults={noop} cheatsAllowed={false} onCheat={noop} onRoleCheat={noop} onLeaveShip={onLeaveShip} />
      </MeProvider>
    );

    render(bar(noop));
    openSettings();
    expect(screen.getByRole("button", { name: "Leave ship" })).toBeTruthy();
    cleanup();

    render(bar());
    openSettings();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Leave ship" })).toBeNull();
  });
});
