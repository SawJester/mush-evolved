// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// jsdom has no matchMedia, ResizeObserver or pointer capture.
vi.hoisted(() => {
  if (typeof window === "undefined") return;
  window.matchMedia ??= (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  HTMLElement.prototype.setPointerCapture ??= () => {};
});

import { loadGameLocale } from "../i18n/index.ts";
await loadGameLocale();
import { loadWidth, saveWidth } from "./panelWidths.ts";
import { ThreePanel } from "./ThreePanel.tsx";

const KEY = "test.width";
const REM = 16;
// 100rem by 40rem: a square room view leaves the iTrackie 100 - 15 (Inspect) - 40 = 45rem.
const SQUARE_PX = 45 * REM;

const handle = () => screen.getByRole("separator");
const widthPx = () => Number(handle().getAttribute("aria-valuenow"));
const press = (from: number, to = from) => {
  fireEvent.pointerDown(handle(), { button: 0, clientX: from });
  if (to !== from) fireEvent.pointerMove(handle(), { clientX: to });
  fireEvent.pointerUp(handle(), { clientX: to });
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100 * REM);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(40 * REM);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = () =>
  render(
    <ThreePanel panel="room" left={null} right={null} storageKey={KEY}>
      {null}
    </ThreePanel>,
  );

describe("the iTrackie's handle (#710)", () => {
  it("keeps the room view square until dragged, then saves the width", () => {
    show();
    expect(widthPx()).toBe(SQUARE_PX);
    press(500, 500 + 5 * REM);
    expect(widthPx()).toBe(SQUARE_PX - 5 * REM);
    expect(loadWidth(KEY)).toBe(40);
  });

  it("takes a press that barely moves as a tap, which saves nothing", () => {
    show();
    press(500, 502);
    expect(widthPx()).toBe(SQUARE_PX);
    expect(loadWidth(KEY)).toBeNull();
  });

  it("goes back to square on a double tap, not on one", () => {
    saveWidth(KEY, 30);
    show();
    press(500);
    expect(widthPx()).toBe(30 * REM);
    press(500);
    expect(widthPx()).toBe(SQUARE_PX);
    expect(loadWidth(KEY)).toBeNull();
  });

  it("goes back to square on Enter", () => {
    saveWidth(KEY, 30);
    show();
    fireEvent.keyDown(handle(), { key: "Enter" });
    expect(widthPx()).toBe(SQUARE_PX);
    expect(loadWidth(KEY)).toBeNull();
  });
});
