// @vitest-environment jsdom
//
// Names over the heads in the room view (#819): given names only, on unless switched off, never for hostiles.

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
