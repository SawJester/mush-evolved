import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { needsLaunchChoice, ONLY_MUSH_KEEP } from "../src/critical.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { ICARUS_CRAFT, interfaceId, patrolShip } from "../src/patrol.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { applyInput } from "../src/replay.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState, PlayerId } from "../src/types.ts";
import { makeSeats, must, noHunters, noIncidents, player, testConfig } from "./support.ts";

const BAY = "SPACESHIP_BAY_A";
const LONGANE = patrolShip("PATROL_SHIP_A_0")!;
const takeoff = (critical?: "leave" | "keep"): Action => ({ type: "takeoff", equipment: interfaceId(LONGANE), ...(critical && { critical }) });
const refusal = (s: GameState, id: PlayerId, action: Action) => ACTIONS[action.type]!.check(s, player(s, id), action as never);
const give = (s: GameState, id: PlayerId, type: string) => s.items.push({ id: `item-test-${s.items.length}`, type, at: { kind: "player", id } });
const carried = (s: GameState, id: PlayerId) => s.items.filter((i) => i.at.kind === "player" && i.at.id === id).map((i) => i.type).sort();
const onFloor = (s: GameState, room: string) => s.items.filter((i) => i.at.kind === "room" && i.at.id === room).map((i) => i.type).sort();
const lines = (s: GameState, id: PlayerId, key: string) => viewFor(s, id).log.filter((e) => e.key === key).map((e) => e.params);

/** p0 (a Pilot) and p1 in Bay Alpha, p2 in the laboratory; p0 carries a wrench, a hydropot, a hacker kit and a blaster. */
function bay(role: "human" | "mush" = "human"): GameState {
  const config = testConfig();
  config.startItems = [];
  const s = createGame(makeSeats(3), config, 3);
  for (const p of s.players) p.role = "human";
  player(s, "p0").role = role;
  player(s, "p0").room = player(s, "p1").room = BAY;
  player(s, "p0").skills = ["pilot"];
  player(s, "p2").room = "LABORATORY";
  for (const type of ["wrench", "tree_pot", "hacker_kit", "blaster"]) give(s, "p0", type);
  return s;
}

describe("critical items", () => {
  it("flags eMush's critical items, plants' hydropots included, the Pheromodem (#518), and the hacker kit as supercritical", () => {
    const critical = Object.entries(ITEM_TYPES).filter(([, t]) => t.critical).map(([id]) => id).sort();
    expect(critical).toEqual(["alien_can_opener", "apron", "extinguisher", "medikit", "mush_floppy_disk", "pheromodem", "rolling_boulder", "scooter", "soap", "tree_pot", "wrench"]);
    expect(Object.entries(ITEM_TYPES).filter(([, t]) => t.supercritical).map(([id]) => id)).toEqual(["hacker_kit"]);
  });

  it("a human taking off leaves them in the bay, with a public line there and a private notice in the ship", () => {
    const s = must(applyAction(bay(), "p0", takeoff()));
    expect(carried(s, "p0")).toEqual(["blaster"]);
    expect(onFloor(s, BAY)).toEqual(["hacker_kit", "tree_pot", "wrench"]);
    expect(lines(s, "p1", "leftBehind")).toEqual([{ name: player(s, "p0").character, item: "wrench" }, { name: player(s, "p0").character, item: "tree_pot" }, { name: player(s, "p0").character, item: "hacker_kit" }]);
    expect(lines(s, "p2", "leftBehind")).toEqual([]);
    expect(lines(s, "p0", "youLeftBehind")).toEqual([{ item: "wrench", room: BAY }, { item: "tree_pot", room: BAY }, { item: "hacker_kit", room: BAY }]);
    expect(viewFor(s, "p0").log.filter((e) => e.key === "youLeftBehind").every((e) => e.room === LONGANE.id)).toBe(true);
    expect(lines(s, "p1", "youLeftBehind")).toEqual([]);
  });

  it("a human sending keep is refused and changes nothing", () => {
    const s = bay();
    expect(refusal(s, "p0", takeoff("keep"))).toBe(ONLY_MUSH_KEEP);
    expect(applyAction(s, "p0", takeoff("keep"))).toEqual({ ok: false, error: "illegal_action" });
    expect(must(applyAction(s, "p0", takeoff("leave"))).items).toEqual(must(applyAction(s, "p0", takeoff())).items);
  });

  it("a Mush who leaves them produces the same lines as a human", () => {
    const human = must(applyAction(bay(), "p0", takeoff()));
    const mush = must(applyAction(bay("mush"), "p0", takeoff("leave")));
    expect(onFloor(mush, BAY)).toEqual(onFloor(human, BAY));
    for (const id of ["p0", "p1", "p2"]) expect(viewFor(mush, id).log.map((e) => [e.key, e.params])).toEqual(viewFor(human, id).log.map((e) => [e.key, e.params]));
  });

  it("a Mush who keeps them still leaves the hacker kit, with the same line", () => {
    const s = must(applyAction(bay("mush"), "p0", takeoff("keep")));
    expect(carried(s, "p0")).toEqual(["blaster", "tree_pot", "wrench"]);
    expect(onFloor(s, BAY)).toEqual(["hacker_kit"]);
    expect(lines(s, "p1", "leftBehind")).toEqual([{ name: player(s, "p0").character, item: "hacker_kit" }]);
  });

  it("the client asks first only for a launch with no choice yet while carrying one; cancelling sends nothing", () => {
    const wrench = [{ type: "wrench" }];
    expect(needsLaunchChoice(takeoff(), wrench)).toBe(true);
    expect(needsLaunchChoice({ type: "board_icarus", equipment: "ICARUS:ICARUS_COMMAND" }, [{ type: "hacker_kit" }])).toBe(true);
    expect(needsLaunchChoice(takeoff("leave"), wrench)).toBe(false);
    expect(needsLaunchChoice(takeoff(), [{ type: "blaster" }])).toBe(false);
    expect(needsLaunchChoice({ type: "drop", item: "x" }, wrench)).toBe(false);
  });

  it("the choice must be leave, keep or absent", () => {
    const msg = (critical: unknown) => parseGameMessage(JSON.stringify({ type: "action", action: { type: "takeoff", equipment: interfaceId(LONGANE), critical } }));
    expect(msg("keep")).not.toBeNull();
    expect(msg("leave")).not.toBeNull();
    expect(msg("bogus")).toBeNull();
  });
});

describe("critical items on the Icarus", () => {
  const ICARUS = "ICARUS";
  const board = (critical?: "keep"): Action => ({ type: "board_icarus", equipment: "ICARUS:ICARUS_COMMAND", ...(critical && { critical }) });

  /** p0 (a Pilot, human) and p1 (Mush) in the Icarus Bay, each with a wrench and a spacesuit; p2 in the laboratory. */
  function icarus(): GameState {
    const config = noIncidents(noHunters(structuredClone(DEFAULT_CONFIG)));
    config.startItems = [];
    config.instantExpeditions = true;
    config.expedition.events = { ...config.expedition.events, LANDING: [{ kind: "nothing", weight: 1 }], OXYGEN: [{ kind: "nothing", weight: 1 }], FOREST: [{ kind: "nothing", weight: 1 }] };
    const s = createGame(makeSeats(3), config, 11);
    for (const p of s.players) p.role = "human";
    player(s, "p1").role = "mush";
    player(s, "p0").room = player(s, "p1").room = ICARUS;
    player(s, "p2").room = "LABORATORY";
    player(s, "p0").skills.push("pilot");
    s.planets.p2 = [{ id: "planet-1", name: "Fugunys", direction: "north", distance: 3, sectors: [{ tag: "OXYGEN", known: false }, { tag: "FOREST", known: false }] }];
    s.navigation.orbit = "planet-1";
    for (const id of ["p0", "p1"]) for (const type of ["wrench", "space_suit"]) give(s, id, type);
    return s;
  }

  it("the choice is made at boarding and applied at takeoff; a human's keep is refused", () => {
    let s = icarus();
    expect(refusal(s, "p0", board("keep"))).toBe(ONLY_MUSH_KEEP);
    s = must(applyAction(s, "p1", board("keep")));
    // Only the Mush's own view has it.
    expect(viewFor(s, "p1").you.keepsCritical).toBe(true);
    for (const id of ["p0", "p2"]) expect(JSON.stringify(viewFor(s, id))).not.toContain("keepsCritical");
    s = must(applyAction(s, "p0", board()));
    s = must(applyAction(s, "p0", { type: "icarus_takeoff" }));
    expect(onFloor(s, ICARUS)).toEqual(["wrench"]);
    expect(lines(s, "p2", "leftBehind")).toEqual([]);
    expect(s.log.filter((e) => e.key === "leftBehind").map((e) => [e.room, e.params?.name])).toEqual([[ICARUS, player(s, "p0").character]]);
    expect(lines(s, "p0", "youLeftBehind")).toEqual([{ item: "wrench", room: ICARUS }]);
    expect(viewFor(s, "p0").log.find((e) => e.key === "youLeftBehind")!.room).toBe(ICARUS_CRAFT);
    expect(lines(s, "p1", "youLeftBehind")).toEqual([]);
    expect(player(s, "p1").keepsCritical).toBeUndefined();
  });

  it("boarding again without keep forgets an earlier keep", () => {
    let s = must(applyAction(icarus(), "p1", board("keep")));
    s = must(applyAction(s, "p1", { type: "leave_icarus" }));
    s = must(applyAction(s, "p1", board()));
    expect(player(s, "p1").keepsCritical).toBeUndefined();
  });
});

describe("critical items and super inactivity", () => {
  it("a super inactive player leaves them in their room, Mush or not, with the public line", () => {
    const HOUR = 3_600_000;
    const T0 = 1_000_000_000_000;
    let s = bay("mush");
    s = must(applyInput(s, { type: "seen", players: s.players.map((p) => p.id), at: T0 }));
    const late = T0 + s.config.inactivity.superAfterHours * HOUR;
    // p1 stays connected, so the ship isn't lost to everyone being inactive.
    s = must(applyInput(s, { type: "seen", players: ["p1"], at: late }));
    s = must(applyInput(s, { type: "cycle", at: late }));
    expect(player(s, "p0").inactivity).toBe("super_inactive");
    expect(carried(s, "p0")).toEqual(["blaster"]);
    expect(onFloor(s, BAY)).toEqual(["hacker_kit", "tree_pot", "wrench"]);
    expect(lines(s, "p1", "leftBehind")).toHaveLength(3);
  });
});
