// The Combat page's facts (#953): every weapon has a row, the numbers follow the config, every skill the source shows changing
// a fight is listed or left out with a reason, and what the page says about protection, points and guarding is what the
// rules do.

import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isBlocked } from "../src/actions/guard.ts";
import { rechargeGuns } from "../src/charges.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { PIRATE, spawnHostile } from "../src/hostiles.ts";
import { INCIDENT_IDS } from "../src/incidents.ts";
import { absorbHit } from "../src/modifiers.ts";
import { createGame } from "../src/rules.ts";
import { isMushSkill, isSkill } from "../src/skills.ts";
import type { GameConfig, GameState, ItemState } from "../src/types.ts";
import { wikiItemPage } from "../src/wikiCatalog.ts";
import { WIKI_COMBAT_PAGE, WIKI_FIGHT_SKILLS, WIKI_FIGHT_SKILLS_LEFT_OUT, wikiCombatNumbers, wikiPacifists, wikiWeaponRows } from "../src/wikiCombat.ts";
import { wikiIncidentMechanics, wikiMechanicsIncidents } from "../src/wikiMechanics.ts";
import { src } from "./actionSource.ts";
import { costOf, makeSeats, player, testConfig } from "./support.ts";

const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const filesIn = (folder: string) =>
  readdirSync(fileURLToPath(new URL(`../src/${folder}`, import.meta.url)))
    .filter((name) => name.endsWith(".ts"))
    .map((name) => ({ id: name.slice(0, -".ts".length), code: withoutComments(src(`${folder}/${name}`)) }));

/** Modifier hooks a fight goes through, and the weapons a skill hands out. */
const FIGHT_HOOKS =
  /\b(punchDamage|combatAbsorb|weaponOutcomeWeight|targetedSuccessRate|actionSucessRate|actionCost|roomActionCost|shootPointsPerDay|damageTaken)\b|_BLASTER_ITEM/;

/** Skills whose modifier uses a fight hook. */
const skillsWithHooks = () =>
  filesIn("modifiers/skills")
    .filter(({ id, code }) => id !== "index" && FIGHT_HOOKS.test(code))
    .map(({ id }) => id);

/** Skills an aggressive action, a Protect or a Ceasefire asks for. */
function skillsOfFightActions(): string[] {
  const actions = filesIn("actions").filter(({ id, code }) => id !== "action" && (code.includes('"aggressive"') || ["protect", "ceasefire"].includes(id)));
  const named = actions.flatMap(({ code }) => [...code.matchAll(/hasSkill\([^()]*, "(\w+)"\)/g)]);
  return named.map((match) => match[1]!);
}

const listed: readonly string[] = WIKI_FIGHT_SKILLS;

describe("the wiki's Combat page (#953)", () => {
  it("has a row, and an item page to link to, for every weapon", () => {
    const rows = wikiWeaponRows(DEFAULT_CONFIG);
    expect(rows.map((row) => row.type)).toEqual(Object.keys(DEFAULT_CONFIG.weapons.types));
    for (const { type } of rows) expect(wikiItemPage("en", { type }), type).toBeDefined();
    expect(rows.filter((row) => row.kind === "area").map((row) => row.type)).toEqual(["grenade"]);
    expect(rows.filter((row) => row.hurtsBystanders).map((row) => row.type)).toEqual(["missile_launcher"]);
  });

  it("adds a new weapon by itself and follows the config", () => {
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.weapons.types.new_gun = { ...config.weapons.types.blaster!, damage: [4, 9] };
    config.punch.successChance = 0.35;
    config.tough.absorb = 2;
    expect(wikiWeaponRows(config).at(-1)).toMatchObject({ type: "new_gun", kind: "gun", damage: [4, 9] });
    expect(wikiCombatNumbers(config)).toMatchObject({ chances: { punchChance: 0.35 }, amounts: { toughAbsorb: 2 } });
  });

  it("lists every skill that changes a fight, or leaves it out with a reason", () => {
    // Skills that act from elsewhere aren't found here and were listed by hand: Ninja and Determined (rules.ts, action.ts).
    const found = [...new Set([...skillsWithHooks(), ...skillsOfFightActions()])];
    expect(found).toEqual(expect.arrayContaining(["sturdy", "tough", "escape", "gunman", "rebel", "diplomacy", "wrestler", "torturer"]));
    const unlisted = found.filter((id) => !listed.includes(id) && !(id in WIKI_FIGHT_SKILLS_LEFT_OUT));
    expect(unlisted, "add these to WIKI_FIGHT_SKILLS or WIKI_FIGHT_SKILLS_LEFT_OUT").toEqual([]);
    const stale = Object.keys(WIKI_FIGHT_SKILLS_LEFT_OUT).filter((id) => listed.includes(id) || !found.includes(id));
    expect(stale, "no longer found, or listed too").toEqual([]);
    for (const id of listed) expect(isSkill(id) || isMushSkill(id), id).toBe(true);
    expect(wikiPacifists(DEFAULT_CONFIG)).toEqual(["ian"]);
  });

  it("helps against the vermin, linked both ways", () => {
    expect(wikiMechanicsIncidents(WIKI_COMBAT_PAGE)).toEqual(["vermin"]);
    const linking = INCIDENT_IDS.filter((id) => wikiIncidentMechanics(id).includes(WIKI_COMBAT_PAGE));
    expect(linking).toEqual(["vermin"]);
  });
});

describe("what the page says the rules do", () => {
  const ROOM = "REFECTORY";

  /** Three humans with no traits, p0 and p1 alone in one room. */
  function ship(): GameState {
    const state = createGame(makeSeats(3), { ...testConfig({ mushCount: 0 }), characterModifiers: {} }, 3);
    player(state, "p0").room = player(state, "p1").room = ROOM;
    player(state, "p2").room = "BRIDGE";
    state.items = [];
    return state;
  }
  function give(state: GameState, type: ItemState["type"], id: string = type): ItemState {
    const item: ItemState = { id, type, at: { kind: "player", id: "p0" } };
    state.items.push(item);
    return item;
  }

  it("armor and Hard-boiled add up, stop at the floor, and do nothing to a critical", () => {
    const state = ship();
    const victim = player(state, "p0");
    give(state, "plastenite_armor");
    expect(absorbHit(state, victim, 5, false)).toBe(4);
    give(state, "plastenite_armor", "second");
    expect(absorbHit(state, victim, 5, false)).toBe(4);
    victim.skills.push("tough");
    expect(absorbHit(state, victim, 5, false)).toBe(3);
    expect(absorbHit(state, victim, 2, false)).toBe(DEFAULT_CONFIG.combatDamageFloor);
    expect(absorbHit(state, victim, 5, true)).toBe(5);
  });

  it("a shoot point pays a gun's whole price, surcharge included, but not a knife's", () => {
    const state = ship();
    player(state, "p1").modifiers.push("pacifist");
    give(state, "blaster").charges = 3;
    give(state, "knife");
    const gunCost = () => costOf(state, "p0", { type: "attack", weapon: "blaster", target: "p1" })?.ap;
    const knifeCost = () => costOf(state, "p0", { type: "attack", weapon: "knife", target: "p1" })?.ap;
    const full = DEFAULT_CONFIG.weapons.cost.ap + DEFAULT_CONFIG.pacifist.aggressiveApSurcharge;
    expect([gunCost(), knifeCost()]).toEqual([full, full]);
    player(state, "p0").resources.shoot = 1;
    expect([gunCost(), knifeCost()]).toEqual([0, full]);
  });

  it("every weapon that uses charges regains them, unless broken", () => {
    for (const { type, charges } of wikiWeaponRows(DEFAULT_CONFIG)) {
      if (charges === undefined) continue;
      const state = ship();
      const working = give(state, type, "working");
      const broken = give(state, type, "broken");
      working.charges = broken.charges = 0;
      broken.broken = true;
      rechargeGuns(state);
      expect([working.charges, broken.charges], type).toEqual([DEFAULT_CONFIG.weapons.gunRechargePerCycle, 0]);
    }
  });

  it("a guard holds back everyone but Elusive, other guards included, and so does a pirate", () => {
    const state = ship();
    const other = player(state, "p1");
    expect(isBlocked(state, other)).toBe(false);
    player(state, "p0").statuses.push("guardian");
    expect(isBlocked(state, other)).toBe(true);
    expect(isBlocked(state, player(state, "p0"))).toBe(false);
    other.statuses.push("guardian");
    expect(isBlocked(state, other)).toBe(true);
    expect(isBlocked(state, player(state, "p0"))).toBe(true);
    player(state, "p0").statuses = [];
    expect(isBlocked(state, other)).toBe(false);
    spawnHostile(state, PIRATE, ROOM);
    expect(isBlocked(state, other)).toBe(true);
    other.skills.push("escape");
    expect(isBlocked(state, other)).toBe(false);
  });
});
