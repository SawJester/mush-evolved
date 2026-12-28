// @vitest-environment jsdom
//
// #654: Replay transport room perspective switcher — seats followed by localized ship rooms, room badges in desktop
// all-seeing / room-public and mobile layouts, All-seeing toggle while following a room, and "Only this room" filter.

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReplayIndex, SeatAt } from "@mush2/shared";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  // jsdom has no pointer capture, which the slider uses.
  Object.assign(Element.prototype, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => false });
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { Transport, type TransportProps } from "../../src/replay/Transport.tsx";
import type { MomentStop } from "../../src/replay/transport.ts";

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
    targets: { stepBack: null, stepForward: 1, momentBack: null, momentForward: 1, cycleBack: null, cycleForward: null },
    go: vi.fn(),
    pips: [],
    moments: [],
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

describe("Transport timeline zoom (#804)", () => {
  // Eight cycles of an hour, an input a minute; cycles 1-4 are day 1.
  const HOUR = 3_600_000;
  const GAME: ReplayIndex = {
    ...INDEX,
    chunks: Array.from({ length: 8 }, (_, n) => ({ cycle: n + 1, firstInput: n * 60, inputs: 60, from: n * HOUR, to: (n + 1) * HOUR })),
  };
  const chunks = Object.fromEntries(GAME.chunks.map((c, n) => [n, { at: Array.from({ length: 60 }, (_, i) => c.from + i * 60_000) }])) as unknown as TransportProps["replay"]["chunks"];

  /** The transport at `position`, moved by its own seeks as the page does. */
  function Page({ start = 240, onSeek, mobile = false }: { start?: number; onSeek?: (seq: number) => void; mobile?: boolean }) {
    const [position, setPosition] = useState(start);
    const base = makeProps();
    const seek = (seq: number) => {
      onSeek?.(seq);
      setPosition(seq);
    };
    return (
      <>
        <button type="button" onClick={() => setPosition(10)}>
          jump
        </button>
        <Transport {...base} mobile={mobile} index={GAME} cyclesPerDay={4} clock={{ frozen: Math.max(0, position) * 60_000 }} replay={{ ...base.replay, position, chunks, seek }} />
      </>
    );
  }
  const slider = () => screen.getByRole("slider", { name: "Timeline" }) as HTMLInputElement;
  const range = () => [Number(slider().min), Number(slider().max)];
  const zoomIn = () => screen.getByRole("button", { name: "Zoom in on the timeline" }) as HTMLButtonElement;
  const zoomOut = () => screen.getByRole("button", { name: "Zoom out on the timeline" }) as HTMLButtonElement;

  it.each([false, true])("opens on the whole game and zooms around the thumb down to a minute (phone: %s)", (mobile) => {
    const onSeek = vi.fn();
    render(<Page onSeek={onSeek} mobile={mobile} />);
    expect(range()).toEqual([0, 8 * HOUR]);
    expect(zoomOut().disabled).toBe(true);
    fireEvent.click(zoomIn());
    expect(range()).toEqual([2 * HOUR, 6 * HOUR]);
    for (let i = 0; i < 20 && !zoomIn().disabled; i++) fireEvent.click(zoomIn());
    expect(zoomIn().disabled).toBe(true);
    expect(range()[1]! - range()[0]!).toBe(60_000);
    expect(Number(slider().value)).toBe(4 * HOUR);
    expect(onSeek).not.toHaveBeenCalled();
  });

  it("moves by a share of the visible range, adding up between inputs, and follows the thumb", () => {
    const onSeek = vi.fn();
    render(<Page onSeek={onSeek} />);
    for (let i = 0; i < 20 && !zoomIn().disabled; i++) fireEvent.click(zoomIn());
    // A twentieth of a minute at a time: the next input, a minute on, takes twenty presses.
    for (let i = 0; i < 19; i++) fireEvent.keyDown(slider(), { key: "PageUp" });
    expect(onSeek).not.toHaveBeenCalled();
    fireEvent.keyDown(slider(), { key: "PageUp" });
    expect(onSeek).toHaveBeenCalledWith(241);
    expect(range()[0]).toBeLessThan(4 * HOUR + 60_000);
    expect(range()[1]).toBeGreaterThan(4 * HOUR + 60_000);
    // Home and End are the game's ends, not the visible range's.
    fireEvent.keyDown(slider(), { key: "Home" });
    expect(onSeek).toHaveBeenLastCalledWith(-1);
    expect(range()).toEqual([0, 60_000]);
  });

  it("brings the thumb back into view when something else moves the replay", () => {
    render(<Page />);
    for (let i = 0; i < 3; i++) fireEvent.click(zoomIn());
    fireEvent.click(screen.getByRole("button", { name: "jump" }));
    expect(range()).toEqual([0, HOUR]);
    expect(Number(slider().value)).toBe(600_000);
  });
});

describe("Transport key moments (#913)", () => {
  const MOMENTS: MomentStop[] = [
    { step: 1, at: 100, moments: [{ kind: "died", cycle: 1, public: true, knownBy: [], character: "chun" }, { kind: "died", cycle: 1, public: true, knownBy: [], character: "ian" }] },
    { step: 4, at: 400, moments: [{ kind: "hunterWave", cycle: 1, public: true, knownBy: [] }] },
  ];
  const at = (mobile: boolean, seek = vi.fn()) => {
    const base = makeProps();
    render(<Transport {...base} mobile={mobile} moments={MOMENTS} replay={{ ...base.replay, seek }} />);
    return seek;
  };
  const wave = () => screen.getByRole("button", { name: "Day 1 · cycle 1. Hostile ships arrived." });

  it.each([false, true])("lists them with what and when before any cycle loads, and selecting one goes to its step (phone: %s)", (mobile) => {
    const seek = at(mobile);
    const list = screen.getByRole("list", { name: "Key moments" });
    expect(within(list).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Day 1 · cycle 1. Died: Chun and Ian.", "Day 1 · cycle 1. Hostile ships arrived."]);
    fireEvent.click(wave());
    expect(seek).toHaveBeenCalledExactlyOnceWith(4);
  });

  it("keeps telling the focused notch's moment when an earlier one leaves the list", () => {
    const base = makeProps();
    const { container, rerender } = render(<Transport {...base} moments={MOMENTS} />);
    fireEvent.focus(wave());
    rerender(<Transport {...base} moments={MOMENTS.slice(1)} />);
    expect(container.querySelector(".replay-moment-tip")?.textContent).toContain("Hostile ships arrived.");
  });

  it("goes only to the notch's own step on a press, once, though the browser clicks too", () => {
    const seek = at(false);
    fireEvent.pointerDown(wave(), { button: 0, clientX: 5, isPrimary: true });
    fireEvent.pointerUp(wave(), { clientX: 5 });
    fireEvent.click(wave());
    expect(seek).toHaveBeenCalledExactlyOnceWith(4);
  });

  it("doesn't select a notch a drag started on", () => {
    const seek = at(false);
    fireEvent.pointerDown(wave(), { button: 0, clientX: 5, isPrimary: true });
    fireEvent.pointerMove(wave(), { clientX: 60 });
    fireEvent.pointerUp(wave(), { clientX: 60 });
    expect(seek).not.toHaveBeenCalledWith(4);
  });

  it("gives each death's cause, and only the name in a replay without causes (#737)", () => {
    const died = { kind: "died", cycle: 1, public: true, knownBy: [] } as const;
    const stop: MomentStop = { step: 1, at: 100, moments: [{ ...died, character: "chun", cause: "assassinated" }, { ...died, character: "ian", cause: "burnt" }, { ...died, character: "hua" }] };
    render(<Transport {...makeProps()} moments={[stop]} />);
    expect(screen.getByRole("button", { name: /Died: Chun \(assassinated\), Ian \(burned\),? and Hua\./ })).toBeTruthy();
  });

  it("disables the moment buttons with nowhere to go", () => {
    const base = makeProps();
    render(<Transport {...base} targets={{ ...base.targets, momentForward: null }} />);
    for (const name of ["Previous moment", "Next moment"]) expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("list", { name: "Key moments" })).toBeNull();
  });
});
