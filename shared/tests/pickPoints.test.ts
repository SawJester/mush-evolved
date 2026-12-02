import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { applyAction, createGame } from "../src/rules.ts";
import type { GameState, PlayerState } from "../src/types.ts";
import { makeSeats, must, player, testConfig } from "./support.ts";

// Owner, 2026-12-01: picking a skill that grants points each day grants double its daily amount at once.
const config = testConfig();

function pick(skill: string, setup?: (p: PlayerState) => void): { before: GameState; after: GameState } {
  const before = createGame(makeSeats(2), config, 1);
  player(before, "p0").cheats.push("anySkill");
  setup?.(player(before, "p0"));
  return { before, after: must(applyAction(before, "p0", { type: "pick_skill", skill })) };
}

describe("points on skill pick", () => {
  it("pins the multiple at 2 days' worth", () => {
    expect(DEFAULT_CONFIG.pickPointsDays).toBe(2);
  });

  it.each([
    ["gunman", "shoot", config.gunman.pointsPerDay],
    ["infantryman", "shoot", config.infantryman.pointsPerDay],
    ["physicist", "pilgred", config.pilgred.pointsPerDay],
    ["cook", "cook", config.cook.pointsPerDay],
    ["computer", "comp", config.computer.pointsPerDay],
    ["polymath", "comp", config.polymath.computerPointsPerDay],
    ["designer", "core", config.designer.pointsPerDay],
    ["engineer", "eng", config.engineer.pointsPerDay],
    ["botanic", "garden", config.botany.pointsPerDay],
    ["first_aid", "heal", config.heal.effect.nursePointsPerDay],
  ] as const)("%s grants double its daily %s points", (skill, resource, daily) => {
    const { before, after } = pick(skill);
    expect(player(after, "p0").resources[resource]).toBe(daily * config.pickPointsDays);
    expect(player(after, "p1").resources).toEqual(player(before, "p1").resources);
  });

  it("matches the examples: Shooter 4, Physicist 2, Chef 8", () => {
    expect(player(pick("gunman").after, "p0").resources.shoot).toBe(4);
    expect(player(pick("physicist").after, "p0").resources.pilgred).toBe(2);
    expect(player(pick("cook").after, "p0").resources.cook).toBe(8);
  });

  it("grants each kind for a skill with several (Maintenance Agent)", () => {
    const { eng, garden, cook } = config.maintenanceAgent.pointsPerDay;
    const d = config.pickPointsDays;
    expect(player(pick("maintenance_agent").after, "p0").resources).toMatchObject({ eng: eng * d, garden: garden * d, cook: cook * d });
  });

  it("stops at the cap", () => {
    const { after } = pick("gunman", (p) => (p.resources.shoot = config.gunman.capPoints - 1));
    expect(player(after, "p0").resources.shoot).toBe(config.gunman.capPoints);
  });

  it("caps Polymath's Computer points with its own bonus", () => {
    const cap = config.computer.capPoints + config.polymath.computerCapBonus;
    const { after } = pick("polymath", (p) => (p.resources.comp = cap - 1));
    expect(player(after, "p0").resources.comp).toBe(cap);
  });

  it("grants nothing for a skill without daily points", () => {
    const { before, after } = pick("creative");
    expect(player(after, "p0").resources).toEqual(player(before, "p0").resources);
  });
});
