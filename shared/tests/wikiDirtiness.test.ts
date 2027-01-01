// The Dirtiness page's facts (#911): every action and ailment that makes someone dirty, and every action a dirty player
// can't do, is on the page or excused, and the numbers follow the rules.

import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ACTIONS, type ActionType } from "../src/actions.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import type { GameConfig } from "../src/types.ts";
import { wikiActionRows } from "../src/wikiActions.ts";
import { WIKI_DIRTY_BY_TARGET, WIKI_DIRTY_DISEASES, WIKI_DIRTY_LEFT_OUT, WIKI_DIRTY_REFUSED, WIKI_VOMITING, wikiDirtinessNumbers, wikiDirtyActions } from "../src/wikiDirtiness.ts";
import { actionSource, src } from "./actionSource.ts";

const config = () => structuredClone(DEFAULT_CONFIG) as GameConfig;
const types = Object.keys(ACTIONS) as ActionType[];
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/** Every file under shared/src, by its path there. */
const files = readdirSync(fileURLToPath(new URL("../src", import.meta.url)), { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".ts"));
const filesWith = (pattern: RegExp) => files.filter((path) => pattern.test(withoutComments(src(path))));
const modifierIds = (pattern: RegExp) => filesWith(pattern).filter((path) => path.startsWith("modifiers/")).map((path) => path.split("/").at(-1)!.replace(".ts", ""));

describe("the wiki's Dirtiness page (#911)", () => {
  it("lists every action that looks at the dirt, or says why not", () => {
    const code = actionSource();
    // Spoil research asks Research, so it never names the status itself.
    const reads = types.filter((type) => /"dirty"|\bDIRTY\b|research\.validate/.test(code(type)));
    expect([...WIKI_DIRTY_REFUSED, ...Object.keys(WIKI_DIRTY_LEFT_OUT)].sort()).toEqual(reads.sort());
    for (const why of Object.values(WIKI_DIRTY_LEFT_OUT)) expect(why).not.toBe("");
  });

  it("says where each refused action is done", () => {
    const rows = wikiActionRows();
    for (const action of WIKI_DIRTY_REFUSED) expect(rows.find((row) => row.action === action)?.equipment, action).not.toEqual([]);
  });

  it("gives every action with a dirt chance a row", () => {
    const code = actionSource();
    const listed = new Set(wikiDirtyActions(config()).map((row) => row.action));
    const overriding = types.filter((type) => /override dirtChance\(/.test(code(type)));
    // Opening a space capsule has the override, but its chance is 0.
    expect(overriding.filter((type) => !listed.has(type))).toEqual(["open_capsule"]);
  });

  it("gives an action one row per case when its chance depends on its target", () => {
    const code = actionSource();
    const body = (type: ActionType) => /override dirtChance\([^)]*\): number \{([\s\S]*?)\n {2}\}/.exec(code(type))?.[1] ?? "";
    expect(types.filter((type) => /\btarget\b/.test(body(type))).sort()).toEqual([...WIKI_DIRTY_BY_TARGET].sort());
  });

  it("reads the chances from the config, the likeliest first", () => {
    const changed = config();
    changed.cook.dirtyChance = 0.97;
    changed.weapons.types.knife!.dirtyChance = 0;
    const rows = wikiDirtyActions(changed);
    expect(rows.find((row) => row.action === "cook")?.chance).toBe(0.97);
    expect(rows.filter((row) => row.action === "attack").map((row) => row.case)).toEqual([{ kind: "weapon", weapon: "stun_stick" }]);
    expect(rows.filter((row) => row.action === "surgery").map((row) => [row.case?.kind, row.chance])).toEqual([
      ["self", changed.surgery.selfDirtyChance],
      ["other", changed.surgery.dirtyChance],
    ]);
    const chances = rows.map((row) => row.chance);
    expect(chances).toEqual([...chances].sort((a, b) => b - a));
  });

  it("lists every disease that dirties and everything that makes someone vomit", () => {
    expect(WIKI_DIRTY_DISEASES.map(({ id }) => id).sort()).toEqual(modifierIds(/\bsoil\(/).sort());
    expect(WIKI_VOMITING.map(({ id }) => id).sort()).toEqual(modifierIds(/\bvomit\(/).sort());
    for (const { id, enter, eats } of WIKI_VOMITING) {
      const code = src(files.find((path) => path.endsWith(`/${id}.ts`))!);
      expect([/onEnterRoom/.test(code), /onConsume\([\s\S]*?\bvomit\(/.test(code)], id).toEqual([enter !== undefined, eats === true]);
    }
  });

  it("covers everything that raises the chance", () => {
    // modifiers.ts itself isn't under modifiers/.
    expect(modifierIds(/actionDirtRate/).sort()).toEqual(["bad_luck_curse", "expert", "sud_disorder"]);
  });

  it("covers everything else in the rules that makes someone dirty", () => {
    const elsewhere = filesWith(/\bsoil\(|addStatus\(\w+, "dirty"\)/).filter((path) => !path.startsWith("modifiers/"));
    // dirt.ts is `soil`, rules.ts rolls the actions' chances, diseases.ts is vomit, and kube.ts is the cheat room's.
    const known = ["actions/extract_spore.ts", "actions/mass_mouldering.ts", "diseases.ts", "dirt.ts", "expeditions.ts", "kube.ts", "rules.ts"];
    expect(elsewhere.sort()).toEqual(known.sort());
  });

  it("follows the config for the rest", () => {
    const changed = config();
    changed.shower.cost.ap = 9;
    changed.expert.factor = 3;
    changed.expedition.dirtyChance = 0.4;
    const numbers = wikiDirtinessNumbers(changed);
    expect(numbers).toMatchObject({ showerAp: 9, factors: { expert: 3 }, expeditionChance: 0.4 });
    expect(numbers.showerRooms.length).toBeGreaterThan(0);
  });
});
