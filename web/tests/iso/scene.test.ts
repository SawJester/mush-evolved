import { describe, expect, it } from "vitest";
import type { RoomId, ShipArt, ShipLayout, SliceInfo } from "@mush2/shared";
import { shipArt } from "./shipArt.ts";
import { roomLooks } from "../../src/iso/IsoRoom.tsx";
import type { PlacedSprite } from "../../src/iso/placement.ts";
import { animFrame, animStep, describeScene, doorAnim, doorOpenMs, frameAt, imageOf, PACE_SPEED, shipPace, type Occupant, type SceneInput } from "../../src/iso/scene.ts";
import { HUMAN_TANK_FULL_SLICE } from "../../src/iso/shipLayout.ts";
import type { Walker } from "../../src/iso/useWalkers.ts";

const HERE = "bridge" as RoomId;
const NEXT = "front_corridor" as RoomId;

/** Like DOOR_L in tiles.xml: opens over frames 0-9, shuts over 12-23 and back to 0. */
const DOOR = {
  flags: ["door"],
  anims: [
    { frames: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], rhythm: [1, 3, 2, 2, 1, 1, 1, 1, 1, 2, 2, 20], auto: false },
    { frames: [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0], rhythm: [3, 3, 2, 2, 2, 2, 3, 3, 2, 2, 3, 3, 1], auto: false },
  ],
} as unknown as SliceInfo;
const FRONT_DOOR = { flags: ["door"], anims: [{ frames: [0, 1, 2, 3, 4], rhythm: [5, 5, 5, 5, 5], auto: true }] } as unknown as SliceInfo;

/** Like the engine room's reactors: frames run down a column, looping on their own. */
const REACTOR = { framesX: 1, anims: [{ frames: [0, 1, 2], rhythm: [2, 2, 2], auto: true }] } as unknown as SliceInfo;
/** PILGRED's core: a still orb, and its animated look, elsewhere on another sheet. */
const CORE = { sheet: "S", x: 768, y: 1656, framesX: 1, anims: [] } as unknown as SliceInfo;
const CORE_UPGRADE = { sheet: "T", x: 0, y: 1656, width: 128, height: 110, framesX: 6, anims: [{ frames: [0, 1, 2, 3, 4, 5], rhythm: [3, 3, 3, 3, 3, 3], auto: true }] } as unknown as SliceInfo;
const TANK = { sheet: "MidFill2", x: 0, y: 1082, width: 42, height: 62, framesX: 9, anims: [{ frames: [0, 1, 2, 3, 4, 5, 6, 7, 8], rhythm: [12, 12, 12, 12, 12, 12, 12, 12, 12], auto: true }] } as unknown as SliceInfo;
const TANK_FULL = { sheet: "MidFill2", x: 0, y: 1145, width: 42, height: 62, framesX: 9, anims: [{ frames: [0, 1, 2, 3, 4, 5, 6, 7, 8], rhythm: [12, 12, 12, 12, 12, 12, 12, 12, 12], auto: true }] } as unknown as SliceInfo;
const SERVER = { sheet: "MidFill2", x: 0, y: 858, width: 30, height: 60, framesX: 2, anims: [] } as unknown as SliceInfo;
const SERVER_ACTIVE = { sheet: "MidFill2", x: 64, y: 858, width: 30, height: 61, framesX: 2, anims: [{ frames: [0, 1], rhythm: [10, 10], auto: true }] } as unknown as SliceInfo;
/** The support drone: frame 0 of `base_drone` in fx.png, the drone over its shadow. */
const DRONE = { sheet: "F", x: 0, y: 120, width: 32, height: 56, framesX: 2, anims: [] } as unknown as SliceInfo;

const layout = {
  roomSize: 32,
  sheets: {},
  slices: { camera: { anims: [{ frames: [0, 1, 2, 1] }] }, door: DOOR, rotational_reactor: REACTOR, core_pilgred: CORE, core_pilgred_upgrade: CORE_UPGRADE, human_tank: TANK, human_tank_full: TANK_FULL, server: SERVER, server_active: SERVER_ACTIVE, base_drone: DRONE, poster: { flags: ["decal"] }, chair: { flags: ["chair"] } },
  rooms: [],
  autoBind: {},
} as unknown as ShipLayout;

const placed = (over: Partial<PlacedSprite>): PlacedSprite => ({
  key: "t0",
  room: HERE,
  kind: "ground",
  cell: { x: 0, y: 0 },
  left: 0,
  top: 0,
  width: 32,
  height: 16,
  order: 0,
  slice: "floor",
  sheet: "S",
  sx: 0,
  sy: 0,
  flipX: false,
  flipY: false,
  ...over,
});

const person = (id: string, over: Partial<Occupant> = {}): Occupant => ({ id, name: id, isBot: false, character: "kuanti", you: false, statuses: [], ...over });
const actor = (id: string, over: Partial<PlacedSprite> = {}) => placed({ key: `a:${id}`, kind: "actor", width: 32, height: 48, ...over });
const walker = (over: Partial<Walker> = {}): Walker => ({ cell: { x: 0, y: 0 }, facing: { strip: "face", flip: false }, moving: false, arriving: false, ...over });

function scene(placedSprites: PlacedSprite[], over: Partial<SceneInput> = {}) {
  return describeScene({
    layout,
    room: HERE,
    placed: placedSprites,
    box: { minX: -100, minY: -50, width: 400, height: 300 },
    people: new Map(),
    walkers: new Map(),
    beds: new Map(),
    seats: new Map(),
    corpses: [],
    equipment: new Map(),
    reachable: new Set([NEXT]),
    selected: null,
    selectedDoor: null,
    hoverKey: null,
    ownCells: new Set(),
    doors: new Map(),
    ...over,
  });
}
const only = (s: ReturnType<typeof scene>) => s.sprites[0]!;

describe("describeScene", () => {
  it("places sprites relative to the scene box, in paint order", () => {
    const s = scene([placed({ key: "t1", left: -100, top: -50 }), placed({ key: "t2", left: 20, top: 10 })]);
    expect(s.sprites.map((p) => [p.key, p.x, p.y])).toEqual([["t1", 0, 0], ["t2", 120, 60]]);
    expect([s.width, s.height]).toEqual([400, 300]);
  });

  it("has no fire when the room isn't burning", () => {
    expect(scene([placed({ kind: "ground" })]).fire).toEqual([]);
  });

  it("puts each burning cell at its centre, before the first sprite at or past its slot", () => {
    const g = placed({ key: "t0", kind: "ground", order: 0 });
    const table = placed({ key: "t1", kind: "entity", order: 1 });
    // t2 (order 2) was left out of the scene, as IsoRoom does with cameras: a slot there goes before t3.
    const person = placed({ key: "a:p", kind: "actor", order: 3 });
    const s = scene([g, table, person], {
      fireSlots: [
        { cell: { x: 0, y: 0 }, order: 1 },
        { cell: { x: 1, y: 0 }, order: 2 },
        { cell: { x: 2, y: 0 }, order: 4 },
      ],
    });
    expect(s.fire).toEqual([
      { cell: { x: 0, y: 0 }, x: 100, y: 58, at: 1 },
      { cell: { x: 1, y: 0 }, x: 116, y: 66, at: 2 },
      { cell: { x: 2, y: 0 }, x: 132, y: 74, at: 3 },
    ]);
  });

  it("fogs other rooms, lifting a selected or hovered reachable room", () => {
    const tile = placed({ room: NEXT });
    expect(only(scene([tile])).effect).toBe("fogged");
    expect(only(scene([tile], { selectedDoor: NEXT })).effect).toBe("foggedLifted");
    expect(only(scene([tile], { hoverKey: `n:${NEXT}` })).effect).toBe("foggedLifted");
    expect(only(scene([tile], { hoverKey: `n:${NEXT}`, reachable: new Set() })).effect).toBe("fogged");
  });

  it("keeps a neighbour's door back here and its walls beside this floor lit", () => {
    expect(only(scene([placed({ room: NEXT, kind: "door", door: { target: HERE } })])).effect).toBeUndefined();
    const wall = placed({ room: NEXT, kind: "wall", cell: { x: 3, y: 4 } });
    expect(only(scene([wall], { ownCells: new Set(["3,4"]) })).effect).toBeUndefined();
    expect(only(scene([wall])).effect).toBe("fogged");
  });

  it("lets hovering a reachable door outshine its selection, but not an unreachable one", () => {
    const door = placed({ key: "t5", kind: "door", door: { target: NEXT } });
    expect(only(scene([door], { hoverKey: "t5", selectedDoor: NEXT }))).toMatchObject({ role: "door", reachable: true, effect: "doorHover" });
    expect(only(scene([door], { selectedDoor: NEXT })).effect).toBe("selected");
    expect(only(scene([door], { hoverKey: "t5", reachable: new Set() })).effect).toBeUndefined();
    expect(only(scene([door], { reachable: new Set(), brokenDoors: new Set([NEXT]) }))).toMatchObject({ role: "door", reachable: false, effect: "broken" });
    expect(only(scene([door], { reachable: new Set(), brokenDoors: new Set([NEXT]), selectedDoor: NEXT })).effect).toBe("selected");
  });

  it("keeps selected equipment's glow while it is hovered", () => {
    const eq = placed({ key: "t7", kind: "entity" });
    const equipment = new Map([["t7", { id: "e1", type: "TERMINAL" } as never]]);
    expect(only(scene([eq], { equipment, hoverKey: "t7" }))).toMatchObject({ role: "equipment", effect: "hover" });
    expect(only(scene([eq], { equipment, hoverKey: "t7", selected: { kind: "equipment", id: "e1" } as never })).effect).toBe("selected");
    const scenery = only(scene([eq], { hoverKey: "t7" }));
    expect([scenery.role, scenery.effect]).toEqual(["tile", undefined]);
  });

  it("animates the camera's swivel", () => {
    expect(only(scene([placed({ slice: "camera" })])).anim).toMatchObject({ frames: [0, 1, 2, 1], loops: "forever" });
  });

  it("loops the reactors on their own, at their rhythm, stepping down their column", () => {
    const s = only(scene([placed({ slice: "rotational_reactor", width: 228, height: 182, sx: 350, sy: 0 })]));
    expect(s.anim).toMatchObject({ frames: [0, 1, 2], frameMs: Array(3).fill((2 * (1000 / 30)) / 1.4), loops: "forever" });
    expect(frameAt(s.image, 2)).toEqual({ sx: 350, sy: 364 });
  });

  it("starts each reactor at a different point in its loop, so they don't pulse in step", () => {
    const reactor = (key: string) => placed({ key, slice: "rotational_reactor", width: 228, height: 182 });
    const { sprites } = scene([reactor("t1"), reactor("t2"), reactor("t3")]);
    expect(sprites.map((s) => s.anim?.frames)).toEqual([
      [0, 1, 2],
      [1, 2, 0],
      [2, 0, 1],
    ]);
  });

  it("draws PILGRED's core still until it is repaired, then as the animated globe", () => {
    const core = placed({ slice: "core_pilgred", width: 128, height: 110, sx: 768, sy: 1656 });
    expect(only(scene([core])).anim).toBeUndefined();
    const repaired = only(scene([core], { looks: new Map([["core_pilgred", "core_pilgred_upgrade"]]) }));
    expect(repaired.image.frame).toMatchObject({ sx: 0, sy: 1656, width: 128, height: 110 });
    expect(repaired.anim).toMatchObject({ frames: [0, 1, 2, 3, 4, 5], loops: "forever" });
    expect(frameAt(repaired.image, 4)).toEqual({ sx: 512, sy: 1656 });
    // Hit-testing reads the same look.
    expect(imageOf(core, { layout, room: HERE, people: new Map(), walkers: new Map(), seats: new Map(), corpses: [], looks: new Map([["core_pilgred", "core_pilgred_upgrade"]]) }).frame.sx).toBe(0);
  });

  it("draws the human_tank empty until a Mush has died, then as human_tank_full with a person in it", () => {
    const tank = placed({ slice: "human_tank", width: 42, height: 62, sx: 0, sy: 1082 });
    const empty = only(scene([tank]));
    expect(empty.image.frame).toMatchObject({ sx: 0, sy: 1082, width: 42, height: 62 });
    expect(empty.anim).toMatchObject({ frames: [0, 1, 2, 3, 4, 5, 6, 7, 8], loops: "forever" });

    const full = only(scene([tank], { looks: new Map([["human_tank", "human_tank_full"]]) }));
    expect(full.image.frame).toMatchObject({ sx: 0, sy: 1145, width: 42, height: 62 });
    expect(full.anim).toMatchObject({ frames: [0, 1, 2, 3, 4, 5, 6, 7, 8], loops: "forever" });
    expect(imageOf(tank, { layout, room: HERE, people: new Map(), walkers: new Map(), seats: new Map(), corpses: [], looks: new Map([["human_tank", "human_tank_full"]]) }).frame.sy).toBe(1145);
  });

  it("draws the server inactive until Super Calculator is built, then as server_active with ambient loop", () => {
    const server = placed({ slice: "server", width: 30, height: 60, sx: 0, sy: 858 });
    const inactive = only(scene([server]));
    expect(inactive.image.frame).toMatchObject({ sx: 0, sy: 858, width: 30, height: 60 });
    expect(inactive.anim).toBeUndefined();

    const active = only(scene([server], { looks: new Map([["server", "server_active"]]) }));
    expect(active.image.frame).toMatchObject({ sx: 64, sy: 858, width: 30, height: 61 });
    expect(active.anim).toMatchObject({ frames: [0, 1], loops: "forever" });
    expect(imageOf(server, { layout, room: HERE, people: new Map(), walkers: new Map(), seats: new Map(), corpses: [], looks: new Map([["server", "server_active"]]) }).frame.sx).toBe(64);
  });

  it("draws walkers with their facing and walk cycle, and an outline for each", () => {
    const people = new Map([["p1", person("p1")]]);
    const walking = scene([actor("p1", { occluded: true })], { people, walkers: new Map([["p1", walker({ moving: true, facing: { strip: "back", flip: true } })]]) });
    expect(only(walking)).toMatchObject({ role: "person", walker: "p1", flipX: true, shadow: "standing", anim: { loops: "forever" }, image: { keyed: true } });
    expect(walking.outlines).toMatchObject([{ key: "a:p1", walker: "p1", occluded: true, faint: false, anim: { loops: "forever" } }]);
    const arriving = scene([actor("p1")], { people, walkers: new Map([["p1", walker({ arriving: true })]]) });
    expect(only(arriving).anim?.loops).toBe(2);
    expect(only(scene([actor("p1")], { people, walkers: new Map([["p1", walker()]]) })).anim).toBeUndefined();
  });

  it("stands Terrence still in his cast-sheet standing poses, and walks him on his strips", () => {
    const people = new Map([["p1", person("p1", { character: "terrence" })]]);
    const back = { strip: "back" as const, flip: false };
    const still = (over: Partial<Walker>) => only(scene([actor("p1")], { people, walkers: new Map([["p1", walker(over)]]) })).image;
    expect(still({ facing: back })).toMatchObject({ keyed: false, frame: { sx: 32, sy: 15 * 48 } });
    expect(still({})).toMatchObject({ keyed: false, frame: { sx: 0, sy: 15 * 48 } });
    expect(still({ moving: true, facing: back })).toMatchObject({ keyed: true, frame: { sx: 0, sy: 0 } });
    expect(still({ arriving: true })).toMatchObject({ keyed: true, frame: { sx: 0, sy: 0 } });
    // Everyone else stands on their walk strip's first frame.
    expect(only(scene([actor("p2")], { people: new Map([["p2", person("p2")]]), walkers: new Map([["p2", walker({ facing: back })]]) })).image.keyed).toBe(true);
  });

  it("marks you and the person selected", () => {
    const people = new Map([["me", person("me", { you: true })]]);
    expect(only(scene([actor("me")], { people, selected: { kind: "player", id: "me" } }))).toMatchObject({ you: true, effect: "selected" });
  });

  it("fades in or out a person whose move shows no door, and nobody else", () => {
    const people = new Map([["a", person("a")], ["b", person("b")], ["c", person("c")]]);
    const fading = new Map([["a", "in" as const], ["b", "out" as const]]);
    const fades = scene([actor("a"), actor("b"), actor("c")], { people, fading }).sprites.map((s) => s.fade);
    expect(fades).toEqual(["in", "out", undefined]);
  });

  it("passes damage flash counts to living people and hostiles here, not to corpses or the rooms around", () => {
    const people = new Map([["a", person("a")], ["b", person("b")], ["n", person("n")]]);
    const hostiles = [{ id: "h1", kind: "rat" }];
    const corpses = [{ id: "c1" as never, character: "kuanti" as const }];
    const flashes = new Map([["a", 2], ["n", 1], ["npc:h1", 3], ["c1", 1]]);
    const s = scene([actor("a"), actor("b"), actor("npc:h1"), actor("corpse:c1"), actor("n", { room: NEXT })], { people, hostiles, corpses, flashes });
    expect(s.sprites.map((x) => x.flash)).toEqual([2, undefined, 3, undefined, undefined]);
  });

  it("draws someone in bed lying, mirrored along the bed", () => {
    const people = new Map([["p1", person("p1", { lying: "bed1" })]]);
    expect(only(scene([actor("p1", { width: 50 })], { people, beds: new Map([["p1", { flip: true }]]) }))).toMatchObject({ shadow: "lying", flipX: true, image: { keyed: false } });
  });

  it("draws someone seated down in a turret only above its front rim, but not in turret_alpha or standing there", () => {
    const turretRoom = (slice: string) =>
      ({
        ...layout,
        rooms: [{ id: HERE, tiles: [{ kind: "entity", slice, frame: 0, x: 3, y: 3 }], equipment: [{ id: "TURRET_COMMAND", tile: slice, chairs: [{ x: 3, y: 3 }] }] }],
      }) as unknown as ShipLayout;
    const people = new Map([["p1", person("p1")]]);
    const seats = new Map([["p1", { facing: "face" as const, flip: false }]]);
    const turret = (slice: string) => placed({ key: "t0", kind: "entity", slice, left: 0, top: 0, width: 152, height: 68 });
    // The person's box starts 60 px into the turret and 10 down: the rim's run [66, 82] at row 28 is at x 6-23, y 18.
    const p1 = actor("p1", { cell: { x: 3, y: 3 }, left: 60, top: 10 });
    const clip = scene([turret("turret_beta"), p1], { layout: turretRoom("turret_beta"), people, seats }).sprites[1]!.clip!;
    expect(clip).toContainEqual([6, 18]);
    expect(clip).toContainEqual([23, 18]);
    expect(scene([turret("turret_alpha"), p1], { layout: turretRoom("turret_alpha"), people, seats }).sprites[1]!.clip).toBeUndefined();
    expect(scene([turret("turret_beta"), p1], { layout: turretRoom("turret_beta"), people }).sprites[1]!.clip).toBeUndefined();
  });

  it("fogs people in the rooms around without walking them", () => {
    const people = new Map([["p2", person("p2")]]);
    const s = scene([actor("p2", { room: NEXT, occluded: true })], { people, walkers: new Map([["p2", walker({ moving: true })]]) });
    expect(only(s)).toMatchObject({ role: "person", effect: "fogged", shadow: "standing" });
    expect(only(s).walker).toBeUndefined();
    expect(s.outlines).toMatchObject([{ occluded: true, faint: true }]);
  });

  it("draws a corpse lying, selected over hovered, without an outline", () => {
    const corpses = [{ id: "c1" as never, character: "kuanti" as const }];
    const body = actor("corpse:c1", { width: 50 });
    const s = scene([body], { corpses, hoverKey: "a:corpse:c1" });
    expect(only(s)).toMatchObject({ role: "corpse", shadow: "lying", effect: "hover" });
    expect(s.outlines).toEqual([]);
    expect(only(scene([body], { corpses, hoverKey: "a:corpse:c1", selected: { kind: "item", id: "c1" } as never })).effect).toBe("selected");
  });

  it("draws a drone as a still shadow under a floating drone, only the drone glowing", () => {
    const drones = [{ id: "d1" as never }];
    const drone = actor("drone:d1", { width: 32, height: 56, left: 10, top: 20 });
    const s = scene([drone], { drones, hoverKey: "a:drone:d1" });
    expect(s.sprites).toMatchObject([
      { key: "a:drone:d1|shadow", role: "drone", y: 70 + 34, height: 22, image: { frame: { sx: 0, sy: 120 + 34, width: 32, height: 22 } } },
      { key: "a:drone:d1", role: "drone", y: 70, height: 34, bob: true, effect: "hover", image: { frame: { sx: 0, sy: 120, width: 32, height: 34 } } },
    ]);
    expect(s.sprites[0]!.effect).toBeUndefined();
    expect(s.sprites[0]!.bob).toBeUndefined();
    expect(s.outlines).toEqual([]);
    expect(scene([drone], { drones, selected: { kind: "item", id: "d1" } as never }).sprites[1]!.effect).toBe("selected");
  });

  it("counts both of a drone's pictures when placing fire after it", () => {
    const drone = actor("drone:d1", { width: 32, height: 56, order: 1 });
    const s = scene([placed({ order: 0 }), drone, placed({ key: "t2", kind: "entity", order: 2 })], {
      drones: [{ id: "d1" as never }],
      fireSlots: [{ cell: { x: 0, y: 0 }, order: 2 }],
    });
    expect(s.sprites.map((p) => p.key)).toEqual(["t0", "a:drone:d1|shadow", "a:drone:d1", "t2"]);
    expect(s.fire[0]!.at).toBe(3);
  });

  it("keeps the room of a neighbour's burning cell, and none for this room's own", () => {
    const s = scene([placed({ order: 0 })], {
      fireSlots: [
        { cell: { x: 0, y: 0 }, order: 1 },
        { cell: { x: 5, y: 0 }, order: 1, room: NEXT },
      ],
    });
    expect(s.fire.map((c) => c.room)).toEqual([undefined, NEXT]);
  });
});

describe("roomLooks and ambient animations", () => {
  const realArt = shipArt();
  const realLayout = {
    ...realArt,
    slices: { ...realArt.slices, human_tank_full: HUMAN_TANK_FULL_SLICE },
    rooms: [],
    autoBind: {},
  } as unknown as ShipLayout;

  const tick = 1000 / 30;
  const realScene = (slice: string, looks?: ReadonlyMap<string, string>) =>
    only(
      scene([placed({ slice, width: realLayout.slices[slice]!.width, height: realLayout.slices[slice]!.height })], {
        layout: realLayout,
        looks,
      }),
    );

  it("maps project-driven scenery looks with auxiliary terminals off until AUXILIARY_TERMINAL", () => {
    const base = roomLooks(false);
    expect(base.has("auxiliary_terminal_neron")).toBe(false);
    expect(base.has("bay_window")).toBe(false);
    expect(base.has("plasma_shield")).toBe(false);
    expect(base.has("bay_alpha_platform")).toBe(false);
    expect(base.has("bay_beta_platform")).toBe(false);
    expect(base.has("spaceship")).toBe(false);
    expect(base.has("coffee")).toBe(false);
    expect(base.has("garden")).toBe(false);

    const auxOnly = roomLooks(false, false, false, true, false, false, false, false, false, false, false, true);
    expect(auxOnly.get("auxiliary_terminal_neron")).toBe("auxiliary_terminal_neron_upgrade_b");
    expect(roomLooks(false, false, false, false, false, false, false, false, false, false, false, true).get("auxiliary_terminal_neron")).toBe("auxiliary_terminal_neron_upgrade_a");

    const upgraded = roomLooks(true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true);
    expect(upgraded.get("auxiliary_terminal_neron")).toBe("auxiliary_terminal_neron_upgrade_b");
    expect(upgraded.get("bay_window")).toBe("bay_window_upgrade");
    expect(upgraded.get("plasma_shield")).toBe("plasma_shield_upgrade");
    expect(upgraded.get("bay_alpha_platform")).toBe("bay_alpha_platform_upgrade");
    expect(upgraded.get("bay_beta_platform")).toBe("bay_beta_platform_upgrade");
    expect(upgraded.get("spaceship")).toBe("spaceship_upgrade_ab");
    expect(roomLooks(false, false, false, false, false, false, false, true, false).get("spaceship")).toBe("spaceship_upgrade_a");
    expect(roomLooks(false, false, false, false, false, false, false, false, true).get("spaceship")).toBe("spaceship_upgrade_b");
    expect(upgraded.get("coffee")).toBe("coffee_upgrade_ab");
    expect(roomLooks(false, false, false, false, false, false, false, false, false, true, false).get("coffee")).toBe("coffee_upgrade_a");
    expect(roomLooks(false, false, false, false, false, false, false, false, false, false, true).get("coffee")).toBe("coffee_upgrade_b");
    expect(upgraded.get("garden")).toBe("garden_upgrade_ab");
    expect(roomLooks(false, false, false, false, false, false, false, false, false, false, false, false, true, false).get("garden")).toBe("garden_upgrade_b");
    expect(roomLooks(false, false, false, false, false, false, false, false, false, false, false, false, false, true).get("garden")).toBe("garden_upgrade_a");
    expect(upgraded.get("icarus")).toBe("icarus_upgrade_ab");
    expect(roomLooks(false, false, false, false, false, false, false, false, false, false, false, false, false, false, true, false).get("icarus")).toBe("icarus_upgrade_a");
    expect(roomLooks(false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, true).get("icarus")).toBe("icarus_upgrade_b");
    expect(upgraded.get("core_pilgred")).toBe("core_pilgred_upgrade");
    expect(upgraded.get("human_tank")).toBe("human_tank_full");
    expect(upgraded.get("server")).toBe("server_active");
  });

  it("animates the planets hologram, bay lights, bay doors, plasma shield coils, and NERON auxiliary terminals", () => {
    expect(realScene("planets").anim).toMatchObject({ frames: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], frameMs: Array(10).fill(3 * tick), loops: "forever" });
    expect(realScene("bay_light").anim).toMatchObject({ frames: [0, 1, 2, 3, 4, 5], frameMs: Array(6).fill((2 * tick) / 0.7), loops: "forever" });

    const baseBayDoor = realScene("bay_window", roomLooks(false));
    expect(baseBayDoor.image.frame.sy).toBe(realLayout.slices.bay_window!.y);
    expect(baseBayDoor.anim).toMatchObject({ frames: Array.from({ length: 16 }, (_, i) => i), frameMs: Array(16).fill((2 * tick) / 0.7), loops: "forever" });

    const xxlBayDoor = realScene("bay_window", roomLooks(false, false, false, false, true, false));
    expect(xxlBayDoor.image.frame.sy).toBe(realLayout.slices.bay_window_upgrade!.y);
    expect(xxlBayDoor.anim).toMatchObject({ frames: Array.from({ length: 16 }, (_, i) => i), frameMs: Array(16).fill((2 * tick) / 0.7), loops: "forever" });

    expect(realScene("plasma_shield", roomLooks(false)).anim).toBeUndefined();
    const shieldUp = realScene("plasma_shield", roomLooks(false, false, false, false, false, true));
    expect(shieldUp.anim).toMatchObject({
      frames: [0, 1, 2, 3, 4, 5, 6],
      frameMs: [33, 3, 2, 1, 1, 1, 2].map((t) => t * tick),
      loops: "forever",
    });

    const neronOff = realScene("auxiliary_terminal_neron", roomLooks(false));
    expect(neronOff.image.frame.sy).toBe(realLayout.slices.auxiliary_terminal_neron!.y);
    expect(neronOff.anim).toBeUndefined();

    const neronA = realScene("auxiliary_terminal_neron", roomLooks(false, false, false, false, false, false, false, false, false, false, false, true));
    expect(neronA.image.frame.sy).toBe(realLayout.slices.auxiliary_terminal_neron_upgrade_a!.y);
    expect(neronA.anim).toMatchObject({ frames: [0, 1, 2, 3, 4, 5, 6, 7], frameMs: Array(8).fill(4 * tick), loops: "forever" });

    const neronB = realScene("auxiliary_terminal_neron", roomLooks(false, false, false, true, false, false, false, false, false, false, false, true));
    expect(neronB.image.frame.sy).toBe(realLayout.slices.auxiliary_terminal_neron_upgrade_b!.y);
    expect(neronB.anim).toMatchObject({ frames: [0, 1, 2, 3, 4, 5, 6, 7], frameMs: Array(8).fill(4 * tick), loops: "forever" });
  });

  it("animates the Communications Center's command terminal, floor circle, wall panel and com center", () => {
    expect(realScene("pilot_module").anim).toMatchObject({ frames: [0, 1, 2, 3, 4], frameMs: Array(5).fill(30 * tick), loops: "forever" });
    expect(realScene("pilot_floor_circle").anim).toMatchObject({ frames: [0, 1], frameMs: [tick, tick], loops: "forever" });
    expect(realScene("pilot_wall").anim).toMatchObject({ frames: [0, 1, 2, 3], frameMs: Array(4).fill(14 * tick), loops: "forever" });
    expect(realScene("com_center_left").anim).toMatchObject({ frames: [0, 1, 2, 3, 4, 5, 6, 7], frameMs: Array(8).fill(4 * tick), loops: "forever" });
    expect(realScene("com_center_right").anim).toMatchObject({ frames: [0, 1, 2, 3, 4, 5], frameMs: Array(6).fill(6 * tick), loops: "forever" });
  });

  it("applies AMBIENT_SPEED multipliers to tuned ambient animations", () => {
    const ms = (slice: string, looks?: ReadonlyMap<string, string>) => realScene(slice, looks).anim!.frameMs as number[];
    expect(ms("radar_trans_void")).toEqual(Array(4).fill(2 * tick));
    expect(ms("rotational_reactor")).toEqual(Array(8).fill((2 * tick) / 1.4));
    expect(ms("emergency_reactor")).toEqual(Array(8).fill((2 * tick) / 1.4));
    expect(ms("bay_light")).toEqual(Array(6).fill((2 * tick) / 0.7));
    expect(ms("bay_window", roomLooks(false))).toEqual(Array(16).fill((2 * tick) / 0.7));
    expect(ms("bay_window", roomLooks(false, false, false, false, true, false))).toEqual(Array(16).fill((2 * tick) / 0.7));
    expect(ms("tank_fuel_right_front")).toEqual(Array(6).fill(8 * tick));
    expect(ms("tank_fuel_left_back")).toEqual(Array(6).fill(8 * tick));
    expect(ms("surgery_console")).toEqual(Array(8).fill(6 * tick));
    expect(ms("human_tank")).toEqual(Array(9).fill(6 * tick));
    expect(ms("human_tank", roomLooks(false, true))).toEqual(Array(9).fill(6 * tick));
    expect(ms("pilot_astro_left")).toEqual(Array(8).fill(8.5 * tick));
    expect(ms("tank_o2_left_front")).toEqual(Array(6).fill(8 * tick));
    expect(ms("tank_o2_right_front")).toEqual(Array(6).fill(8 * tick));
    expect(ms("tank_o2_right_back")).toEqual(Array(6).fill(8 * tick));
  });
});

describe("animFrame", () => {
  const swivel = { frames: [0, 1, 2, 1], frameMs: 200, loops: "forever" as const };
  it("steps through the frames and loops forever", () => {
    expect([0, 199, 200, 650, 800, 1000].map((t) => animFrame(swivel, t))).toEqual([0, 0, 1, 1, 0, 1]);
  });
  it("rests on the first frame after its rounds", () => {
    const walkIn = { frames: [0, 1, 2], frameMs: 100, loops: 2 };
    expect([250, 550, 600, 5000].map((t) => animFrame(walkIn, t))).toEqual([2, 2, 0, 0]);
  });
});

describe("animStep", () => {
  it("plays a rhythm, one length per frame, and holds the last frame", () => {
    const anim = { frames: [4, 5, 6], frameMs: [100, 300, 50], loops: "hold" as const };
    expect([0, 99, 100, 399, 400, 449, 450, 9999].map((t) => animStep(anim, t).frame)).toEqual([4, 4, 5, 5, 6, 6, 6, 6]);
    expect(animStep(anim, 150).nextIn).toBe(250);
    expect(animStep(anim, 450).nextIn).toBeUndefined();
  });
});

describe("doors", () => {
  it("open over the first animation's rhythm, in 30ths of a second", () => {
    // 1+3+2+2+1+1+1+1+1+2 ticks for the ten opening frames.
    expect(doorOpenMs(DOOR)).toBeCloseTo(500);
    expect(doorOpenMs(FRONT_DOOR)).toBe(0);
  });

  it("play opening, stand open, or play shutting, and the floor-level front doors never move", () => {
    const opening = doorAnim(DOOR, "opening")!;
    expect([animFrame(opening, 0), animFrame(opening, 5000)]).toEqual([0, 9]);
    expect(animFrame(doorAnim(DOOR, "open")!, 0)).toBe(9);
    const closing = doorAnim(DOOR, "closing")!;
    expect([animFrame(closing, 0), animFrame(closing, 5000)]).toEqual([12, 0]);
    expect(doorAnim(DOOR, undefined)).toBeUndefined();
    expect(doorAnim(FRONT_DOOR, "opening")).toBeUndefined();
  });

  it("animate a door by its key, on either side of it", () => {
    const own = placed({ key: "t5", kind: "door", slice: "door", door: { target: NEXT } });
    const theirs = placed({ key: `${NEXT}/t2`, room: NEXT, kind: "door", slice: "door", door: { target: HERE } });
    expect(scene([own, theirs]).sprites.map((s) => s.anim)).toEqual([undefined, undefined]);
    const s = scene([own, theirs], { doors: new Map([["t5", "opening"], [`${NEXT}/t2`, "closing"]]) });
    expect(s.sprites.map((p) => p.anim?.frames[0])).toEqual([0, 12]);
  });
});

describe("smoke", () => {
  it("emits smoke sources for broken doors and broken equipment right after their sprite", () => {
    const floor = placed({ key: "f0", kind: "ground" });
    const door = placed({ key: "d1", kind: "door", slice: "door", cell: { x: 2, y: 1 }, door: { target: NEXT } });
    const workingEq = placed({ key: "e1", kind: "entity", slice: "server", cell: { x: 3, y: 2 } });
    const brokenEq = placed({ key: "e2", kind: "entity", slice: "rotational_reactor", cell: { x: 4, y: 2 } });
    const s = scene([floor, door, workingEq, brokenEq], {
      brokenDoors: new Set([NEXT]),
      equipment: new Map([
        ["e1", { id: "eq1", type: "NERON", broken: false }],
        ["e2", { id: "eq2", type: "REACTOR", broken: true }],
      ]),
    });
    expect(s.smoke).toEqual([
      { key: "d1", x: 16 - -100, y: 24 - -50, footprint: [1, 1], at: 2 },
      { key: "e2", x: 32 - -100, y: 48 - -50, footprint: [1, 1], at: 4 },
    ]);
  });

  it("emits smoke for a broken door on a front edge drawn from the neighbour room", () => {
    const floor = placed({ key: "f0", kind: "ground" });
    const frontDoor = placed({ key: `${NEXT}/d1`, room: NEXT, kind: "door", slice: "door", cell: { x: 2, y: 1 }, door: { target: HERE } });
    const otherDoor = placed({ key: `${NEXT}/d2`, room: NEXT, kind: "door", slice: "door", cell: { x: 3, y: 1 }, door: { target: "OTHER" as never } });
    const s = scene([floor, frontDoor, otherDoor], { brokenDoors: new Set([NEXT]) });
    expect(s.smoke).toEqual([
      { key: `${NEXT}/d1`, x: 16 - -100, y: 24 - -50, footprint: [1, 1], at: 2 },
    ]);
  });
  it("emits smoke for a neighbour's equipment only once it is reported broken", () => {
    const floor = placed({ key: "f0", kind: "ground" });
    const reported = placed({ key: `${NEXT}/t4`, room: NEXT, kind: "entity", slice: "rotational_reactor", cell: { x: 4, y: 2 } });
    const unreported = placed({ key: `${NEXT}/t5`, room: NEXT, kind: "entity", slice: "server", cell: { x: 3, y: 2 } });
    expect(scene([floor, reported, unreported]).smoke).toEqual([]);
    const s = scene([floor, reported, unreported], { smokingNeighbors: new Set([`${NEXT}/t4`]) });
    expect(s.smoke).toEqual([{ key: `${NEXT}/t4`, x: 32 - -100, y: 48 - -50, footprint: [1, 1], at: 2 }]);
  });
});

describe("cutaway", () => {
  it("marks foreground neighbour walls, columns, doors, and wall-mounted decals/props", () => {
    const backWall = placed({ key: "n_back", room: NEXT, kind: "wall", slice: "BIG_WALL_R", left: 0, top: 0, width: 48, height: 66 });
    const ownWall = placed({ key: "own_wall", room: HERE, kind: "wall", slice: "BIG_WALL_L", left: 0, top: 0, width: 48, height: 66 });
    const floor = placed({ key: "f0", room: HERE, kind: "ground", left: 0, top: 20, width: 32, height: 16 });
    const frontR = placed({ key: "n_front_r", room: NEXT, kind: "wall", slice: "BIG_WALL_R", left: 10, top: 10, width: 48, height: 66 });
    const frontL = placed({ key: "n_front_l", room: NEXT, kind: "wall", slice: "WALL_L_DECK", left: 0, top: 0, width: 32, height: 81 });
    const column = placed({ key: "n_col", room: NEXT, kind: "wall", slice: "COLUMN", left: 10, top: 10, width: 32, height: 65 });
    const poster = placed({ key: "n_poster", room: NEXT, kind: "entity", slice: "poster", left: 20, top: 15, width: 20, height: 35 });
    const prop = placed({ key: "n_prop", room: NEXT, kind: "prop", slice: "wall_sign", left: 20, top: 15, width: 16, height: 16 });
    const chair = placed({ key: "n_chair", room: NEXT, kind: "entity", slice: "chair", left: 20, top: 15, width: 16, height: 24 });
    const farWall = placed({ key: "n_far", room: NEXT, kind: "wall", slice: "BIG_WALL_R", left: 200, top: 200, width: 48, height: 66 });
    const s = scene([backWall, ownWall, floor, frontR, frontL, column, poster, prop, chair, farWall]);
    const byKey = new Map(s.sprites.map((sp) => [sp.key, sp.cutaway]));
    expect(byKey.get("n_back")).toBeUndefined();
    expect(byKey.get("own_wall")).toBeUndefined();
    expect(byKey.get("n_front_r")).toEqual({ axis: "x", x: 110, y: 60, width: 48, height: 66 });
    expect(byKey.get("n_front_l")?.axis).toBe("y");
    expect(byKey.get("n_col")?.axis).toBe("xy");
    expect(byKey.get("n_poster")).toEqual(byKey.get("n_front_r"));
    expect(byKey.get("n_prop")).toEqual(byKey.get("n_front_r"));
    expect(byKey.get("n_chair")).toBeUndefined();
    expect(byKey.get("n_far")).toBeUndefined();
  });
});

describe("shipPace (#480)", () => {
  it("switches to ftl once launched, faster than normal travel", () => {
    expect(shipPace({ orbiting: true, traveling: false })).toBe("orbiting");
    expect(shipPace({ orbiting: false, traveling: false })).toBe("cruising");
    expect(shipPace({ orbiting: false, traveling: true })).toBe("traveling");
    expect(shipPace({ orbiting: true, traveling: false }, true)).toBe("ftl");
    expect(shipPace({ orbiting: false, traveling: true }, true)).toBe("ftl");
    expect(PACE_SPEED.ftl).toBeGreaterThan(PACE_SPEED.traveling);
  });
});

describe("a defaced room (#827)", () => {
  const sprites = [
    placed({ key: "t0" }),
    placed({ key: "t1", kind: "wall", slice: "wall" }),
    placed({ key: "t2", kind: "door", slice: "door", door: { target: NEXT } } as Partial<PlacedSprite>),
    placed({ key: "t3", kind: "entity", slice: "server" }),
    placed({ key: "n:floor", room: NEXT }),
    placed({ key: "n:door", room: NEXT, kind: "door", slice: "door", door: { target: HERE } } as Partial<PlacedSprite>),
    actor("ann"),
    actor("corpse:c1"),
    actor("drone:d1"),
    actor("npc:h1"),
  ];
  const input = {
    people: new Map([["ann", person("ann")]]),
    corpses: [{ id: "c1", character: "kuanti" }],
    drones: [{ id: "d1" }],
    hostiles: [{ id: "h1", kind: "cat" }],
    equipment: new Map([["t3", { id: "e1" }]]),
  } as unknown as Partial<SceneInput>;

  it("glitches its floor, walls, doors and equipment, and nobody in it or next door", () => {
    const s = scene(sprites, { ...input, defaced: true });
    expect(s.sprites.filter((p) => p.glitch).map((p) => p.key)).toEqual(["t0", "t1", "t2", "t3"]);
    expect(new Set(s.sprites.filter((p) => !p.glitch).map((p) => p.role))).toEqual(new Set(["tile", "person", "corpse", "drone"]));
  });

  it("glitches nothing otherwise", () => {
    expect(scene(sprites, input).sprites.some((p) => p.glitch)).toBe(false);
  });
});
