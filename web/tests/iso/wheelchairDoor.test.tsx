// @vitest-environment jsdom
//
// Someone pushing a wheelchair and who they push go through doors together, on everyone's screen (#203).

import { act, cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { placedEquipment, type RoomId, type RoomLayout, type ShipLayout, type Spot } from "@mush2/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import shipMapJson from "../../../Mush/derived/ship-map.json?raw";
import { shipArt } from "./shipArt.ts";

const seen = vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  return { room: "", ids: [] as string[], walkers: undefined as unknown };
});
vi.mock("../../src/iso/pixi/PixiScene.tsx", () => ({ default: () => null, PixiScene: () => null }));
// The real hook, keeping what it last gave the room view.
vi.mock("../../src/iso/useWalkers.ts", async (original) => {
  const real = await original<typeof import("../../src/iso/useWalkers.ts")>();
  return {
    ...real,
    useWalkers: (...args: Parameters<typeof real.useWalkers>) => {
      const got = real.useWalkers(...args);
      Object.assign(seen, { room: args[0], ids: [...args[2].keys()], walkers: got });
      return got;
    },
  };
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { LeavingIsoRoom } from "../../src/iso/LeavingRoom.tsx";
import type { DoorMove } from "../../src/iso/doorMoves.ts";
import { doorSpot, gridToPx, walkableCells } from "../../src/iso/placement.ts";
import type { Occupant } from "../../src/iso/scene.ts";
import type { useWalkers } from "../../src/iso/useWalkers.ts";

type Props = ComponentProps<typeof LeavingIsoRoom>;
type Cell = { x: number; y: number };
const layout = { ...shipArt(), ...(JSON.parse(shipMapJson) as { rooms: RoomLayout[] }) } as ShipLayout;
const A = "LABORATORY" as RoomId;
const lab = layout.rooms.find((r) => r.id === A)!;
const B = lab.tiles.find((t) => t.door)!.door!.target as RoomId;
const floorOf = (id: RoomId) => walkableCells(layout, layout.rooms.find((r) => r.id === id)!);
const cells = floorOf(A);
const isFloor = (c: Cell) => cells.some((f) => f.x === c.x && f.y === c.y);
/** Two cells side by side, as far from the door as the floor goes. */
const door = doorSpot(layout, lab, B, cells)!;
const start = [...cells].filter((c) => isFloor({ x: c.x + 1, y: c.y })).sort((a, b) => Math.abs(b.x - door.x) + Math.abs(b.y - door.y) - Math.abs(a.x - door.x) - Math.abs(a.y - door.y))[0]!;
const at = (c: Cell): Spot => ({ kind: "cell", x: c.x, y: c.y });

let now = 0;
let frames: FrameRequestCallback[] = [];
beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
  vi.stubGlobal("cancelAnimationFrame", () => { frames = []; });
  vi.spyOn(performance, "now").mockImplementation(() => now);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const person = (id: string, you: string, over: Partial<Occupant>): Occupant => ({ id, name: id, isBot: false, character: "chun", you: id === you, statuses: [], ...over });
/** The pair as `you` sees them, with their spots. */
const pair = (you: string, pusher: Spot | undefined, terrence: Spot | undefined, tied = true) => [
  person("pusher", you, { ...(pusher && { spot: pusher }), ...(tied && { follows: "terrence" }) }),
  person("terrence", you, { ...(terrence && { spot: terrence }), ...(tied && { rooted: true }) }),
];
function view(first: Partial<Props>) {
  let props = {
    layout, room: A, onWalk: () => {}, occupants: [], nearby: {}, fogDepth: 1, corpses: [], drones: [], equipment: [], reachable: new Set(), brokenDoors: new Set(),
    selected: null, selectedDoor: null, actingOn: null, sentCount: 0, teleport: false, doorMoves: new Map(), onMove: () => {},
    onSelect: () => {}, onClear: () => {}, onDoorTap: () => {}, bubbles: new Map(), zoom: 1, onZoomStep: () => {}, pilgredRepaired: false, pace: "stopped", planet: null, turn: null,
    ...first,
  } as unknown as Props;
  const r = render(<LeavingIsoRoom {...props} />);
  return (over: Partial<Props>) => r.rerender(<LeavingIsoRoom {...(props = { ...props, ...over })} />);
}
/** Where someone is drawn, in pixels. */
const drawn = (id: string) => {
  const { at: walkers, offsetOf } = seen.walkers as ReturnType<typeof useWalkers>;
  const w = walkers.get(id);
  if (!w || !seen.ids.includes(id)) return undefined;
  const p = gridToPx(w.cell.x, w.cell.y), o = offsetOf(id);
  return { x: p.x + o.x, y: p.y + o.y };
};
const step = gridToPx(1, 0);
const CELL = Math.hypot(step.x, step.y);
/** Runs the walk to its end, listing for each frame the room shown and how many cells apart the two are drawn. */
function play() {
  const log: { room: string; apart: number | undefined }[] = [];
  const note = () => {
    const p = drawn("pusher"), t = drawn("terrence");
    log.push({ room: seen.room, apart: p && t && Math.hypot(p.x - t.x, p.y - t.y) / CELL });
  };
  note();
  for (let i = 0; i < 2000 && frames.length; i++) {
    now += 16;
    const due = frames;
    frames = [];
    act(() => { for (const f of due) f(now); });
    note();
  }
  expect(frames).toEqual([]);
  return log;
}
const together = (log: ReturnType<typeof play>, room: string) => {
  const apart = log.filter((l) => l.room === room).map((l) => l.apart).filter((a) => a !== undefined);
  expect(apart.length).toBeGreaterThan(5);
  // Cutting a corner, a cell apart along the walk is nearer on screen (0.45 at the least), but never on top of each other.
  expect(Math.min(...apart)).toBeGreaterThan(0.4);
  expect(Math.max(...apart)).toBeLessThan(1.6);
};
const fromA: Spot = { kind: "door", door: A };

describe("going through a door with a wheelchair", () => {
  for (const you of ["pusher", "terrence"]) {
    for (const tracker of [true, false]) {
      it(`walks both out and in on the ${you}'s screen${tracker ? "" : ", without Tracker"}`, () => {
        const update = view({ occupants: pair(you, at(start), at({ x: start.x + 1, y: start.y })) });
        play();
        const other = tracker ? fromA : undefined;
        update({ room: B, occupants: pair(you, you === "pusher" ? fromA : other, you === "terrence" ? fromA : other) });
        const log = play();
        together(log, A);
        together(log, B);
        expect(log.at(-1)!.room).toBe(B);
        expect(log.at(-1)!.apart).toBeCloseTo(1, 1);
      });
    }
  }

  it("walks both to the door while the move is under way, and tells the server", () => {
    const onWalk = vi.fn();
    const update = view({ onWalk, occupants: pair("pusher", at(start), at({ x: start.x + 1, y: start.y })) });
    play();
    update({ actingOn: { target: { kind: "door", to: B }, n: 1, share: true, party: "bring" } });
    together(play(), A);
    const p = gridToPx(door.x, door.y);
    expect(drawn("terrence")).toEqual(p);
    expect(onWalk).toHaveBeenCalledTimes(1);
    const [cell, , behind] = onWalk.mock.calls[0]!;
    expect(cell).toEqual(door);
    expect(drawn("pusher")).toEqual(gridToPx(behind.x, behind.y));
    // Then only the doorway is left to walk.
    update({ room: B, occupants: pair("pusher", fromA, fromA) });
    const log = play();
    expect(log.filter((l) => l.room === A).length).toBeLessThan(90);
    expect(log.at(-1)!.room).toBe(B);
  });

  it("walks the pusher behind, on the pushed person's screen, as the server hears of it", () => {
    const update = view({ occupants: pair("terrence", at(start), at({ x: start.x + 1, y: start.y })) });
    play();
    const beside = cells.find((c) => Math.abs(c.x - door.x) + Math.abs(c.y - door.y) === 1)!;
    update({ occupants: pair("terrence", at(beside), at(door)) });
    together(play(), A);
    expect(drawn("terrence")).toEqual(gridToPx(door.x, door.y));
  });

  it("shows no bar of the finished move while walking out, alone or not", () => {
    const busy = { bar: { since: 0, until: 1000 } };
    for (const people of [pair("pusher", at(start), at({ x: start.x + 1, y: start.y })), [person("pusher", "pusher", { spot: at(start) })]]) {
      const update = view({ occupants: people.map((o) => (o.you ? { ...o, busy } : o)) });
      play();
      expect(document.querySelectorAll(".action-bar")).toHaveLength(1);
      update({ room: B, occupants: people.map((o) => ({ ...o, spot: fromA })) });
      expect(seen.room).toBe(A);
      expect(document.querySelectorAll(".action-bar")).toHaveLength(0);
      play();
      cleanup();
    }
  });

  it("shows them going out and coming in together to someone else in the room", () => {
    const watcher = (id: RoomId) => person("me", "me", { spot: at(floorOf(id)[0]!) });
    const out = view({ occupants: [watcher(A), ...pair("me", at(start), at({ x: start.x + 1, y: start.y }))] });
    play();
    const moves = (m: DoorMove) => new Map([["pusher", m], ["terrence", m]]);
    out({ occupants: [watcher(A)], doorMoves: moves({ to: B }) });
    together(play(), A);
    expect(drawn("pusher")).toBeUndefined();
    cleanup();
    const into = view({ room: B, occupants: [watcher(B)] });
    play();
    into({ occupants: [watcher(B), ...pair("me", fromA, fromA)], doorMoves: moves({ from: A }) });
    const log = play();
    together(log, B);
    expect(log.at(-1)!.apart).toBeCloseTo(1, 1);
  });

  it("draws someone leaving alone walking to the door and through it", () => {
    const me = person("me", "me", { spot: at(cells[0]!) });
    const update = view({ occupants: [me, person("pusher", "me", { spot: at(start) })] });
    play();
    const from = drawn("pusher");
    update({ occupants: [me], doorMoves: new Map([["pusher", { to: B }]]) });
    expect(drawn("pusher")).toEqual(from);
    expect(play().length).toBeGreaterThan(20);
    expect(drawn("pusher")).toBeUndefined();
  });

  it("leaves someone behind when the move ended the push", () => {
    const update = view({ occupants: pair("terrence", at(start), at({ x: start.x + 1, y: start.y })) });
    play();
    const before = drawn("pusher");
    update({ room: B, occupants: pair("terrence", undefined, fromA, false).slice(1) });
    let left: ReturnType<typeof drawn>;
    for (let i = 0; i < 2000 && frames.length; i++) {
      if (seen.room === A) left = drawn("pusher");
      now += 16;
      const due = frames;
      frames = [];
      act(() => { for (const f of due) f(now); });
    }
    expect(seen.room).toBe(B);
    expect(left).toEqual(before);
  });

  it("gets you out even if you were lying down when you were wheeled away", () => {
    const bed = layout.rooms.flatMap((r) => placedEquipment(r).map((e) => ({ r, e }))).find(({ e }) => e.id.includes("BED"))!;
    const next = bed.r.tiles.find((t) => t.door)!.door!.target as RoomId;
    const from = bed.r.id as RoomId;
    const update = view({
      room: from,
      equipment: [{ id: bed.e.id, type: "BED", actions: [] }] as unknown as Props["equipment"],
      occupants: pair("terrence", at(floorOf(from)[0]!), undefined).map((o) => (o.you ? { ...o, lying: bed.e.id } : o)),
    });
    play();
    update({ room: next, equipment: [], occupants: pair("terrence", { kind: "door", door: from }, { kind: "door", door: from }) });
    play();
    expect(seen.room).toBe(next);
  });
});
