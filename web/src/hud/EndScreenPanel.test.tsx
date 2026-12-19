// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// jsdom has no matchMedia; the sample views pull in modules that read it at load.
vi.hoisted(() => {
  if (typeof window !== "undefined" && !window.matchMedia) {
    window.matchMedia = (() => ({
      matches: false,
      media: "",
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  }
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import { MemoryRouter } from "react-router";
import { loadGameLocale } from "../i18n/index.ts";
await loadGameLocale();
import { edenView } from "../designKit/samples.ts";
import { EndScreen } from "./EndScreen.tsx";

afterEach(cleanup);

const show = (onClose?: () => void) =>
  render(
    <MemoryRouter>
      <EndScreen view={edenView} onClose={onClose} />
    </MemoryRouter>,
  );

describe("EndScreen as a panel (#748)", () => {
  it("is not a modal: no dialog role, and focus starts on its heading", () => {
    show();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Humans win: reached Eden" }));
  });

  it("a live game's end page has no ×", () => {
    show();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("the × goes back where there is one (the dead's early page, single player, replays)", () => {
    const onClose = vi.fn();
    show(onClose);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
