// @vitest-environment jsdom
//
// The Room tab's unread state in the DOM (#513): its badge (plain blue vs red alert on danger), the unread icon,
// marking one line read by hover, tap or focus, Mark all read, the "New messages" divider, and the phone bottom nav's
// badge. These render the real ITrackie inside a `LogReadProvider` with a real store on in-memory storage.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogLine, LogReadMap, PlayerView } from "@mush2/shared";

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

import "../../src/i18n/index.ts";
import { LogReadProvider, createLogReadStore, type LogReadStore } from "../../src/logRead.ts";
import { BottomNav } from "../../src/hud/BottomNav.tsx";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { sampleState, sampleView } from "../../src/designKit/sampleView.ts";

/** p0's view with `n` lines in the room p0 stands in (`seq` 0..n-1), plus one from another room at the front. */
function viewWith(n: number, opts: Partial<Record<number, { level?: LogLine["level"]; own?: true }>> = {}): PlayerView {
  const base = sampleView(sampleState());
  const here = base.you.room;
  const lines: LogLine[] = [
    { seq: 0, cycle: 1, key: "crewWokeUp", visibleTo: "all", room: "BRIDGE" as LogLine["room"] },
    ...Array.from(
      { length: n },
      (_, i): LogLine => ({
        seq: i,
        cycle: 1,
        key: "crewWokeUp",
        params: { n: i },
        visibleTo: "all",
        room: here,
        ...(opts[i]?.level ? { level: opts[i]!.level } : {}),
        ...(opts[i]?.own ? { own: true } : {}),
      }),
    ),
  ];
  return { ...base, log: lines, logSeen: 10 + lines.length };
}

let store: LogReadStore;

beforeEach(() => {
  const map = new Map<string, string>();
  const storage = {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
  store = createLogReadStore({ key: "test", send: () => {}, storage });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Renders the iTrackie with the server's read map `read`. */
function renderRoom(view: PlayerView, read: LogReadMap = {}) {
  store.onView(view);
  store.fromServer(read);
  return render(
    <LogReadProvider value={store}>
      <ITrackie view={view} roomLogRequest={0} onChat={() => {}} onCreateThread={() => {}} onToggle={() => {}} quiet />
    </LogReadProvider>,
  );
}

const rows = () => Array.from(document.querySelectorAll<HTMLElement>("ol.feed > [data-pos]"));
const icons = () => document.querySelectorAll(".entry-unread").length;

describe("Room tab unread (#513)", () => {
  it("badges the tab, puts an icon on each unread line and the divider before the first", () => {
    const view = viewWith(4);
    const roomKey = `r:${view.you.room}` as const;
    renderRoom(view, { [roomKey]: 2 });
    expect(screen.getByRole("tab", { name: /2 unread/ })).not.toBeNull();
    expect(icons()).toBe(2);
    expect(rows().filter((r) => r.classList.contains("unread")).map((r) => r.dataset.pos)).toEqual([`${roomKey}:2`, `${roomKey}:3`]);
    expect(document.querySelector(".entry-unread")?.getAttribute("aria-hidden")).toBe("true");
    const divider = document.querySelector("ol.feed > li.unread-divider");
    expect(divider?.nextElementSibling?.getAttribute("data-pos")).toBe(`${roomKey}:2`);
  });

  it("reads one line on tap or focus, never the lines before it; the divider follows the oldest unread line", () => {
    const view = viewWith(4);
    const roomKey = `r:${view.you.room}` as const;
    renderRoom(view, { [roomKey]: 1 });
    expect(icons()).toBe(3);
    const dividerBefore = () => document.querySelector("ol.feed > li.unread-divider")?.nextElementSibling?.getAttribute("data-pos");
    fireEvent.click(rows().find((r) => r.dataset.pos === `${roomKey}:3`) as HTMLElement);
    expect(icons()).toBe(2);
    expect(dividerBefore()).toBe(`${roomKey}:1`);
    act(() => rows().find((r) => r.dataset.pos === `${roomKey}:1`)?.focus());
    expect(icons()).toBe(1);
    expect(dividerBefore()).toBe(`${roomKey}:2`);
  });

  it("reads a line as soon as the mouse is over it, and only that line", () => {
    const view = viewWith(3);
    const roomKey = `r:${view.you.room}` as const;
    renderRoom(view, {});
    const row = rows().find((r) => r.dataset.pos === `${roomKey}:2`) as HTMLElement;
    fireEvent.pointerOver(row, { pointerType: "mouse" });
    expect(icons()).toBe(2);
    expect(row.classList.contains("unread")).toBe(false);
    // A touch passing over reads nothing (a tap does, by click).
    fireEvent.pointerOver(rows().find((r) => r.dataset.pos === `${roomKey}:1`) as HTMLElement, { pointerType: "touch" });
    expect(icons()).toBe(2);
  });

  it("auto-reads your own actions without hiding others' unread lines", () => {
    const view = viewWith(3, { 0: { own: true }, 2: { own: true } });
    renderRoom(view, {});
    expect(icons()).toBe(1);
    expect(screen.getByRole("tab", { name: /1 unread/ })).not.toBeNull();
  });

  it("Mark all read on the Room tab reads every line and drops the divider", () => {
    renderRoom(viewWith(3), {});
    fireEvent.click(screen.getByRole("button", { name: /Mark all read/i }));
    expect(icons()).toBe(0);
    expect(document.querySelector("li.unread-divider")).toBeNull();
    expect(screen.queryByRole("button", { name: /Mark all read/i })).toBeNull();
  });

  it("the phone bottom nav adds the room log's unread to the iTrackie badge", () => {
    const view = viewWith(3);
    const roomKey = `r:${view.you.room}` as const;
    store.onView(view);
    store.fromServer({ [roomKey]: 1 });
    render(
      <LogReadProvider value={store}>
        <BottomNav panel="room" onChange={() => {}} view={view} />
      </LogReadProvider>,
    );
    const badge = document.querySelector(".bottom-nav-button .tab-badge");
    expect(badge?.textContent).toBe("2");
    expect(badge?.classList.contains("alert")).toBe(false);
  });

  it("alerts the Room tab badge only while a danger log line is unread", () => {
    const view = viewWith(3, { 1: { level: "warning" }, 2: { level: "danger" } });
    const roomKey = `r:${view.you.room}` as const;
    renderRoom(view, {});
    const roomBadge = () => screen.getByRole("tab", { name: /Room/ }).querySelector(".tab-badge");
    expect(roomBadge()?.classList.contains("alert")).toBe(true);
    // Reading the danger line clears the alert while the plain and warning unread lines keep the badge.
    fireEvent.click(rows().find((r) => r.dataset.pos === `${roomKey}:2`) as HTMLElement);
    expect(roomBadge()?.textContent).toBe("2");
    expect(roomBadge()?.classList.contains("alert")).toBe(false);
  });

  it("alerts the phone bottom nav badge when a danger log line is unread", () => {
    const view = viewWith(2, { 1: { level: "danger" } });
    store.onView(view);
    store.fromServer({});
    render(
      <LogReadProvider value={store}>
        <BottomNav panel="room" onChange={() => {}} view={view} />
      </LogReadProvider>,
    );
    const badge = document.querySelector(".bottom-nav-button .tab-badge");
    expect(badge?.textContent).toBe("2");
    expect(badge?.classList.contains("alert")).toBe(true);
  });
});
