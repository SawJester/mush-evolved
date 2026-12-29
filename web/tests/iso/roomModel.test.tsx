// @vitest-environment jsdom
//
// What the room view is given of a view (#842): the room on screen and the rest of the ship, as plain data.

import { renderHook } from "@testing-library/react";
import { applyAction, CAMERA_EQUIPMENT, cameraEquipmentId, CORPSE_ITEM, SUPPORT_DRONE_ITEM, viewFor, type GameState, type PlayerView, type RoomId } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import { loadGameLocale } from "../../src/i18n/index.ts";
import { sampleState } from "../../src/designKit/sampleView.ts";
import { roomModel } from "../../src/iso/roomModel.ts";
import { useRoomModel } from "../../src/iso/useRoomModel.ts";
import { shareUnchanged } from "../../src/shareView.ts";
await loadGameLocale();

const HOME: RoomId = "LABORATORY";
const AWAY: RoomId = "REFECTORY";
const ELSEWHERE: RoomId = "NEXUS_ROOM";
const names = { character: (c: string) => `name of ${c}`, action: (a: string) => `label of ${a}` } as Parameters<typeof roomModel>[2];
const model = (view: PlayerView, observer = false) => roomModel(view, observer, names);

/** You (p0) and p1 at HOME, p2 at AWAY, everyone else elsewhere; a camera in HOME and AWAY. */
function ship(): GameState {
  const s = structuredClone(sampleState());
  for (const p of s.players) p.room = p.id === "p0" || p.id === "p1" ? HOME : p.id === "p2" ? AWAY : ELSEWHERE;
  const me = s.players.find((p) => p.id === "p0")!;
  me.skills = ["watchman"];
  me.statuses = [];
  delete me.current;
  s.fires = [];
  for (const room of [HOME, AWAY]) s.equipment[room] = [...(s.equipment[room] ?? []).filter((e) => e.type !== CAMERA_EQUIPMENT), { id: cameraEquipmentId(room), type: CAMERA_EQUIPMENT }];
  return s;
}
const mine = (changes: Partial<PlayerView> = {}): PlayerView => ({ ...viewFor(ship(), "p0"), ...changes });
const watching = (): PlayerView => {
  const r = applyAction(ship(), "p0", { type: "watch", room: AWAY });
  if (!r.ok) throw new Error(r.error);
  return viewFor(r.state, "p0");
};
/** The view with a change to one of the other players. */
const withPlayer = (view: PlayerView, id: string, change: object): PlayerView => ({ ...view, players: view.players.map((p) => (p.id === id ? { ...p, ...change } : p)) });
const ids = (people: readonly { id: string }[] | undefined) => people?.map((p) => p.id);

describe("roomModel: people", () => {
  it("has you and whoever is alive in your room, by id", () => {
    const { room } = model(mine());
    expect(room.id).toBe(HOME);
    expect(room.occupants.map((o) => [o.id, o.you])).toEqual([["p0", true], ["p1", false]]);
    expect(ids(model(withPlayer(mine(), "p1", { alive: false })).room.occupants)).toEqual(["p0"]);
  });

  it("places others only in the rooms the view gives for them", () => {
    const view = mine();
    expect(ids(model(withPlayer(view, "p2", { room: AWAY })).room.nearby[AWAY])).toEqual(["p2"]);
    const hidden = { ...view, players: view.players.map(({ room, ...p }) => (room === HOME ? { ...p, room } : p)) };
    expect(model(hidden).room.nearby).toEqual({});
  });

  it("labels your own action's bar, and nobody else's", () => {
    const view = withPlayer(mine(), "p1", { busy: { since: 1, until: 2 } });
    const current = { action: { type: "search" as const }, since: 3, until: 4 };
    const [you, other] = model({ ...view, you: { ...view.you, current } as PlayerView["you"] }).room.occupants;
    expect(you!.busy).toEqual({ bar: current, label: "label of search" });
    expect(other!.busy).toEqual({ bar: { since: 1, until: 2 } });
  });

  it("has whoever pushes a wheelchair follow the person in it, who can't walk off", () => {
    const [you, other] = model(withPlayer(mine(), "p1", { pushedBy: "p0" })).room.occupants;
    expect(you).toMatchObject({ follows: "p1" });
    expect(you).not.toHaveProperty("rooted");
    expect(other).toMatchObject({ rooted: true });
    expect(other).not.toHaveProperty("follows");
  });

  it("never draws an observer's placeholder self", () => {
    const { room } = model(mine(), true);
    expect(ids(room.occupants)).toEqual(["p1"]);
    expect(room.occupants.some((o) => o.you)).toBe(false);
  });
});

describe("roomModel: things", () => {
  it("tells bodies and drones on the floor from other items, and whose body it is", () => {
    const roomItems = [
      { id: "body", type: CORPSE_ITEM, of: "p2", cell: { x: 1, y: 2 } },
      { id: "drone", type: SUPPORT_DRONE_ITEM },
      { id: "other", type: "cooked_ration" },
    ] as unknown as PlayerView["roomItems"];
    const view = mine({ roomItems });
    const { room } = model(view);
    expect(room.corpses).toEqual([{ id: "body", character: view.players.find((p) => p.id === "p2")!.character, of: "p2", cell: { x: 1, y: 2 } }]);
    expect(room.drones).toEqual([{ id: "drone" }]);
  });

  it("lists the broken doors, the reported broken equipment and the reported fires", () => {
    const view = mine();
    const [first] = view.doors;
    const { room, ship } = model({
      ...view,
      doors: view.doors.map((d) => ({ ...d, broken: d === first })),
      alerts: { ...view.alerts, reports: [{ kind: "equipment", id: "x", room: AWAY, equipment: "MYCOSCAN" }] as unknown as PlayerView["alerts"]["reports"] },
      burningRooms: [AWAY],
    });
    expect(room.brokenDoors).toEqual(new Set([first!.to]));
    expect(ship.reportedBroken).toEqual(new Set(["x"]));
    expect(ship.burningRooms).toEqual(new Set([AWAY]));
  });

  it("shows no planet once the ship is launched", () => {
    const view = mine();
    const orbiting = { ...view, launched: null, navigation: { ...view.navigation, orbiting: true, traveling: false, orbitPicture: 2 } } as PlayerView;
    expect(model(orbiting).ship).toMatchObject({ pace: "orbiting", planet: expect.any(String) });
    expect(model({ ...orbiting, launched: 1 } as unknown as PlayerView).ship).toMatchObject({ pace: "ftl", planet: null });
  });
});

describe("roomModel: watching a camera", () => {
  it("has the watched room and its contents, without you, who are elsewhere", () => {
    const view = watching();
    const { room } = model(view);
    expect(room.id).toBe(AWAY);
    expect(ids(room.occupants)).toEqual(["p2"]);
    expect(room.equipment).toBe(view.watching!.roomEquipment);
    expect(room.brokenDoors).toEqual(new Set(view.watching!.doors.filter((d) => d.broken).map((d) => d.to)));
  });
});

describe("useRoomModel", () => {
  const drawn = (view: PlayerView) => renderHook(({ view }) => useRoomModel(view, false), { initialProps: { view } });

  it("keeps the whole model through an update that doesn't change the room", () => {
    const view = mine({ burningRooms: [AWAY] });
    const { result, rerender } = drawn(view);
    const before = result.current;
    // Every object new, as from the server, and a change the room view doesn't draw.
    rerender({ view: { ...structuredClone(view), cycleOfDay: view.cycleOfDay + 1 } });
    expect(result.current).toBe(before);
  });

  it("changes only the parts an update changes", () => {
    const view = mine({ burningRooms: [AWAY] });
    const { result, rerender } = drawn(view);
    const before = result.current;
    rerender({ view: { ...structuredClone(view), burningRooms: [ELSEWHERE] } });
    expect(result.current.room).toBe(before.room);
    expect(result.current.ship.burningRooms).toEqual(new Set([ELSEWHERE]));
    expect(result.current.ship.reportedBroken).toBe(before.ship.reportedBroken);
  });
});

describe("shareUnchanged: sets", () => {
  it("keeps the previous set only when it holds the same", () => {
    const prev = new Set(["a", "b"]);
    expect(shareUnchanged(prev, new Set(["a", "b"]))).toBe(prev);
    for (const other of [["a"], ["a", "c"], ["a", "b", "c"]]) expect(shareUnchanged(prev, new Set(other))).toEqual(new Set(other));
  });
});
