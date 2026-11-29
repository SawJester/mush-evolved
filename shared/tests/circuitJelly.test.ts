import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { CIRCUIT_JELLY_ITEM } from "../src/itemIds.ts";
import { tokenBase } from "../src/relay.ts";
import { RESEARCH_IDS, RESEARCH_REQUIRES, RESEARCH_SKILLS, researchBonus, researchProgressConfig } from "../src/research.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState, ItemState } from "../src/types.ts";
import { makeSeats, must, player, testConfig } from "./support.ts";

// Printed Circuit Jelly (owner, 2026-11-29): each one on the Nexus floor adds 3 points to every research contribution, stacking.

const LAB = "LABORATORY:RESEARCH_LAB";
const NEXUS = "NEXUS_ROOM";
const research = RESEARCH_IDS.find((id) => !RESEARCH_REQUIRES[id])!;

function ship(): GameState {
  const s = createGame(makeSeats(2), testConfig(), 3);
  for (const p of s.players) {
    p.room = "LABORATORY";
    p.skills = [];
    p.modifiers = [];
  }
  return s;
}
const jelly = (s: GameState, id: string, at: ItemState["at"], extra: Partial<ItemState> = {}) => s.items.push({ id, type: CIRCUIT_JELLY_ITEM, at, ...extra });
const base = (s: GameState) => tokenBase(researchProgressConfig(s.config.research.progress, research), player(s, "p0"), RESEARCH_SKILLS);
const sampleBase = (s: GameState) => must(applyAction(s, "p0", { type: "research", equipment: LAB, research })).relay.research[research]!.pending[0]!.base;

describe("Printed Circuit Jelly", () => {
  it("adds 3 points per jelly, from the Nexus", () => {
    expect(DEFAULT_CONFIG.circuitJelly).toEqual({ room: NEXUS, researchBonus: 3 });
  });

  it("each jelly on the Nexus floor adds its bonus to research samples and to the lab's gain preview", () => {
    const per = DEFAULT_CONFIG.circuitJelly.researchBonus;
    const none = ship();
    expect(sampleBase(none)).toBe(base(none));

    const two = ship();
    jelly(two, "j1", { kind: "room", id: NEXUS });
    jelly(two, "j2", { kind: "room", id: NEXUS });
    expect(researchBonus(two)).toBe(2 * per);
    expect(sampleBase(two)).toBe(base(two) + 2 * per);
    expect(viewFor(two, "p0").relay.research[research]?.gain.min).toBe(base(two) + 2 * per);
  });

  it("stacks with BIOS research priority", () => {
    const s = ship();
    s.bios.cpu_priority = "research";
    jelly(s, "j1", { kind: "room", id: NEXUS });
    expect(sampleBase(s)).toBe(base(s) + s.config.bios.cpuPriorityBonus + s.config.circuitJelly.researchBonus);
  });

  it("doesn't count in the lab, carried, or hidden in the Nexus", () => {
    const s = ship();
    jelly(s, "lab", { kind: "room", id: "LABORATORY" });
    jelly(s, "held", { kind: "player", id: "p1" });
    player(s, "p1").room = NEXUS;
    jelly(s, "hidden", { kind: "room", id: NEXUS }, { hiddenBy: "p1" });
    expect(researchBonus(s)).toBe(0);
    expect(sampleBase(s)).toBe(base(s));
  });
});
