// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import i18n from "../../src/i18n/index.ts";
import { RecencyStamp } from "../../src/hud/RecencyStamp.tsx";
import { EntryTip } from "../../src/hud/TerminalDialog.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wrap = (node: React.ReactNode) => render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);

describe("lazy popups", () => {
  it("a timestamp draws a plain button until pressed, then opens the exact time on that first press", async () => {
    const at = Date.now() - 5 * 60_000;
    wrap(<RecencyStamp at={at} />);
    const stamp = screen.getByRole("button");
    expect(stamp.getAttribute("aria-haspopup")).toBeNull(); // no Base UI trigger yet
    expect(document.querySelector(".tooltip")).toBeNull();
    await act(async () => fireEvent.click(stamp));
    expect(screen.getByRole("button").getAttribute("aria-haspopup")).toBe("dialog");
    expect(document.querySelector(".tooltip")).not.toBeNull();
  });

  it("an entry tip is reachable by keyboard before it is mounted and opens on Enter", async () => {
    wrap(<EntryTip name="Name" desc="What it does" trigger={<strong className="x" />}>Name</EntryTip>);
    const tip = screen.getByRole("button");
    expect(tip.tabIndex).toBe(0);
    expect(tip.className).toBe("x has-tip");
    await act(async () => fireEvent.keyDown(tip, { key: "Enter" }));
    expect(document.querySelector(".resource-card")?.textContent).toContain("What it does");
  });

  it("timestamps share one clock and age together", () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(globalThis, "setInterval");
    const now = Date.now();
    wrap(
      <>
        <RecencyStamp at={now - 59 * 60_000 - 50_000} />
        <RecencyStamp at={now - 30_000} />
      </>,
    );
    expect(spy).toHaveBeenCalledTimes(1);
    const text = () => screen.getAllByRole("button").map((b) => b.textContent);
    const before = text();
    act(() => vi.advanceTimersByTime(30_000));
    expect(text()).not.toEqual(before);
    expect(text()[0]).toBe(i18n.t("itrackie.ago.hours", { count: 1 }));
  });
});
