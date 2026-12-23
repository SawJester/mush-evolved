// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import type { PlayerView } from "@mush2/shared";

vi.hoisted(() => {
  // jsdom has none, and without it React listens for a prefixed event name.
  window.AnimationEvent ??= class extends Event {} as typeof AnimationEvent;
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { patrolHuntersView as view } from "../../src/designKit/samples.ts";
import { PatrolCockpit } from "../../src/hud/PatrolCockpit.tsx";

afterEach(cleanup);

const cockpit = (v: PlayerView) => (
  <I18nextProvider i18n={i18n}>
    <PatrolCockpit view={v} ship={v.patrolShip!} layout={undefined} onAction={() => {}} />
  </I18nextProvider>
);
const without = (index: number): PlayerView => ({ ...view, hunters: { ...view.hunters, list: view.hunters.list!.filter((_, i) => i !== index) } });
const dying = () => document.querySelector(".space-dying");
const ended = (animationName: string) => Object.assign(new Event("animationend", { bubbles: true }), { animationName });

describe("the aimed hunter's death", () => {
  it("plays when the target is gone, then shows the next one", () => {
    const { rerender } = render(cockpit(view));
    expect(dying()).toBeNull();
    rerender(cockpit(without(0)));
    expect(dying()).not.toBeNull();
    expect(document.querySelectorAll(".space-aim")).toHaveLength(1);
    fireEvent(dying()!, ended("space-shake"));
    expect(dying()).not.toBeNull();
    fireEvent(dying()!, ended("space-vanish"));
    expect(dying()).toBeNull();
    expect(document.querySelectorAll(".space-aim")).toHaveLength(1);
  });

  it("plays for the last hunter too", () => {
    const { rerender } = render(cockpit(view));
    rerender(cockpit({ ...view, hunters: { ...view.hunters, list: [], merchants: [] } }));
    expect(dying()).not.toBeNull();
  });

  it("does not play for a hunter you were not aiming at", () => {
    const { rerender } = render(cockpit(view));
    rerender(cockpit(without(1)));
    expect(dying()).toBeNull();
  });

  it("is cut short by aiming elsewhere", () => {
    const { rerender, container } = render(cockpit(view));
    rerender(cockpit(without(0)));
    fireEvent.click(container.querySelector(".space-hunter")!);
    expect(dying()).toBeNull();
  });
});
