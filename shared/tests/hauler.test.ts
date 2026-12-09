import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { addDisease } from "../src/diseases.ts";
import { itemsIn, produceItem, spawnInRoom } from "../src/items.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import { CHARACTER_SKILLS, SKILL_BOOK_WEIGHTS, SKILL_STATUS } from "../src/skills.ts";
import type { GameState } from "../src/types.ts";
import { costOf, mustApply, offered, player, testConfig } from "./support.ts";

function ship(seed = 1): GameState {
  const state = createGame(
    [
      { id: "p0", name: "Derek", isBot: false, character: "derek" },
      { id: "p1", name: "Ian", isBot: false, character: "ian" },
    ],
    testConfig(),
    seed,
    { p1: "mush" },
  );
  const p0 = player(state, "p0");
  player(state, "p1").room = p0.room;
  return state;
}

describe("Hauler (hauler)", () => {
  it("pins the default config, Derek's skill list, book weight, and status", () => {
    expect(DEFAULT_CONFIG.hauler.extraInventorySlots).toBe(1);
    expect(CHARACTER_SKILLS.derek).toContain("hauler");
    expect(SKILL_BOOK_WEIGHTS.hauler).toBe(2);
    expect(SKILL_STATUS.hauler).toBe("full");
  });

  it("can be picked by Derek and adds one inventory slot", () => {
    let state = ship();
    const baseSlots = state.config.inventorySlots;
    expect(viewFor(state, "p0").inventorySlots).toBe(baseSlots);

    state = mustApply(state, "p0", { type: "pick_skill", skill: "hauler" });
    expect(player(state, "p0").skills).toContain("hauler");
    const cap = baseSlots + state.config.hauler.extraInventorySlots;
    expect(viewFor(state, "p0").inventorySlots).toBe(cap);

    const room = player(state, "p0").room;
    spawnInRoom(state, room, "ration", cap + 1);
    const ids = itemsIn(state, { kind: "room", id: room }).map((i) => i.id);

    for (let i = 0; i < cap; i++) {
      state = mustApply(state, "p0", { type: "take", item: ids[i]! });
    }
    expect(itemsIn(state, { kind: "player", id: "p0" })).toHaveLength(cap);

    // One more item exceeds capacity and leaves state unchanged.
    const extraId = ids[cap]!;
    const blocked = applyAction(state, "p0", { type: "take", item: extraId });
    expect(blocked.ok).toBe(false);
    expect(itemsIn(state, { kind: "player", id: "p0" })).toHaveLength(cap);
  });

  it("removes the heavy-item MP penalty when moving", () => {
    let state = ship();
    const p0 = player(state, "p0");
    produceItem(state, p0, "machine_gun");
    const firstMove = offered(state, "p0").find((a) => a.type === "move")!;
    const target = firstMove.to;

    // Without Hauler: move costs base + heavy penalty.
    expect(costOf(state, "p0", { type: "move", to: target })?.mp).toBe(state.config.movement.mpPerMove + state.config.heavy.mpPenalty);

    // With Hauler: heavy-item penalty is waived.
    state = mustApply(state, "p0", { type: "pick_skill", skill: "hauler" });
    expect(costOf(state, "p0", { type: "move", to: target })?.mp).toBe(state.config.movement.mpPerMove);

    const mpBefore = player(state, "p0").mp;
    state = mustApply(state, "p0", { type: "move", to: target });
    expect(player(state, "p0").room).toBe(target);
    expect(player(state, "p0").mp).toBe(mpBefore - state.config.movement.mpPerMove);
  });

  it("works from the book slot too (apprentron)", () => {
    const state = ship();
    const p1 = player(state, "p1");
    p1.bookSkill = "hauler";
    produceItem(state, p1, "machine_gun");

    expect(viewFor(state, "p1").inventorySlots).toBe(state.config.inventorySlots + state.config.hauler.extraInventorySlots);
    expect(costOf(state, "p1", { type: "move" })?.mp).toBe(state.config.movement.mpPerMove);
  });

  it("still respects Broken Shoulder's heavy-item block and does not grant Throw Out", () => {
    let state = ship();
    state = mustApply(state, "p0", { type: "pick_skill", skill: "hauler" });
    const room = player(state, "p0").room;
    spawnInRoom(state, room, "machine_gun");
    const heavy = itemsIn(state, { kind: "room", id: room })[0]!;
    addDisease(state, player(state, "p0"), "broken_shoulder_injury");

    const takeRes = applyAction(state, "p0", { type: "take", item: heavy.id });
    expect(takeRes.ok).toBe(false);
    expect(offered(state, "p0").filter((a) => a.type === "throw_out")).toHaveLength(0);
  });

  it("does not leak Derek's inventory or extra slot count to another player's view", () => {
    let state = ship();
    state = mustApply(state, "p0", { type: "pick_skill", skill: "hauler" });
    produceItem(state, player(state, "p0"), "knife");

    const otherView = viewFor(state, "p1");
    expect(otherView.inventorySlots).toBe(state.config.inventorySlots);
    expect(otherView.inventory).toHaveLength(0);
    const derekSummary = otherView.players.find((p) => p.id === "p0");
    expect(derekSummary).toBeDefined();
    expect("inventory" in derekSummary!).toBe(false);
    expect("inventorySlots" in derekSummary!).toBe(false);
  });
});
