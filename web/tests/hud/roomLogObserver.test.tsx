// @vitest-environment jsdom
//
// #727: replay lines keyed by their unique id (a raw stream's private lines all have `seq` 0), and the Room tab's observer
// mode (a replay's room camera, #652): no mode chips, every line in the room at any visibility whatever mode is saved,
// and no history-window dividers.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LogLine, PlayerView } from "@mush2/shared";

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

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { setRoomLogMode } from "../../src/roomLogMode.ts";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { sampleState, sampleView } from "../../src/designKit/sampleView.ts";

afterEach(() => {
  cleanup();
  setRoomLogMode("both");
  vi.restoreAllMocks();
});

/** A replay view of p0's: a public line in the room, two private lines of others' there (raw, so both `seq` 0, with
 * their recorded ids), and a public line in another room. */
function replayView(): PlayerView {
  const base = sampleView(sampleState());
  const here = base.you.room;
  const elsewhere = (here === "BRIDGE" ? "LABORATORY" : "BRIDGE") as LogLine["room"];
  const line = (id: number, seq: number, visibleTo: LogLine["visibleTo"], room: LogLine["room"]): LogLine =>
    ({ id, seq, cycle: 1, key: "crewWokeUp", params: { n: id }, visibleTo, room }) as LogLine;
  return {
    ...base,
    log: [line(1, 0, "all", here), line(2, 0, ["p1"], here), line(3, 0, ["p2"], here), line(4, 1, "all", elsewhere)],
  };
}

const renderTrackie = (view: PlayerView, observer?: boolean) =>
  render(<ITrackie view={view} roomLogRequest={0} onChat={() => {}} onCreateThread={() => {}} onToggle={() => {}} quiet observer={observer} />);

const logRows = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>("li[data-pos]")].map((li) => li.dataset.pos);

describe("RoomLog replay keys (#727)", () => {
  it("keys lines by id, so private lines sharing seq 0 don't collide", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = renderTrackie(replayView());
    expect(logRows(container)).toEqual(["id:1", "id:2", "id:3"]);
    expect(errors.mock.calls.some((c) => String(c[0]).includes("same key"))).toBe(false);
  });

  it("keeps logLineKey for live lines without an id", () => {
    const view = replayView();
    const live = { ...view, log: view.log.map(({ id: _id, ...rest }) => rest as LogLine).slice(0, 1) };
    const { container } = renderTrackie(live);
    expect(logRows(container)).toEqual([`r:${view.you.room}:0`]);
  });
});

describe("RoomLog observer mode (#727)", () => {
  it("ignores a saved Room mode and shows every line in the room at any visibility", () => {
    setRoomLogMode("room");
    const { container } = renderTrackie(replayView(), true);
    expect(logRows(container)).toEqual(["id:1", "id:2", "id:3"]);
  });

  it("ignores a saved Personal mode", () => {
    setRoomLogMode("mine");
    const { container } = renderTrackie(replayView(), true);
    expect(logRows(container)).toEqual(["id:1", "id:2", "id:3"]);
  });

  it("draws no mode chips and no history-window dividers", () => {
    const { container } = renderTrackie(replayView(), true);
    expect(screen.queryByRole("group", { name: "Show in the room log" })).toBeNull();
    expect(container.querySelector(".window-divider")).toBeNull();
  });

  it("still draws both for a seat", () => {
    const { container } = renderTrackie(replayView());
    expect(screen.getByRole("group", { name: "Show in the room log" })).toBeTruthy();
    expect(container.querySelector(".window-divider")).not.toBeNull();
  });
});
