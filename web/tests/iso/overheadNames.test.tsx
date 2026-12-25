// @vitest-environment jsdom
//
// Names over the heads in the room view (#819): given names only, on unless switched off, never for hostiles. In an
// all-seeing replay the Mush have an icon (#824).

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Reveal, SeatReveal } from "@mush2/shared";
import { MUSH_ICON } from "../../src/art/assets.ts";
import { type ReplayHud, ReplayHudProvider } from "../../src/hud/replayHud.tsx";
import { loadGameLocale } from "../../src/i18n/index.ts";
import { SceneOverlay, type Anchor } from "../../src/iso/SceneOverlay.tsx";
import { setOverheadNames } from "../../src/overheadNames.ts";

await loadGameLocale();

const at = { x: 0, y: 0, width: 32, height: 48 };
const anchors: Anchor[] = [
  { key: "a:p1", ...at, person: { id: "p1", character: "chun", statuses: [] } },
  { key: "a:p2", ...at, person: { id: "p2", character: "kuanti", statuses: [] } },
  { key: "a:p3", ...at, person: { id: "p3", character: undefined, statuses: [] } },
  { key: "a:npc:h1", ...at, person: { id: "npc:h1", statuses: ["guardian"] } },
];
const show = () => render(<SceneOverlay anchors={anchors} width={100} height={100} bubbles={new Map()} />).container;
const names = (el: HTMLElement) => [...el.querySelectorAll(".overhead-name")].map((n) => n.textContent);

beforeEach(() => {
  localStorage.clear();
  setOverheadNames(true);
});
afterEach(cleanup);

describe("overhead names", () => {
  it("shows given names, not full names, and none for hostiles or unknown characters", () => {
    expect(names(show())).toEqual(["Chun", "Kuan Ti"]);
  });

  it("switches off and on at once", () => {
    const el = show();
    act(() => setOverheadNames(false));
    expect(names(el)).toEqual([]);
    expect(el.querySelector(".named")).toBeNull();
    act(() => setOverheadNames(true));
    expect(names(el)).toEqual(["Chun", "Kuan Ti"]);
  });

  it("is on by default and remembers being switched off", async () => {
    const stored = async (value: string | null) => {
      if (value === null) localStorage.removeItem("mush2.overheadNames");
      vi.resetModules();
      const fresh = await import("../../src/overheadNames.ts");
      let on: boolean | undefined;
      const Probe = () => {
        on = fresh.useOverheadNames();
        return null;
      };
      render(<Probe />);
      return on;
    };
    expect(await stored(null)).toBe(true);
    setOverheadNames(false);
    expect(await stored("0")).toBe(false);
  });
});

describe("roles beside the names", () => {
  type Role = "human" | "mush";
  const reveal = (roles: Record<string, Role>): Reveal => ({
    seats: Object.fromEntries(Object.entries(roles).map(([id, role]) => [id, { you: { role } } as unknown as SeatReveal])),
    seenBy: { log: {}, chat: {} },
  });
  const scene = (r: Reveal | null) => {
    const hud: ReplayHud = { reveal: r, channels: [], characterOf: () => undefined, jump: () => {} };
    return (
      <ReplayHudProvider value={hud}>
        <SceneOverlay anchors={anchors} width={100} height={100} bubbles={new Map()} />
      </ReplayHudProvider>
    );
  };
  const icons = (el: HTMLElement) => [...el.querySelectorAll(".overhead-role")].map((i) => i.getAttribute("src"));
  /** The names with an icon. */
  const marked = (el: HTMLElement) => [...el.querySelectorAll(".with-role .overhead-name")].map((n) => n.textContent);
  const before = reveal({ p1: "human", p2: "mush", p3: "mush" });
  const after = reveal({ p1: "mush", p2: "human", p3: "mush" });

  it("shows none in a live game, or in a replay without all-seeing", () => {
    expect(icons(show())).toEqual([]);
    const { container } = render(scene(null));
    expect(icons(container)).toEqual([]);
    expect(names(container)).toEqual(["Chun", "Kuan Ti"]);
  });

  it("marks the Mush and not the humans, following the step shown both ways", () => {
    const { container, rerender } = render(scene(before));
    expect(icons(container)).toEqual([MUSH_ICON]);
    expect(marked(container)).toEqual(["Kuan Ti"]);
    rerender(scene(after));
    expect(icons(container)).toEqual([MUSH_ICON]);
    expect(marked(container)).toEqual(["Chun"]);
    rerender(scene(before));
    expect(marked(container)).toEqual(["Kuan Ti"]);
  });

  it("comes and goes with all-seeing and with the names", () => {
    const { container, rerender } = render(scene(before));
    rerender(scene(null));
    expect(icons(container)).toEqual([]);
    expect(container.querySelector(".with-role")).toBeNull();
    rerender(scene(before));
    expect(icons(container)).toHaveLength(1);
    act(() => setOverheadNames(false));
    expect(icons(container)).toEqual([]);
  });

  it("stays out of the screen reader's way: the room list says each role", () => {
    const { container } = render(scene(before));
    const all = container.querySelectorAll(".overhead-role");
    expect(all).toHaveLength(1);
    for (const icon of all) expect(icon.closest('[aria-hidden="true"]')).not.toBeNull();
  });
});
