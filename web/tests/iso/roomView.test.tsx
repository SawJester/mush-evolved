// @vitest-environment jsdom
//
// What `RoomView` hands the room view while you walk out of a room, and that groups rebuilt with the same values redraw nothing (#856).

import { act, cleanup, render } from "@testing-library/react";
import type { EquipmentView, RoomId, RoomLayout, ShipLayout } from "@mush2/shared";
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
  return { props: undefined as unknown, scenes: [] as unknown[] };
});
vi.mock("../../src/iso/pixi/PixiScene.tsx", () => ({ default: ({ scene }: { scene: unknown }) => { seen.scenes.push(scene); return null; } }));
// The real component, keeping the props it last got.
vi.mock("../../src/iso/IsoRoom.tsx", async (original) => {
  const real = await original<typeof import("../../src/iso/IsoRoom.tsx")>();
  return { ...real, IsoRoom: (props: Parameters<typeof real.IsoRoom>[0]) => { seen.props = props; return <real.IsoRoom {...props} />; } };
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import type { IsoRoom } from "../../src/iso/IsoRoom.tsx";
import { RoomView } from "../../src/iso/RoomView.tsx";
import { doorSpot, walkableCells } from "../../src/iso/placement.ts";
import type { RoomViewProps } from "../../src/iso/roomViewProps.ts";
import type { Occupant } from "../../src/iso/scene.ts";
import { changed, quietRoom, type Changes } from "./roomView.ts";

const layout = { ...shipArt(), ...(JSON.parse(shipMapJson) as { rooms: RoomLayout[] }) } as ShipLayout;
const A = "LABORATORY" as RoomId;
const B = layout.rooms.find((r) => r.id === A)!.tiles.find((t) => t.door)!.door!.target as RoomId;
const got = () => seen.props as Parameters<typeof IsoRoom>[0];
const person = (id: string, over: Partial<Occupant> = {}): Occupant => ({ id, name: id, isBot: false, character: "chun", you: id === "me", statuses: [], ...over });

// Nobody gets anywhere: no frame ever runs, so the walk out lasts as long as the test.
beforeEach(() => {
  seen.scenes = [];
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function view(first: Changes) {
  let props = changed(quietRoom(layout, A), first);
  const r = render(<RoomView {...props} />);
  return (over: Changes = {}) => {
    props = changed(props, over);
    r.rerender(<RoomView {...props} />);
    return props;
  };
}

/** The room's values, all different for each `tag`. */
const roomOf = (id: RoomId, tag: string, on: boolean): RoomViewProps["room"] => ({
  id,
  occupants: [person("me", { spot: { kind: "cell", x: 0, y: 0 } }), person(tag)],
  nearby: { [B]: [person(`${tag}-near`)] },
  corpses: [{ id: `${tag}-corpse`, character: "chun" }] as unknown as RoomViewProps["room"]["corpses"],
  drones: [{ id: `${tag}-drone` }] as RoomViewProps["room"]["drones"],
  hostiles: [{ id: `${tag}-hostile`, kind: "intruder", cell: { x: 0, y: 0 }, statuses: ["guardian"] }],
  equipment: [{ id: `${tag}-equipment`, type: "BED", actions: [] }] as unknown as EquipmentView[],
  onFire: on,
  gas: on ? 1 : null,
  defaced: on,
  brokenDoors: new Set(on ? [B] : []),
  doorMoves: new Map(),
  bubbles: new Map(),
  flashes: new Map([[tag, 1]]),
});

describe("walking out of a room", () => {
  const before = roomOf(A, "old", true);
  const after = roomOf(B, "new", false);

  it("freezes the room as last seen, and keeps the rest live", () => {
    const update = view({ room: before, you: { reachable: new Set([B]) }, selection: { target: { kind: "player", id: "old" }, door: B } });
    const props = update({ room: after, you: { sentCount: 5 }, selection: { inventoryOpen: true }, ship: { pace: "ftl" }, camera: { zoom: 2 } });
    const { room, you, selection, ship, camera, leaving } = got();
    expect(leaving?.room).toBe(B);
    for (const k of ["id", "nearby", "corpses", "drones", "hostiles", "equipment", "onFire", "defaced", "brokenDoors"] as const) expect(room[k], k).toBe(before[k]);
    expect(room.occupants.map((o) => o.id)).toEqual(["me", "old"]);
    for (const k of ["gas", "doorMoves", "bubbles", "flashes"] as const) expect(room[k], k).toBe(after[k]);
    // Nothing to go through or selected; the rest of those groups, and the others, are live.
    expect(you).toEqual({ ...props.you, reachable: new Set() });
    expect(selection).toEqual({ target: null, door: null, inventoryOpen: true });
    expect(ship).toEqual(props.ship);
    expect(camera).toEqual(props.camera);
    // Later updates change only what is live.
    const flashes = new Map([["later", 1]]);
    update({ room: { flashes, onFire: true, corpses: [] } });
    expect(got().room.flashes).toBe(flashes);
    expect(got().room.corpses).toBe(before.corpses);
  });

  it("doesn't let the new room show through values the old one left out", () => {
    const { onFire: _, defaced: __, hostiles: ___, brokenDoors: ____, ...calm } = before;
    const start = quietRoom(layout, A);
    const { brokenDoors: _____, ...quiet } = start.room;
    const r = render(<RoomView {...start} room={{ ...quiet, ...calm }} />);
    r.rerender(<RoomView {...start} room={{ ...after, onFire: true, defaced: true, brokenDoors: new Set([A]) }} />);
    expect(got().leaving).not.toBeNull();
    expect(got().room.onFire).toBeUndefined();
    expect(got().room.defaced).toBeUndefined();
    expect(got().room.hostiles).toBeUndefined();
    expect(got().room.brokenDoors).toBeUndefined();
  });

  it("shows the new room's own hostiles and broken doors once you reach the doorway (#857)", () => {
    const update = view({ room: before });
    update({ room: after });
    expect(got().room.hostiles).toBe(before.hostiles);
    act(() => got().onLeft());
    expect(got().leaving).toBeNull();
    for (const k of ["id", "hostiles", "brokenDoors"] as const) expect(got().room[k], k).toBe(after[k]);
  });

  it("switches at once with the instant actions cheat, or on a snap", () => {
    for (const how of [{ you: { teleport: true } }, { snap: true }] satisfies Changes[]) {
      view(changed(quietRoom(layout, A), { room: before, ...how }))({ room: after });
      expect(got().room.id).toBe(B);
      expect(got().leaving).toBeNull();
      cleanup();
    }
  });
});

describe("groups rebuilt with the same values", () => {
  it("draw the same scene, in the room and while walking out", async () => {
    const update = view({ room: { occupants: [person("me")] } });
    await act(async () => { await vi.dynamicImportSettled(); });
    const redrawn = () => {
      const last = seen.scenes.at(-1);
      expect(last).toBeDefined();
      const n = seen.scenes.length;
      update();
      expect(seen.scenes.length).toBeGreaterThan(n);
      return seen.scenes.slice(n).some((s) => s !== last);
    };
    expect(redrawn()).toBe(false);
    update({ room: { id: B } });
    expect(got().leaving).not.toBeNull();
    expect(redrawn()).toBe(false);
  });
});

describe("snapping to the next room and back", () => {
  it("leaves you standing where the view says, not at the door between them (#713)", async () => {
    const lab = layout.rooms.find((r) => r.id === A)!;
    const cells = walkableCells(layout, lab);
    const door = doorSpot(layout, lab, B, cells)!;
    const stand = cells.find((c) => Math.abs(c.x - door.x) + Math.abs(c.y - door.y) > 2)!;
    const home = { id: A, occupants: [person("me", { spot: { kind: "cell", ...stand } })] };
    const update = view({ room: home });
    await act(async () => { await vi.dynamicImportSettled(); });
    const mine = () => {
      const { sprites } = seen.scenes.at(-1) as { sprites: readonly { you?: boolean; x: number; y: number }[] };
      return sprites.filter((s) => s.you).map(({ x, y }) => ({ x, y }));
    };
    const before = mine();
    expect(before).toHaveLength(1);
    update({ snap: true, room: { id: B, occupants: [person("bob")] } });
    update({ snap: false });
    expect(mine()).toEqual([]);
    update({ snap: true, room: home });
    expect(mine()).toEqual(before);
    update({ snap: false });
    expect(mine()).toEqual(before);
  });
});
