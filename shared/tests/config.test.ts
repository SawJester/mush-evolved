import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, PRESELECTION, resolveConfig } from "../src/config.ts";
import type { ConfigOverrides } from "../src/types.ts";
import { ACTIONS_CONFIG } from "../src/config/actions.ts";
import { BOTANY_CONFIG } from "../src/config/botany.ts";
import { COMBAT_CONFIG } from "../src/config/combat.ts";
import { CORE_CONFIG } from "../src/config/core.ts";
import { CREATURES_CONFIG } from "../src/config/creatures.ts";
import { DISEASES_CONFIG } from "../src/config/diseases.ts";
import { EXPEDITION_CONFIG } from "../src/config/expedition.ts";
import { GLORY_CONFIG } from "../src/config/glory.ts";
import { INCIDENTS_CONFIG } from "../src/config/incidents.ts";
import { ITEMS_CONFIG } from "../src/config/items.ts";
import { MUSH_CONFIG } from "../src/config/mush.ts";
import { PROJECTS_CONFIG } from "../src/config/projects.ts";
import { SHIP_SETUP_CONFIG } from "../src/config/shipSetup.ts";
import { SKILLS_CONFIG } from "../src/config/skills.ts";
import { SPACE_CONFIG } from "../src/config/space.ts";
import { TRAITS_CONFIG } from "../src/config/traits.ts";

describe("resolveConfig", () => {
  it("is DEFAULT_CONFIG without overrides, with no pre-selection", () => {
    expect(resolveConfig()).toEqual(DEFAULT_CONFIG);
    expect(resolveConfig({})).toEqual(DEFAULT_CONFIG);
    expect(resolveConfig({}).preselection).toBeNull();
  });

  it("replaces only the overridden fields", () => {
    expect(resolveConfig({ mushCount: 1 })).toEqual({ ...DEFAULT_CONFIG, mushCount: 1 });
    expect(resolveConfig({ manualCycles: true })).toEqual({ ...DEFAULT_CONFIG, manualCycles: true });
  });

  it("derives the cycles per day from the cycle length: a day is always 24 hours (#230)", () => {
    expect(DEFAULT_CONFIG.cycleHours * DEFAULT_CONFIG.cyclesPerDay).toBe(24);
    expect(resolveConfig({ cycleHours: 1 })).toEqual({ ...DEFAULT_CONFIG, cycleHours: 1, cyclesPerDay: 24 });
    expect(resolveConfig({ cycleHours: 6 })).toEqual({ ...DEFAULT_CONFIG, cycleHours: 6, cyclesPerDay: 4 });
  });

  it("uses a pre-selection override whole", () => {
    const rules = { ...PRESELECTION, seats: 16, endsOn: { day: 5, cycle: 1 } };
    expect(resolveConfig({ preselection: rules }).preselection).toEqual(rules);
  });

  it("ignores keys it doesn't know, at both levels", () => {
    const o = { mushCount: 1, cyclesPerDay: 2, preselection: { ...PRESELECTION, seats: 5, extra: true } } as ConfigOverrides;
    const config = resolveConfig(o);
    expect(config).toEqual({ ...DEFAULT_CONFIG, mushCount: 1, preselection: { ...PRESELECTION, seats: 5 } });
    expect(config.preselection).not.toHaveProperty("extra");
  });

  it("freezes DEFAULT_CONFIG and returns a fresh top-level object on each resolve", () => {
    expect(Object.isFrozen(DEFAULT_CONFIG)).toBe(true);
    const a = resolveConfig({ mushCount: 1 });
    const b = resolveConfig({ mushCount: 1 });
    expect(a).not.toBe(DEFAULT_CONFIG);
    expect(a).not.toBe(b);
    expect(a.maxAp).toBe(DEFAULT_CONFIG.maxAp);
  });

  it("deep-freezes what it returns, including the parts it builds from overrides", () => {
    const c = resolveConfig({ cheatRoom: true, preselection: PRESELECTION });
    expect(Object.isFrozen(c)).toBe(true);
    expect(Object.isFrozen(c.preselection)).toBe(true);
    expect(Object.isFrozen(c.preselection!.endsOn)).toBe(true);
    expect(Object.isFrozen(c.rooms)).toBe(true);
    expect(Object.isFrozen(c.equipment)).toBe(true);
    expect(() => {
      (c as { mushCount: number }).mushCount = 3;
    }).toThrow(TypeError);
  });
});

describe("config sections", () => {
  // DEFAULT_CONFIG spreads these, so a key in two of them would be silently overwritten by the later one.
  const SECTIONS: Record<string, object> = { actions: ACTIONS_CONFIG, botany: BOTANY_CONFIG, combat: COMBAT_CONFIG, core: CORE_CONFIG, creatures: CREATURES_CONFIG, diseases: DISEASES_CONFIG, expedition: EXPEDITION_CONFIG, glory: GLORY_CONFIG, incidents: INCIDENTS_CONFIG, items: ITEMS_CONFIG, mush: MUSH_CONFIG, projects: PROJECTS_CONFIG, shipSetup: SHIP_SETUP_CONFIG, skills: SKILLS_CONFIG, space: SPACE_CONFIG, traits: TRAITS_CONFIG };

  it("put each top-level key in exactly one file, and together make up DEFAULT_CONFIG", () => {
    const owner = new Map<string, string>();
    const twice: string[] = [];
    for (const [file, section] of Object.entries(SECTIONS))
      for (const key of Object.keys(section)) {
        if (owner.has(key)) twice.push(`${key}: ${owner.get(key)} and ${file}`);
        owner.set(key, file);
      }
    expect(twice).toEqual([]);
    expect([...owner.keys()].sort()).toEqual(Object.keys(DEFAULT_CONFIG).sort());
  });
});
