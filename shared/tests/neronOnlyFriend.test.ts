import { describe, expect, it } from "vitest";
import { cpuPriorityBonus, neronFriendAboard } from "../src/bios.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { offeredProjects } from "../src/projectEffects.ts";
import { projectProgressConfig } from "../src/projects.ts";
import { tokenBase } from "../src/relay.ts";
import { RESEARCH_IDS, RESEARCH_REQUIRES, RESEARCH_SKILLS, researchProgressConfig } from "../src/research.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { clone, makeSeats, must, noHunters, noIncidents, player } from "./support.ts";

const TERMINAL = "NEXUS_ROOM:NERON_BIOS_TERM";
const CORE = "NEXUS_ROOM:NERON_CORE";
const ASTRO = "COMMAND_CENTER:ASTRO_MODULE";

/** Three players in the Nexus with no skills; p2 is NERON's Only Friend, p0 the NERON Admin. */
function ship(seed = 7): GameState {
  const s = createGame(makeSeats(3), noIncidents(noHunters(DEFAULT_CONFIG)), seed);
  for (const p of s.players) {
    p.room = "NEXUS_ROOM";
    p.skills = [];
  }
  player(s, "p2").skills = ["neron_only_friend"];
  s.titles.neron_admin = "p0";
  return s;
}

const mkPlanet = (id: string) =>
  ({
    id,
    name: "Astra",
    position: { direction: "north", distance: 2 },
    sectors: ["FOREST", "MOUNTAIN", "SWAMP", "DESERT", "OCEAN", "HYDROCARBON"].map((tag) => ({ tag, known: false })),
  }) as never;

describe("NERON's Only Friend", () => {
  it("pins the confirmed numbers", () => {
    expect([DEFAULT_CONFIG.bios.friendCpuPriorityBonus, DEFAULT_CONFIG.bios.friendAstroSectorChance]).toEqual([1, 0.33]);
  });

  it("is in effect only while a holder is alive and not on a planet or in space, Mush included", () => {
    const s = ship();
    expect(neronFriendAboard(s)).toBe(true);
    player(s, "p2").role = "mush";
    expect(neronFriendAboard(s)).toBe(true);
    player(s, "p2").room = "LOST:pl-0";
    expect(neronFriendAboard(s)).toBe(false);
    // Out in space after ejecting (#390) is off the ship too.
    player(s, "p2").room = "SPACE:p2";
    expect(neronFriendAboard(s)).toBe(false);
    const dead = ship();
    player(dead, "p2").alive = false;
    expect(neronFriendAboard(dead)).toBe(false);
    const none = ship();
    player(none, "p2").skills = [];
    expect(neronFriendAboard(none)).toBe(false);
  });

  it("adds its bonus on top of a matching projects or research priority only", () => {
    const s = ship();
    const { cpuPriorityBonus: base, friendCpuPriorityBonus: extra } = s.config.bios;
    s.bios.cpu_priority = "projects";
    expect([cpuPriorityBonus(s, "projects"), cpuPriorityBonus(s, "research")]).toEqual([base + extra, 0]);
    s.bios.cpu_priority = "research";
    expect([cpuPriorityBonus(s, "projects"), cpuPriorityBonus(s, "research")]).toEqual([0, base + extra]);
    s.bios.cpu_priority = "none";
    expect([cpuPriorityBonus(s, "projects"), cpuPriorityBonus(s, "research")]).toEqual([0, 0]);
    player(s, "p2").room = "LOST:pl-0";
    s.bios.cpu_priority = "projects";
    expect(cpuPriorityBonus(s, "projects")).toBe(base);

    // Research samples carry the bigger bonus.
    const lab = ship();
    for (const p of lab.players) p.room = "LABORATORY";
    lab.bios.cpu_priority = "research";
    const research = RESEARCH_IDS.find((id) => !RESEARCH_REQUIRES[id])!;
    const b = tokenBase(researchProgressConfig(lab.config.research.progress, research), player(lab, "p0"), RESEARCH_SKILLS);
    const after = must(applyAction(lab, "p0", { type: "research", equipment: "LABORATORY:RESEARCH_LAB", research }));
    expect(after.relay.research[research]?.pending[0]).toMatchObject({ base: b, flat: base + extra });
  });

  it("gives every NERON project contribution the top of its range, keeping the streak penalty", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const s = ship(seed);
      const proj = offeredProjects(s)[0]!;
      const cfg = projectProgressConfig(s.config.project.progress, proj);
      const b = tokenBase(cfg, player(s, "p0"), []);
      const top = (min: number) => min + (min >> 1);
      expect(viewFor(s, "p0").relay.projects[proj]?.gain).toEqual({ min: top(b), max: top(b) });

      const first = must(applyAction(s, "p0", { type: "project", equipment: CORE, project: proj }));
      expect(first.projects[proj]).toBe(top(b));
      // The same player again: the range drops by the streak penalty, and the gain is still its top.
      const penalized = Math.max(0, b - cfg.relayPenalty);
      expect(viewFor(first, "p0").relay.projects[proj]?.gain).toEqual({ min: top(penalized), max: top(penalized) });
      const second = must(applyAction(first, "p0", { type: "project", equipment: CORE, project: proj }));
      expect(second.projects[proj]).toBe(top(b) + top(penalized));
      // No RNG drawn for the maxed roll.
      expect(second.rng).toBe(s.rng);
    }
  });

  it("with projects priority, a maxed contribution gains exactly the priority bonus more (1% + 1%), not 1.5× it", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const s = ship(seed);
      const proj = offeredProjects(s)[0]!;
      const plain = must(applyAction(s, "p0", { type: "project", equipment: CORE, project: proj })).projects[proj]!;
      s.bios.cpu_priority = "projects";
      const boosted = must(applyAction(s, "p0", { type: "project", equipment: CORE, project: proj })).projects[proj]!;
      const bonus = s.config.bios.cpuPriorityBonus + s.config.bios.friendCpuPriorityBonus;
      expect(boosted - plain).toBe(bonus);
      expect(viewFor(s, "p0").relay.projects[proj]?.gain).toEqual({ min: boosted, max: boosted });
    }
  });

  it("rolls normally while the holder is away on a planet", () => {
    const s = ship(3);
    player(s, "p2").room = "LOST:pl-0";
    const proj = offeredProjects(s)[0]!;
    const b = tokenBase(projectProgressConfig(s.config.project.progress, proj), player(s, "p0"), []);
    expect(viewFor(s, "p0").relay.projects[proj]?.gain).toEqual({ min: b, max: b + (b >> 1) });
  });

  it("with Astronavigation priority, sometimes reveals one more sector (seeded), and never without the holder", () => {
    const counts = new Set<number>();
    const base = 1 + DEFAULT_CONFIG.bios.astroExtraSectors;
    for (let seed = 1; seed <= 30; seed++) {
      const s = ship(seed);
      for (const p of s.players) p.room = "COMMAND_CENTER";
      s.planets.p0 = [mkPlanet("pl-0")];
      s.bios.cpu_priority = "astronavigation";
      const after = must(applyAction(s, "p0", { type: "analyze_planet", equipment: ASTRO, planet: "pl-0" }));
      counts.add(after.planets.p0![0]!.sectors.filter((x) => x.known).length);

      const away = clone(s);
      player(away, "p2").skills = [];
      const plain = must(applyAction(away, "p0", { type: "analyze_planet", equipment: ASTRO, planet: "pl-0" }));
      expect(plain.planets.p0![0]!.sectors.filter((x) => x.known)).toHaveLength(base);

      const otherPriority = clone(s);
      otherPriority.bios.cpu_priority = "projects";
      const none = must(applyAction(otherPriority, "p0", { type: "analyze_planet", equipment: ASTRO, planet: "pl-0" }));
      expect(none.planets.p0![0]!.sectors.filter((x) => x.known)).toHaveLength(1);
    }
    expect([...counts].sort()).toEqual([base, base + 1]);
  });

  it("lets the holder change CPU priority any number of times a day, still needing BIOS access", () => {
    let s = ship();
    // Without the NERON Admin title, the holder can't change it at all.
    const before = clone(s);
    expect(applyAction(s, "p2", { type: "set_bios", equipment: TERMINAL, option: "cpu_priority", value: "projects" }).ok).toBe(false);
    expect(s).toEqual(before);

    s.titles.neron_admin = "p2";
    for (const value of ["projects", "research", "astronavigation", "none"] as const) {
      s = must(applyAction(s, "p2", { type: "set_bios", equipment: TERMINAL, option: "cpu_priority", value }));
      expect(s.bios.cpu_priority).toBe(value);
    }

    // Others keep the daily limit.
    s.titles.neron_admin = "p0";
    s = must(applyAction(s, "p0", { type: "set_bios", equipment: TERMINAL, option: "cpu_priority", value: "projects" }));
    expect(applyAction(s, "p0", { type: "set_bios", equipment: TERMINAL, option: "cpu_priority", value: "research" }).ok).toBe(false);
  });
});
