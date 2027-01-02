// @vitest-environment jsdom
//
// The room view asks the server for a free cell, and for another when it is refused one (#799).

import { cleanup, fireEvent, render } from "@testing-library/react";
import { applyAction, createGame, EQUIPMENT_TYPES, placedEquipment, resolveConfig, type EquipmentView, type RoomId, type RoomLayout, type ShipLayout, type Spot } from "@mush2/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import shipMapJson from "../../../Mush/derived/ship-map.json?raw";
import { shipArt } from "./shipArt.ts";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
vi.mock("../../src/iso/pixi/PixiScene.tsx", () => ({ default: () => null, PixiScene: () => null }));

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { isLockerSlice, withoutBuiltOnly } from "../../src/iso/equipmentTiles.ts";
import { shelfSpots } from "../../src/iso/shelf.ts";
import { IsoRoom } from "../../src/iso/IsoRoom.tsx";
import { standSpots, terminalSpot, walkableCells, walkPath } from "../../src/iso/placement.ts";
import type { RoomViewProps } from "../../src/iso/roomViewProps.ts";
import type { Occupant } from "../../src/iso/scene.ts";
import { changed, quietRoom, type Changes } from "./roomView.ts";

afterEach(cleanup);

type Cell = { x: number; y: number };
const layout = withoutBuiltOnly({ ...shipArt(), ...(JSON.parse(shipMapJson) as { rooms: RoomLayout[] }) } as ShipLayout);
const room = "LABORATORY" as RoomId;
const equipment = "LABORATORY:RESEARCH_LAB";
const lab = layout.rooms.find((r) => r.id === room)!;
const cells = walkableCells(layout, lab);
const chair = terminalSpot(layout, lab, equipment, 0, cells)!.cell;
const tile = placedEquipment(lab).find((e) => e.id === equipment)!.tile;
const stands = standSpots(layout, lab, tile, cells);
const cell = (c: Cell): Spot => ({ kind: "cell", x: c.x, y: c.y });
const person = (id: string, over: Partial<Occupant> = {}): Occupant => ({ id, name: id, isBot: false, character: "chun", you: id === "me", statuses: [], ...over });
const terminal = { id: equipment, type: "RESEARCH_LAB", actions: [] } as unknown as EquipmentView;

function view(first: Changes) {
  const onWalk = vi.fn<NonNullable<RoomViewProps["on"]["walk"]>>();
  let props = changed(changed(quietRoom(layout, room), { room: { occupants: [person("me")], equipment: [terminal] }, on: { walk: onWalk } }), first);
  const r = render(<IsoRoom {...props} leaving={null} onLeft={() => {}} />);
  return { onWalk, update: (over: Changes) => r.rerender(<IsoRoom {...(props = changed(props, over))} leaving={null} onLeft={() => {}} />), asked: () => onWalk.mock.calls.map(([c]) => ({ x: c.x, y: c.y })) };
}
const act = (n: number): RoomViewProps["you"]["actingOn"] => ({ target: { kind: "equipment", id: equipment }, n, share: true, party: "stay" });

describe("walking to a cell of your own", () => {
  it("walks up to equipment on its best standing cell, or the next one when somebody is on it", () => {
    const alone = view({});
    alone.update({ you: { actingOn: act(1) } });
    expect(alone.asked()).toEqual([stands[0]]);
    cleanup();
    const shared = view({ room: { occupants: [person("me"), person("bob", { spot: cell(stands[0]!) })] } });
    shared.update({ you: { actingOn: act(1) } });
    expect(shared.asked()).toEqual([stands[1]]);
  });

  it("refused a cell, asks for another, never one refused before; the old refusal isn't answered twice", () => {
    const v = view({});
    v.update({ you: { actingOn: act(1) } });
    v.update({ you: { refusedWalk: { ...stands[0]!, n: 1 } } });
    v.update({ you: { refusedWalk: { ...stands[1]!, n: 2 } } });
    const asked = v.asked();
    expect(asked).toHaveLength(3);
    expect(new Set(asked.map((c) => `${c.x},${c.y}`)).size).toBe(3);
    v.update({ you: { sentCount: 1 } });
    expect(v.asked()).toHaveLength(3);
    // The answer to a walk since replaced by another.
    v.update({ you: { refusedWalk: { ...stands[0]!, n: 3 } } });
    expect(v.asked()).toHaveLength(3);
  });

  it("asks to share once every cell has been refused", () => {
    const v = view({});
    v.update({ you: { actingOn: act(1) } });
    for (let n = 1; n <= cells.length; n++) v.update({ you: { refusedWalk: { ...v.asked().at(-1)!, n } } });
    expect(v.onWalk.mock.calls.at(-1)![4]).toBe(true);
    expect(v.onWalk.mock.calls.slice(0, -1).every((c) => !c[4])).toBe(true);
    expect(v.asked()).toHaveLength(cells.length + 1);
  });

  it("closing a terminal stands you on a free cell", () => {
    const spot: Spot = { kind: "occupancy", equipment, chair: 0 };
    const v = view({ you: { atTerminal: true }, room: { occupants: [person("me", { spot }), person("bob", { spot: cell(stands[0]!) })] } });
    expect(v.asked()).toEqual([]);
    v.update({ you: { atTerminal: false } });
    expect(v.asked()).toHaveLength(1);
    expect(v.asked()[0]).toEqual(stands[1]);
    expect(v.asked()[0]).not.toEqual(chair);
  });

  it("the server taking you from a terminal leaves you just as closing its window does, so nobody can tell them apart (#861)", () => {
    const seats = (["chun", "jin_su", "raluca", "frieda"] as const).map((character, i) => ({ id: `p${i}`, name: `p${i}`, isBot: false, character }));
    const compared = { seated: 0, standing: 0 };
    for (const r of layout.rooms) {
      for (const t of placedEquipment(r)) {
        if (!EQUIPMENT_TYPES[t.type]?.terminal || !standSpots(layout, r, t.tile, walkableCells(layout, r)).length) continue;
        for (const [chair, crowded] of [[0, false], [0, true], [undefined, false], [undefined, true]] as const) {
          if (chair !== undefined && !t.chairs?.length) continue;
          const s = createGame(seats, resolveConfig(), 1);
          const id = r.id as RoomId;
          const [me, bob] = s.players;
          for (const p of s.players) p.room = "NEXUS_ROOM" as RoomId;
          me!.room = bob!.room = id;
          me!.skills = ["watchman"];
          for (const at of [id, "REFECTORY" as RoomId]) (s.equipment[at] ??= []).push({ id: `${at}:CAMERA`, type: "CAMERA" });
          const stands = standSpots(layout, r, t.tile, walkableCells(layout, r));
          if (crowded) bob!.spot = cell(stands[0]!);
          const seated: Spot = { kind: "occupancy", equipment: t.id, ...(chair !== undefined && { chair }) };
          me!.spot = seated;
          const watched = applyAction(s, "p0", { type: "watch", room: "REFECTORY" });
          if (!watched.ok) throw new Error(`${t.id}: ${watched.error}`);
          const v = view({
            you: { atTerminal: true },
            room: { id, occupants: [person("me", { spot: seated }), ...(crowded ? [person("bob", { spot: bob!.spot! })] : [])], equipment: [{ id: t.id, type: t.type, actions: [] } as unknown as EquipmentView] },
          });
          v.update({ you: { atTerminal: false } });
          const [to, , , facing] = v.onWalk.mock.calls[0]!;
          expect(watched.state.players[0]!.spot, `${t.id}${crowded ? " crowded" : ""}${chair === undefined ? " standing" : ""}`).toStrictEqual({ kind: "cell", x: to.x, y: to.y, ...(facing && { facing }) });
          compared[chair === undefined ? "standing" : "seated"]++;
          cleanup();
        }
      }
    }
    expect(compared.seated).toBeGreaterThanOrEqual(20);
    expect(compared.standing).toBeGreaterThanOrEqual(20);
  });

  it("taken from a terminal by the server, sends no walk, and none when its window then closes (#861)", () => {
    const seated: Spot = { kind: "occupancy", equipment, chair: 0 };
    const v = view({ you: { atTerminal: true }, room: { occupants: [person("me", { spot: seated })] } });
    v.update({ room: { occupants: [person("me", { spot: cell(stands[1]!) })] } });
    v.update({ you: { atTerminal: false } });
    expect(v.asked()).toEqual([]);
    // Seated again from another tab, where the window is: this one leaves you there.
    v.update({ room: { occupants: [person("me", { spot: seated })] } });
    expect(v.asked()).toEqual([]);
  });

  it("goes from one terminal to another opened in another tab without a walk, and closing that one sends one", () => {
    const at = (id: string): Spot => ({ kind: "occupancy", equipment: id, chair: 0 });
    const other = placedEquipment(lab).find((e) => e.id !== equipment && standSpots(layout, lab, e.tile, cells).length)!;
    const v = view({ you: { atTerminal: true }, room: { occupants: [person("me", { spot: at(equipment) })] } });
    v.update({ room: { occupants: [person("me", { spot: { kind: "occupancy", equipment: other.id } })] } });
    expect(v.asked()).toEqual([]);
    v.update({ you: { atTerminal: false } });
    expect(v.asked()).toHaveLength(1);
  });

  it("walks for a request once, however often it is taken away and given back, and for a newer one", () => {
    const v = view({});
    v.update({ you: { actingOn: act(1) } });
    v.update({ you: { actingOn: null } });
    v.update({ you: { actingOn: act(1) } });
    expect(v.asked()).toHaveLength(1);
    v.update({ you: { actingOn: null } });
    v.update({ you: { actingOn: act(2) } });
    expect(v.asked()).toHaveLength(2);
  });
});

describe("the shelf, for an item taken or dropped", () => {
  const atShelf = (n: number): RoomViewProps["you"]["actingOn"] => ({ target: { kind: "shelf" }, n, share: true, party: "stay" });
  const start = cells[0]!;
  const me = person("me", { spot: cell(start) });
  const places = shelfSpots(layout, lab, cells, start);

  it("walks up to its nearest place, or the next nearest when somebody is on it, where roommates see it", () => {
    const alone = view({ room: { occupants: [me] } });
    alone.update({ you: { actingOn: atShelf(1) } });
    expect(alone.asked()).toEqual([places[0]]);
    cleanup();
    const shared = view({ room: { occupants: [me, person("bob", { spot: cell(places[0]!) })] } });
    shared.update({ you: { actingOn: atShelf(1) } });
    expect(shared.asked()).toEqual([places[1]]);
  });

  it("walks nowhere while pushing a wheelchair", () => {
    const v = view({ room: { occupants: [person("me", { follows: "bob" }), person("bob")] } });
    v.update({ you: { actingOn: atShelf(1) } });
    expect(v.asked()).toEqual([]);
  });

  it("is the nearest place on any side of any shelf, from every cell of every room", () => {
    for (const r of layout.rooms) {
      const floor = walkableCells(layout, r);
      const all = r.tiles.flatMap((t, i) => (t.kind === "entity" && isLockerSlice(layout, t.slice) ? standSpots(layout, r, i, floor) : []));
      if (all.length === 0) {
        expect(shelfSpots(layout, r, floor, floor[0] ?? { x: 0, y: 0 }), r.id).toEqual([]);
        continue;
      }
      for (const from of floor) {
        const steps = (c: Cell) => walkPath(floor, from, c)?.length ?? Infinity;
        const [to] = shelfSpots(layout, r, floor, from);
        expect(steps(to!), r.id).toBe(Math.min(...all.map(steps)));
        const alreadyThere = all.some((c) => c.x === from.x && c.y === from.y);
        if (alreadyThere) expect({ x: to!.x, y: to!.y }, r.id).toEqual({ x: from.x, y: from.y });
      }
    }
  });
});

describe("bodies, drones and hostile NPCs on the floor (#800)", () => {
  const all: Changes["room"] = {
    corpses: [{ id: "body", character: "chun", cell: stands[0]! }],
    drones: [{ id: "drone", cell: stands[1]! }],
    hostiles: [{ id: "hostile:1", kind: "pirate", cell: stands[2]! }],
  };

  it("walks up to equipment on a cell no drone or hostile has, standing on a body if need be", () => {
    const v = view({ room: all });
    v.update({ you: { actingOn: act(1) } });
    expect(v.asked()).toEqual([stands[0]]);
    cleanup();
    const swapped = view({ room: { ...all, corpses: [], drones: [{ id: "drone", cell: stands[0]! }] } });
    swapped.update({ you: { actingOn: act(1) } });
    expect(swapped.asked()).toEqual([stands[1]]);
  });

  it("walks up beside the one acted on, where the server says it is", () => {
    const v = view({ room: all });
    v.update({ you: { actingOn: { target: { kind: "hostile", id: "hostile:1" }, n: 1, share: true, party: "stay" } } });
    const [to] = v.asked();
    expect(v.asked()).toHaveLength(1);
    expect(Math.abs(to!.x - stands[2]!.x) + Math.abs(to!.y - stands[2]!.y)).toBeLessThanOrEqual(3);
    for (const taken of stands.slice(0, 3)) expect(to).not.toEqual(taken);
  });
});

// The Com center's chair is left out: with no images here, sprites take clicks as solid boxes and its console covers it.
// `terminalOfChair`'s tests have it.
describe.each([
  ["LASER_TURRET_A_0", ["TURRET_COMMAND"]],
  ["COMMAND_CENTER", ["ASTRO_MODULE", "PILOT_MODULE"]],
  ["LABORATORY", ["RESEARCH_LAB"]],
])("clicking the terminals' chairs in %s", (roomId, types) => {
  const room = layout.rooms.find((r) => r.id === roomId)!;
  const terminals = placedEquipment(room).filter((e) => types.includes(e.type));
  const ids = new Set(terminals.map((e) => e.id));
  const seats = terminals.map((e) => e.chairs![0]!);
  const shown = terminals.map((e) => ({ id: e.id, type: e.type, actions: [] }) as unknown as EquipmentView);
  /** Clicks all over the room, and says which terminals were accessed and how many of their chairs you sat on. */
  const clickAround = (can: boolean, over: Changes["room"] = {}) => {
    const onSitAtTerminal = vi.fn(() => can);
    const v = view({ room: { id: room.id as RoomId, equipment: shown, ...over }, on: { sitAtTerminal: onSitAtTerminal } });
    const viewport = document.querySelector(".iso-viewport")!;
    for (let clientX = -400; clientX <= 400; clientX += 8) for (let clientY = -400; clientY <= 400; clientY += 8) fireEvent.click(viewport, { clientX, clientY });
    const satOn = (seat: { x: number; y: number }) => v.onWalk.mock.calls.some(([c, sitting]) => sitting && c.x === seat.x && c.y === seat.y);
    return { ids: new Set(onSitAtTerminal.mock.calls.flat()), sat: seats.filter(satOn).length };
  };

  it("accesses the terminal instead of just sitting", () => {
    expect(clickAround(true)).toEqual({ ids, sat: 0 });
  });

  it("just sits when the terminal can't be accessed", () => {
    expect(clickAround(false)).toEqual({ ids, sat: seats.length });
  });

  it("does nothing while you can't walk", () => {
    expect(clickAround(true, { occupants: [person("me", { rooted: true })] })).toEqual({ ids: new Set(), sat: 0 });
  });
});
