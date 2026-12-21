// @vitest-environment jsdom
//
// #654: Replay transport room perspective switcher — seats followed by localized ship rooms, room badges in desktop
// all-seeing / room-public and mobile layouts, All-seeing toggle while following a room, and "Only this room" filter.

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReplayIndex, SeatAt } from "@mush2/shared";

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
import { Transport, type TransportProps } from "../../src/replay/Transport.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const INDEX: ReplayIndex = {
  v: 1,
  realTime: false,
  seats: [
    { seat: "p0", character: "chun" },
    { seat: "p1", character: "ian" },
  ],
  chunks: [{ cycle: 1, firstInput: 0, inputs: 5, from: 0, to: 500 }],
};

const SEATS: SeatAt[] = [
  { seat: "p0", body: "p0", character: "chun", start: "chun", moved: false },
  { seat: "p1", body: "p1", character: "ian", start: "ian", moved: false },
];

const ROOMS = ["LABORATORY", "COMMAND_CENTER", "SICK_BAY"];

function makeProps(overrides: Partial<TransportProps> = {}): TransportProps {
  return {
    replay: {
      position: 0,
      chunks: {},
      stale: false,
      seats: SEATS,
      rooms: ROOMS,
      followed: "p0",
      followedRoom: null,
      olderBuild: false,
      seek: vi.fn(),
    },
    index: INDEX,
    cyclesPerDay: 8,
    mobile: false,
    clock: { frozen: 0 },
    targets: { stepBack: null, stepForward: 1, eventBack: null, eventForward: 1, cycleBack: null, cycleForward: null },
    go: vi.fn(),
    pips: [],
    only: false,
    onOnly: vi.fn(),
    channel: null,
    channels: [],
    onChannel: vi.fn(),
    searching: false,
    allSeeing: true,
    onPerspective: vi.fn(),
    playing: false,
    onPlayPause: vi.fn(),
    speed: 1,
    onSpeed: vi.fn(),
    skip: true,
    onSkip: vi.fn(),
    ...overrides,
  };
}

describe("Transport room perspective (#654)", () => {
  it("lists seats first and then rooms sorted by localized name, and selects a room", () => {
    const onPerspective = vi.fn();
    render(<Transport {...makeProps({ onPerspective })} />);

    // Open the perspective dropdown.
    const trigger = screen.getByRole("combobox", { name: "Point of view" });
    expect(trigger.textContent).toContain("All-seeing · following Chun");
    fireEvent.click(trigger);

    const listbox = screen.getByRole("listbox");
    const options = within(listbox).getAllByRole("option").map((o) => o.textContent);
    // Seats first, then rooms alphabetically by English name (Bridge, Laboratory, Medlab).
    expect(options).toEqual(["Chun", "Ian", "Bridge", "Laboratory", "Medlab"]);

    const bridge = within(listbox).getByRole("option", { name: "Bridge" });
    fireEvent.pointerMove(bridge);
    fireEvent.pointerDown(bridge);
    fireEvent.pointerUp(bridge);
    fireEvent.click(bridge);
    expect(onPerspective).toHaveBeenCalledWith({ kind: "room", room: "COMMAND_CENTER" }, true);
  });

  it("shows room badges in all-seeing and room-public modes, toggles all-seeing, and updates the filter label", async () => {
    const onPerspective = vi.fn();
    const { rerender } = render(
      <Transport
        {...makeProps({
          onPerspective,
          allSeeing: true,
          replay: { ...makeProps().replay, followed: null, followedRoom: "COMMAND_CENTER" },
        })}
      />,
    );

    expect(screen.getByRole("combobox", { name: "Point of view" }).textContent).toContain("All-seeing · Bridge");
    expect(screen.getByRole("button", { name: "Only this room" })).toBeTruthy();

    // Toggling All-seeing keeps the room and flips to room-public mode.
    fireEvent.click(screen.getByRole("button", { name: "All-seeing" }));
    expect(onPerspective).toHaveBeenCalledWith({ kind: "room", room: "COMMAND_CENTER" }, false);

    // Re-render in room-public mode.
    rerender(
      <Transport
        {...makeProps({
          onPerspective,
          allSeeing: false,
          replay: { ...makeProps().replay, followed: null, followedRoom: "COMMAND_CENTER" },
        })}
      />,
    );
    expect(screen.getByRole("combobox", { name: "Point of view" }).textContent).toContain("Room · Bridge");

    // Re-render on mobile: compact room name on trigger; All-seeing is in the ⋯ menu.
    rerender(
      <Transport
        {...makeProps({
          mobile: true,
          onPerspective,
          allSeeing: false,
          replay: { ...makeProps().replay, followed: null, followedRoom: "COMMAND_CENTER" },
        })}
      />,
    );
    expect(screen.getByRole("combobox", { name: "Point of view" }).textContent).toContain("Bridge");
    expect(screen.queryByRole("button", { name: "All-seeing" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More controls" }));
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "All-seeing" }));
    expect(onPerspective).toHaveBeenLastCalledWith({ kind: "room", room: "COMMAND_CENTER" }, true);
  });
});
