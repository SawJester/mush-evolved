import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ACTIONS, type ActionType } from "../src/actions.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { isMushSkill, isSkill } from "../src/skills.ts";
import type { GameConfig } from "../src/types.ts";
import { wikiUrl } from "../src/wiki.ts";
import {
  WIKI_ACTION_KINDS,
  WIKI_ACTION_NOTES,
  WIKI_ACTION_SOURCES,
  WIKI_ACTION_VARIANTS,
  WIKI_ACTION_VISIBILITY_PAGE,
  WIKI_ACTIONS_LEFT_OUT,
  wikiActionRows,
  wikiVisibilityFacts,
} from "../src/wikiActions.ts";
import { wikiEquipmentPage, wikiItemPage } from "../src/wikiCatalog.ts";

const TYPES = Object.keys(ACTIONS) as ActionType[];
const src = (path: string) => readFileSync(fileURLToPath(new URL(`../src/${path}`, import.meta.url)), "utf8");

/** Each action type's source file, from the registry's own imports in actions.ts. */
function actionFiles(): Record<string, string> {
  const registry = src("actions.ts");
  const fileOf = new Map<string, string>();
  for (const [, names, file] of registry.matchAll(/import \{([^}]*)\} from "\.\/(actions\/\w+\.ts)"/g)) {
    for (const name of names!.split(",")) fileOf.set(name.trim().replace(/^type /, ""), file!);
  }
  return Object.fromEntries([...registry.matchAll(/^ {2}(\w+): new (\w+)\(/gm)].map(([, type, cls]) => [type, fileOf.get(cls!)!]));
}

const FILES = actionFiles();
const code = (type: ActionType) => src(FILES[type]!).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const CALLS = { logPublic: "public", logPrivate: "private", logSecret: "secret", logSecretIn: "secret", logCovert: "covert", neronAnnounce: "neron", pushLog: "raw" } as const;

/** The kinds of line an action's file writes itself, sorted: "private public", or "" for none. */
const linesOf = (type: ActionType) => [...new Set([...code(type).matchAll(/\b(log(?:Public|Private|SecretIn|Secret|Covert)|neronAnnounce|pushLog)\(/g)].map(([, call]) => CALLS[call as keyof typeof CALLS]))].sort().join(" ");

const NOTE = "note";
/**
 * Every action whose file writes something other than lines of its own kind: exactly what it writes, and either `NOTE`
 * (the page says so, `WIKI_ACTION_NOTES`) or why the page needs no note. When this fails, read the action's log calls:
 * fix the kind or the line, or explain the difference here and, if others learn something else, on the page.
 */
const DIFFERENT: Partial<Record<ActionType, readonly [lines: string, why: string]>> = {
  anathema: ["private public", "The private line tells the Persecutor's previous Outcast that their status ended."],
  apprenticeship: ["", NOTE],
  become_genius: ["", "No line at all: private."],
  cancel_plan: ["", NOTE],
  claim_slot: ["", NOTE],
  compute_eden: ["private public", NOTE],
  consume: ["private secret", "The private line tells the player how a drug worked on them."],
  contact_sol: ["neron private", NOTE],
  delog: ["", NOTE],
  dismantle: ["private public", NOTE],
  divert: ["", NOTE],
  eject: ["", "No line at all: private."],
  expo_plan: ["", "No line at all: private."],
  extinguish: ["private public", NOTE],
  extinguish_manually: ["private public", NOTE],
  get_up: ["private public", NOTE],
  icarus_takeoff: ["", NOTE],
  land_on_planet: ["private", NOTE],
  leave_icarus: ["", "`leaveIcarus` (expeditions.ts) writes the public line."],
  leave_orbit: ["neron public", NOTE],
  lie_down: ["private public", NOTE],
  mark_done: ["", NOTE],
  mass_mouldering: ["private secret", NOTE],
  neron_depress: ["covert neron", NOTE],
  pick_skill: ["", NOTE],
  premonition: ["", "`revealHistory` (history.ts) writes the private lines."],
  public_projection: ["private public", "The private line tells a viewer who has already seen the show that it does nothing."],
  query_pheromodem: ["private public", NOTE],
  renovate: ["private public", NOTE],
  repair: ["private public", NOTE],
  repair_hull: ["private public", NOTE],
  repair_pilgred: ["neron private public", NOTE],
  report_door: ["neron", NOTE],
  report_equipment: ["neron", NOTE],
  report_fire: ["neron", NOTE],
  research: ["private public", NOTE],
  reset_skills: ["", "No line at all: private."],
  return_to_sol: ["", NOTE],
  sabotage_expedition: ["", "No line at all: private."],
  scan_planet: ["private public", NOTE],
  set_bios: ["neron private", NOTE],
  sneaky_shower: ["", NOTE],
  spike: ["covert private", "The private line tells the Mush that a target with the Immunity trait wasn't contaminated."],
  spoil_research: ["", NOTE],
  stop_watching: ["", "No line at all: private."],
  takeoff: ["private public", "The private line tells the pilot what a rough takeoff cost them."],
  travel: ["neron public", NOTE],
  travel_to_eden: ["", NOTE],
  turret_attack: ["private public", NOTE],
  u_turn: ["", NOTE],
  vaccinate: ["private public", NOTE],
  watch: ["", "No line at all: private."],
  withdraw_slot: ["", NOTE],
};

describe("wiki action visibility page (#918)", () => {
  const rows = wikiActionRows();

  it("lists every action once, or says why not", () => {
    expect([...rows.map((r) => r.action), ...Object.keys(WIKI_ACTION_VARIANTS), ...Object.keys(WIKI_ACTIONS_LEFT_OUT)].sort()).toEqual([...TYPES].sort());
    for (const why of Object.values(WIKI_ACTIONS_LEFT_OUT)) expect(why).not.toBe("");
  });

  it("puts a variant only on the row of an action like it", () => {
    for (const [variant, action] of Object.entries(WIKI_ACTION_VARIANTS) as [ActionType, ActionType][]) {
      expect(rows.some((r) => r.action === action)).toBe(true);
      const { visibility, mushOnly, tags } = ACTIONS[action];
      expect(ACTIONS[variant], variant).toMatchObject({ visibility, mushOnly, tags });
    }
  });

  it("takes each action's kind and marks from the rules", () => {
    for (const row of rows) {
      const def = ACTIONS[row.action];
      expect(row.kind).toBe(def.visibility);
      expect(WIKI_ACTION_KINDS).toContain(row.kind);
      expect(row.alarm).toBe(def.tags.includes("spore"));
    }
    expect(rows.filter((r) => r.alarm).length).toBeGreaterThan(0);
  });

  it("marks every action that refuses a human as Mush-only", () => {
    // Pick a skill refuses a human only for a Mush skill.
    for (const row of rows) if (row.action !== "pick_skill" && code(row.action).includes('"not_mush"')) expect(row.mush, row.action).toBe(true);
  });

  it("explains every action whose own log lines differ from its kind", () => {
    const found = Object.fromEntries(
      TYPES.filter((type) => !(type in WIKI_ACTIONS_LEFT_OUT) && linesOf(type) !== ACTIONS[type].visibility).map((type) => [type, linesOf(type)]),
    );
    expect(found).toEqual(Object.fromEntries(Object.entries(DIFFERENT).map(([type, [lines]]) => [type, lines])));
    for (const [type, [, why]] of Object.entries(DIFFERENT)) if (why === NOTE) expect(WIKI_ACTION_NOTES, type).toHaveProperty(type);
  });

  it("names the skill of every action that needs one", () => {
    for (const row of rows) {
      if (code(row.action).includes('"no_skill"')) expect(row.skills, row.action).not.toEqual([]);
    }
    for (const skill of rows.flatMap((r) => r.skills)) expect(isSkill(skill) || isMushSkill(skill), skill).toBe(true);
    for (const type of Object.keys(WIKI_ACTION_SOURCES)) expect(rows.map((r) => r.action)).toContain(type);
  });

  it("links only to items and equipment with a page", () => {
    for (const row of rows) {
      for (const type of row.items) expect(wikiItemPage("en", { type }), type).toBeDefined();
      for (const type of row.equipment) expect(wikiEquipmentPage("en", type), type).toBeDefined();
    }
    expect(wikiUrl("fr", "mechanics", WIKI_ACTION_VISIBILITY_PAGE)).toBe("/wiki/fr/mechanics/action_visibility/");
  });

  it("reads what Nimble mode leaves alone and Observant's chance from the rules", () => {
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.observant.revealChance = 0.4;
    expect(wikiVisibilityFacts(config)).toEqual({ observantChance: 0.4, nimbleExceptions: ["return_to_sol", "travel_to_eden", "travel", "leave_orbit"] });
  });
});
