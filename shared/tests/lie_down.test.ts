import { describe, expect, it } from "vitest";
import { hostileKinds, INTRUDER, spawnHostile } from "../src/hostiles.ts";
import { produceItem } from "../src/items.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { queueAction, tick } from "../src/queue.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState } from "../src/types.ts";
import { makeSeats, must, mustApply, player, testConfig } from "./support.ts";

const seats = makeSeats(4);
const config = testConfig({ maxAp: 99, startAp: 10, manualCycles: true });

function ship(): GameState {
  const s = createGame(seats, config, 3);
  s.players.forEach((p) => (p.room = "BEDROOM_A"));
  return s;
}
const bed = (s: GameState) => s.equipment.BEDROOM_A!.find((e) => e.type === "BED")!.id;
describe("lie down", () => {
  it("is free and adds the modifier, and the cycle gives +1 AP", () => {
    const s = ship();
    const lying = must(applyAction(s, "p1", { type: "lie_down", equipment: bed(s) }));
    expect(lying.players[1]!.ap).toBe(config.startAp - config.lieDown.cost.ap);
    expect(lying.players[1]!.modifiers).toContain("lying_down");
    const next = ["p1", "p0", "p2", "p3"].reduce((st, id) => must(applyAction(st, id, { type: "ready" })), lying);
    expect(next.players[1]!.ap).toBeGreaterThan(next.players[0]!.ap);
  });

  it("is illegal away from a bed or when already lying down", () => {
    const s = ship();
    s.players[1]!.room = "LABORATORY";
    expect(applyAction(s, "p1", { type: "lie_down", equipment: bed(ship()) }).ok).toBe(false);
    const t = ship();
    const lying = must(applyAction(t, "p2", { type: "lie_down", equipment: bed(t) }));
    expect(applyAction(lying, "p2", { type: "lie_down", equipment: bed(t) }).ok).toBe(false);
  });

  it("one person per bed: a taken bed is not offered or allowed, and frees when its occupant gets up or dies", () => {
    const s = ship();
    const b = bed(s);
    const lying = must(applyAction(s, "p1", { type: "lie_down", equipment: b }));
    expect(applyAction(lying, "p2", { type: "lie_down", equipment: b }).ok).toBe(false);
    expect(viewFor(lying, "p2").actions.some((a) => a.type === "lie_down" && a.equipment === b)).toBe(false);
    const up = must(applyAction(lying, "p1", { type: "get_up" }));
    expect(applyAction(up, "p2", { type: "lie_down", equipment: b }).ok).toBe(true);
    const dead = structuredClone(lying);
    dead.players[1]!.alive = false;
    expect(applyAction(dead, "p2", { type: "lie_down", equipment: b }).ok).toBe(true);
  });

  it("get up removes it, and get up is illegal otherwise", () => {
    const s = ship();
    expect(applyAction(s, "p1", { type: "get_up" }).ok).toBe(false);
    const up = must(applyAction(must(applyAction(s, "p1", { type: "lie_down", equipment: bed(s) })), "p1", { type: "get_up" }));
    expect(up.players[1]!.modifiers).not.toContain("lying_down");
  });

  it("lying down and getting up are logged publicly in the room; getting up through another action is not", () => {
    const s = ship();
    s.players[3]!.room = "LABORATORY";
    const lying = must(applyAction(s, "p1", { type: "lie_down", equipment: bed(s) }));
    expect(lying.log.at(-1)).toMatchObject({ key: "laidDown", params: { name: lying.players[1]!.character } });
    const up = must(applyAction(lying, "p1", { type: "get_up" }));
    expect(up.log.at(-1)).toMatchObject({ key: "gotUp", params: { name: up.players[1]!.character } });
    const keys = (st: GameState, id: string) => viewFor(st, id).log.map((e) => e.key);
    expect(keys(up, "p2")).toEqual(expect.arrayContaining(["laidDown", "gotUp"]));
    expect(keys(up, "p3")).not.toContain("laidDown");
    expect(keys(up, "p3")).not.toContain("gotUp");
    const examined = must(applyAction(lying, "p1", { type: "examine", target: { kind: "equipment", id: bed(s) } }));
    expect(examined.log.some((e) => e.key === "gotUp")).toBe(false);
  });

  it("another action ends it, but ending your cycle does not", () => {
    const s = ship();
    const lying = must(applyAction(s, "p1", { type: "lie_down", equipment: bed(s) }));
    expect(must(applyAction(lying, "p1", { type: "ready" })).players[1]!.modifiers).toContain("lying_down");
    expect(must(applyAction(lying, "p1", { type: "examine", target: { kind: "equipment", id: bed(s) } })).players[1]!.modifiers).not.toContain("lying_down");
  });

  it("queuing an action gets you up at once, even behind one already under way", () => {
    const s = ship();
    const lying = must(applyAction(s, "p1", { type: "lie_down", equipment: bed(s) }));
    const examine = (): Action => ({ type: "examine", target: { kind: "equipment", id: bed(s) } });
    const busy = must(queueAction(lying, "p1", examine(), 1000));
    expect(busy.players[1]!.modifiers).not.toContain("lying_down");
    expect(busy.players[1]!.lyingIn).toBeUndefined();
    // Lying down again, then queueing behind the action under way: up before it even starts.
    const again = must(applyAction(busy, "p1", { type: "lie_down", equipment: bed(s) }));
    const waiting = must(queueAction(again, "p1", examine(), 1100));
    expect(waiting.players[1]!.queue).toHaveLength(1);
    expect(waiting.players[1]!.modifiers).not.toContain("lying_down");
  });

  it("queuing get_up completes and logs gotUp instead of dropping itself", () => {
    const s = ship();
    const lying = must(applyAction(s, "p1", { type: "lie_down", equipment: bed(s) }));
    const queued = must(queueAction(lying, "p1", { type: "get_up" }, 1000));
    expect(queued.players[1]!.current?.action).toEqual({ type: "get_up" });
    expect(queued.log.some((e) => e.key === "actionDropped")).toBe(false);
    const done = must(tick(queued, queued.players[1]!.current!.until));
    expect(done.players[1]!.modifiers).not.toContain("lying_down");
    expect(done.log.at(-1)).toMatchObject({ key: "gotUp", actor: "p1" });
  });

  it("moving to another room gets you up", () => {
    const s = ship();
    const to = s.config.rooms.BEDROOM_A![0]!;
    const lying = must(applyAction(s, "p1", { type: "lie_down", equipment: bed(s) }));
    const moved = must(applyAction(lying, "p1", { type: "move", to }));
    expect(moved.players[1]!.modifiers).not.toContain("lying_down");
    expect(moved.players[1]!.lyingIn).toBeUndefined();
  });

  it("shows which bed you lie in to the room, and to nobody elsewhere", () => {
    const s = ship();
    const lying = must(applyAction(s, "p1", { type: "lie_down", equipment: bed(s) }));
    expect(viewFor(lying, "p2").players.find((p) => p.id === "p1")!.lying).toBe(bed(s));
    expect(viewFor(lying, "p1").you.lyingIn).toBe(bed(s));
    lying.players[2]!.room = "CORRIDOR_C";
    expect(viewFor(lying, "p2").players.find((p) => p.id === "p1")!.lying).toBeUndefined();
    const up = must(applyAction(lying, "p1", { type: "get_up" }));
    expect(viewFor(up, "p0").players.find((p) => p.id === "p1")!.lying).toBeUndefined();
    expect(viewFor(up, "p1").you.lyingIn).toBeUndefined();
  });

  it("parses from client messages", () => {
    expect(parseGameMessage(JSON.stringify({ type: "action", action: { type: "lie_down", equipment: "x" } }))).not.toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "action", action: { type: "get_up" } }))).not.toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "action", action: { type: "lie_down" } }))).toBeNull();
  });
});

describe("dragged from bed on assault", () => {
  const beds = (s: GameState) => s.equipment.BEDROOM_A!.filter((e) => e.type === "BED").map((e) => e.id);

  it("punching a lying player drags them out of bed on hit or miss and logs publicly in the room", () => {
    for (const successChance of [1, 0]) {
      const s = createGame(seats, testConfig({ maxAp: 99, startAp: 10, manualCycles: true, punch: { successChance } }), 3);
      s.players.forEach((p) => (p.room = "BEDROOM_A"));
      s.players[3]!.room = "LABORATORY";
      const lying = mustApply(s, "p1", { type: "lie_down", equipment: bed(s) });
      const punched = mustApply(lying, "p0", { type: "punch", target: "p1" });
      expect(player(punched, "p1").lyingIn).toBeUndefined();
      expect(player(punched, "p1").modifiers).not.toContain("lying_down");
      expect(punched.log.slice(lying.log.length)).toContainEqual(
        expect.objectContaining({ key: "draggedFromBed", room: "BEDROOM_A", visibleTo: "all", params: { name: player(s, "p1").character } }),
      );
      expect(viewFor(punched, "p2").log.some((e) => e.key === "draggedFromBed")).toBe(true);
      expect(viewFor(punched, "p3").log.some((e) => e.key === "draggedFromBed")).toBe(false);
    }
  });

  it("torture (interrogate) drags a lying player out of bed", () => {
    const s = ship();
    player(s, "p0").skills.push("torturer");
    const lying = mustApply(s, "p1", { type: "lie_down", equipment: bed(s) });
    const tortured = mustApply(lying, "p0", { type: "interrogate", target: "p1" });
    expect(player(tortured, "p1").lyingIn).toBeUndefined();
    expect(player(tortured, "p1").modifiers).not.toContain("lying_down");
    expect(tortured.log.slice(lying.log.length)).toContainEqual(
      expect.objectContaining({ key: "draggedFromBed", room: "BEDROOM_A", visibleTo: "all", params: { name: player(s, "p1").character } }),
    );
  });

  it("weapon attacks drag a lying target out of bed on hit or miss", () => {
    for (const accuracy of [1, 0]) {
      const s = createGame(seats, testConfig({ maxAp: 99, startAp: 10, manualCycles: true, weapons: { types: { knife: { accuracy } } } }), 3);
      s.players.forEach((p) => (p.room = "BEDROOM_A"));
      const knife = produceItem(s, player(s, "p0"), "knife").item;
      const lying = mustApply(s, "p1", { type: "lie_down", equipment: bed(s) });
      const attacked = mustApply(lying, "p0", { type: "attack", weapon: knife.id, target: "p1" });
      expect(player(attacked, "p1").lyingIn).toBeUndefined();
      expect(player(attacked, "p1").modifiers).not.toContain("lying_down");
      expect(attacked.log.slice(lying.log.length)).toContainEqual(
        expect.objectContaining({ key: "draggedFromBed", room: "BEDROOM_A", visibleTo: "all", params: { name: player(s, "p1").character } }),
      );
    }
  });

  it("a grenade drags every other lying player in the room out of bed", () => {
    const s = ship();
    const [b1, b2] = beds(s);
    const grenade = produceItem(s, player(s, "p0"), "grenade").item;
    let lying = mustApply(s, "p1", { type: "lie_down", equipment: b1! });
    lying = mustApply(lying, "p2", { type: "lie_down", equipment: b2! });
    const blasted = mustApply(lying, "p0", { type: "attack", weapon: grenade.id });
    for (const id of ["p1", "p2"]) {
      expect(player(blasted, id).lyingIn).toBeUndefined();
      expect(player(blasted, id).modifiers).not.toContain("lying_down");
      expect(blasted.log.slice(lying.log.length)).toContainEqual(
        expect.objectContaining({ key: "draggedFromBed", room: "BEDROOM_A", visibleTo: "all", params: { name: player(s, id).character } }),
      );
    }
  });

  it("a hostile NPC punch drags a lying player out of bed", () => {
    const s = ship();
    const lying = mustApply(s, "p1", { type: "lie_down", equipment: bed(s) });
    const h = spawnHostile(lying, INTRUDER, "BEDROOM_A");
    const intruder = hostileKinds()[INTRUDER]!;
    const punch = intruder.options(lying, h).find((o) => o.data.type === "punch" && o.data.target === "p1")!;
    const before = lying.log.length;
    intruder.perform(lying, h, punch);
    expect(player(lying, "p1").lyingIn).toBeUndefined();
    expect(player(lying, "p1").modifiers).not.toContain("lying_down");
    expect(lying.log.slice(before)).toContainEqual(
      expect.objectContaining({ key: "draggedFromBed", room: "BEDROOM_A", visibleTo: "all", params: { name: player(lying, "p1").character } }),
    );
  });

  it("covert aggressive actions do not drag a lying victim out of bed", () => {
    const s = ship();
    const mush = s.players.find((p) => p.role === "mush")!;
    const human = s.players.find((p) => p.role === "human")!;
    mush.spores = 1;
    const lying = mustApply(s, human.id, { type: "lie_down", equipment: bed(s) });
    const spiked = mustApply(lying, mush.id, { type: "spike", target: human.id });
    expect(player(spiked, human.id).lyingIn).toBe(bed(s));
    expect(player(spiked, human.id).modifiers).toContain("lying_down");
    expect(spiked.log.slice(lying.log.length).some((e) => e.key === "draggedFromBed")).toBe(false);
  });

  it("a fatal assault clears the bed state without logging draggedFromBed", () => {
    const s = createGame(seats, testConfig({ maxAp: 99, startAp: 10, manualCycles: true, punch: { successChance: 1 } }), 3);
    s.players.forEach((p) => (p.room = "BEDROOM_A"));
    player(s, "p1").hp = 1;
    const lying = mustApply(s, "p1", { type: "lie_down", equipment: bed(s) });
    const killed = mustApply(lying, "p0", { type: "punch", target: "p1" });
    expect(player(killed, "p1").alive).toBe(false);
    expect(player(killed, "p1").lyingIn).toBeUndefined();
    expect(player(killed, "p1").modifiers).not.toContain("lying_down");
    expect(killed.log.slice(lying.log.length).some((e) => e.key === "draggedFromBed")).toBe(false);
  });

  it("throwing a lying player out of the room does not double-log draggedFromBed", () => {
    const s = ship();
    player(s, "p0").skills.push("wrestler");
    const to = s.config.rooms.BEDROOM_A![0]!;
    const lying = mustApply(s, "p1", { type: "lie_down", equipment: bed(s) });
    const thrown = mustApply(lying, "p0", { type: "throw_out", target: "p1", to });
    expect(player(thrown, "p1").lyingIn).toBeUndefined();
    expect(thrown.log.slice(lying.log.length).some((e) => e.key === "draggedFromBed")).toBe(false);
  });

  it("a ninja punching a lying player still logs draggedFromBed with the victim's name", () => {
    const s = createGame(seats, testConfig({ maxAp: 99, startAp: 10, manualCycles: true, punch: { successChance: 1 } }), 3);
    s.players.forEach((p) => (p.room = "BEDROOM_A"));
    const mush = s.players.find((p) => p.role === "mush")!;
    const human = s.players.find((p) => p.role === "human")!;
    mush.skills.push("ninja");
    let st = mustApply(s, mush.id, { type: "become_ninja" });
    st = mustApply(st, human.id, { type: "lie_down", equipment: bed(s) });
    const punched = mustApply(st, mush.id, { type: "punch", target: human.id });
    expect(punched.log.slice(st.log.length)).toContainEqual(
      expect.objectContaining({ key: "draggedFromBed", room: "BEDROOM_A", visibleTo: "all", params: { name: human.character } }),
    );
  });
});
