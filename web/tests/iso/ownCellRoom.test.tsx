// @vitest-environment jsdom
//
// The room view asks the server for a free cell, and for another when it is refused one (#799).

import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { placedEquipment, type EquipmentView, type RoomId, type RoomLayout, type ShipLayout, type Spot } from "@mush2/shared";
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
import { IsoRoom } from "../../src/iso/IsoRoom.tsx";
import { standSpots, terminalSpot, walkableCells } from "../../src/iso/placement.ts";
import type { Occupant } from "../../src/iso/scene.ts";

afterEach(cleanup);

type Props = ComponentProps<typeof IsoRoom>;
type Cell = { x: number; y: number };
const layout = { ...shipArt(), ...(JSON.parse(shipMapJson) as { rooms: RoomLayout[] }) } as ShipLayout;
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

function view(first: Partial<Props>) {
  const onWalk = vi.fn<NonNullable<Props["onWalk"]>>();
  const base: Props = {
    layout, room, onWalk, occupants: [person("me")], nearby: {}, fogDepth: 1, corpses: [], drones: [], equipment: [terminal], reachable: new Set(), brokenDoors: new Set(),
    selected: null, selectedDoor: null, actingOn: null, sentCount: 0, teleport: false, leavingTo: null, onLeft: () => {}, doorMoves: new Map(), onMove: () => {},
    onSelect: () => {}, onClear: () => {}, onDoorTap: () => {}, bubbles: new Map(), zoom: 1, onZoomStep: () => {}, pilgredRepaired: false, pace: "stopped", planet: null, turn: null,
  } as unknown as Props;
  let props = { ...base, ...first };
  const r = render(<IsoRoom {...props} />);
  return { onWalk, update: (over: Partial<Props>) => r.rerender(<IsoRoom {...(props = { ...props, ...over })} />), asked: () => onWalk.mock.calls.map(([c]) => ({ x: c.x, y: c.y })) };
}
const act = (n: number): Props["actingOn"] => ({ target: { kind: "equipment", id: equipment }, n, share: true, endsPush: false });

describe("walking to a cell of your own", () => {
  it("walks up to equipment on its best standing cell, or the next one when somebody is on it", () => {
    const alone = view({});
    alone.update({ actingOn: act(1) });
    expect(alone.asked()).toEqual([stands[0]]);
    cleanup();
    const shared = view({ occupants: [person("me"), person("bob", { spot: cell(stands[0]!) })] });
    shared.update({ actingOn: act(1) });
    expect(shared.asked()).toEqual([stands[1]]);
  });

  it("refused a cell, asks for another, never one refused before; the old refusal isn't answered twice", () => {
    const v = view({});
    v.update({ actingOn: act(1) });
    v.update({ refusedWalk: { ...stands[0]!, n: 1 } });
    v.update({ refusedWalk: { ...stands[1]!, n: 2 } });
    const asked = v.asked();
    expect(asked).toHaveLength(3);
    expect(new Set(asked.map((c) => `${c.x},${c.y}`)).size).toBe(3);
    v.update({ sentCount: 1 });
    expect(v.asked()).toHaveLength(3);
    // The answer to a walk since replaced by another.
    v.update({ refusedWalk: { ...stands[0]!, n: 3 } });
    expect(v.asked()).toHaveLength(3);
  });

  it("asks to share once every cell has been refused", () => {
    const v = view({});
    v.update({ actingOn: act(1) });
    for (let n = 1; n <= cells.length; n++) v.update({ refusedWalk: { ...v.asked().at(-1)!, n } });
    expect(v.onWalk.mock.calls.at(-1)![4]).toBe(true);
    expect(v.onWalk.mock.calls.slice(0, -1).every((c) => !c[4])).toBe(true);
    expect(v.asked()).toHaveLength(cells.length + 1);
  });

  it("closing a terminal stands you on a free cell", () => {
    const spot: Spot = { kind: "occupancy", equipment, chair: 0 };
    const v = view({ atTerminal: true, occupants: [person("me", { spot }), person("bob", { spot: cell(stands[0]!) })] });
    expect(v.asked()).toEqual([]);
    v.update({ atTerminal: false });
    expect(v.asked()).toHaveLength(1);
    expect(v.asked()[0]).toEqual(stands[1]);
    expect(v.asked()[0]).not.toEqual(chair);
  });
});

describe("clicking a turret's chair", () => {
  const turretRoom = layout.rooms.find((r) => r.id === "LASER_TURRET_A_0")!;
  const turret = placedEquipment(turretRoom).find((e) => e.type === "TURRET_COMMAND")!;
  const seat = turret.chairs![0]!;
  const gun = { id: turret.id, type: "TURRET_COMMAND", actions: [] } as unknown as EquipmentView;
  /** Clicks all over the room, and says which turrets were accessed and whether you sat on the chair. */
  const clickAround = (can: boolean, over: Partial<Props> = {}) => {
    const onSitAtTurret = vi.fn(() => can);
    const v = view({ room: turretRoom.id as RoomId, equipment: [gun], onSitAtTurret, ...over });
    const viewport = document.querySelector(".iso-viewport")!;
    for (let clientX = -400; clientX <= 400; clientX += 8) for (let clientY = -400; clientY <= 400; clientY += 8) fireEvent.click(viewport, { clientX, clientY });
    return { ids: new Set(onSitAtTurret.mock.calls.flat()), sat: v.onWalk.mock.calls.some(([c, sitting]) => sitting && c.x === seat.x && c.y === seat.y) };
  };

  it("accesses the turret instead of just sitting", () => {
    expect(clickAround(true)).toEqual({ ids: new Set([turret.id]), sat: false });
  });

  it("just sits when the turret can't be accessed", () => {
    expect(clickAround(false)).toEqual({ ids: new Set([turret.id]), sat: true });
  });

  it("does nothing while you can't walk", () => {
    expect(clickAround(true, { occupants: [person("me", { statuses: ["accommodated"] })] })).toEqual({ ids: new Set(), sat: false });
  });
});
