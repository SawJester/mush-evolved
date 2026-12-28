import { describe, expect, it } from "vitest";
import { chatChannels } from "../src/chat.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { ITRACKIE_ITEM, REBEL_BLASTER_ITEM } from "../src/itemIds.ts";
import { itemsIn } from "../src/items.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import { CHARACTER_SKILLS, skillStatus } from "../src/skills.ts";
import type { Action, GameState } from "../src/types.ts";
import { makeSeats, mustApply, offered, pickSkill, player, testConfig } from "./support.ts";

// The Rebel skill (owner, 2026-12-07): a Rebel Blaster when picked, which only its owner fires and which stands in for
// an iTrackie for whoever carries it while it works. Its expedition parts (next sector, Divert, +1 strength and the
// Centauri bonus) are in expeditions.test.ts; the decoding bonus it no longer gives, in comms.test.ts.

function ship(): GameState {
  const s = createGame(makeSeats(4), testConfig(), 42);
  player(s, "p0").character = "paola";
  for (const p of s.players) {
    p.room = "REFECTORY";
    p.role = "human";
  }
  s.phase = "playing";
  // Nobody starts with an iTrackie, so only the blaster opens the channels.
  s.items = s.items.filter((i) => i.type !== ITRACKIE_ITEM);
  return s;
}

const blasterOf = (s: GameState, id: string) => itemsIn(s, { kind: "player", id }).find((i) => i.type === REBEL_BLASTER_ITEM);

describe("Rebel", () => {
  it("pins the Rebel Blaster's numbers and the skill status", () => {
    const { weapons } = DEFAULT_CONFIG;
    expect(weapons.types.rebel_blaster).toEqual({ ...weapons.types.blaster, expoStrength: 1 });
    expect(skillStatus("rebel")).toBe("full");
    expect(CHARACTER_SKILLS.paola).toContain("rebel");
  });

  it("spawns a Rebel Blaster owned by the taker", () => {
    const s = pickSkill(ship(), "p0", "rebel");
    expect(blasterOf(s, "p0")).toMatchObject({ owner: "p0", charges: DEFAULT_CONFIG.weapons.types.rebel_blaster!.charges });
  });

  it("only the owner can fire it", () => {
    let s = pickSkill(ship(), "p0", "rebel");
    const blaster = blasterOf(s, "p0")!;
    expect(offered(s, "p0").some((a) => a.type === "attack" && a.weapon === blaster.id)).toBe(true);
    s = mustApply(s, "p0", { type: "drop", item: blaster.id });
    s = mustApply(s, "p1", { type: "take", item: blaster.id });
    expect(offered(s, "p1").some((a) => a.type === "attack" && a.weapon === blaster.id)).toBe(false);
    const bad: Action = { type: "attack", weapon: blaster.id, target: "p0" };
    expect(applyAction(s, "p1", bad).ok).toBe(false);
  });

  it("gives whoever carries it, working, every channel an iTrackie gives; broken or dropped, none", () => {
    let s = pickSkill(ship(), "p0", "rebel");
    const blaster = blasterOf(s, "p0")!;
    const withITrackie = ship();
    withITrackie.items.push({ id: "it", type: ITRACKIE_ITEM, at: { kind: "player", id: "p2" }, owner: "p2" });
    const full = chatChannels(withITrackie, player(withITrackie, "p2"));
    expect(full).toContain("global");
    expect(chatChannels(s, player(s, "p0"))).toEqual(full);
    expect(chatChannels(s, player(s, "p1"))).not.toContain("global");
    // Anyone carrying it, not only the owner.
    s = mustApply(s, "p0", { type: "drop", item: blaster.id });
    expect(chatChannels(s, player(s, "p0"))).not.toContain("global");
    s = mustApply(s, "p1", { type: "take", item: blaster.id });
    expect(chatChannels(s, player(s, "p1"))).toContain("global");
    expect(viewFor(s, "p1").chatChannels).toContain("global");
    // Broken: no channels.
    s.items.find((i) => i.id === blaster.id)!.broken = true;
    expect(chatChannels(s, player(s, "p1"))).not.toContain("global");
  });
});
