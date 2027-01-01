// The Mush selection page's facts (#980): every action that waits for selection is on the page or excused, and the numbers
// follow the rules.

import { describe, expect, it } from "vitest";
import { ACTIONS, type ActionType } from "../src/actions.ts";
import { cleanExtractionTotal } from "../src/cleanExtraction.ts";
import { DEFAULT_CONFIG, PRESELECTION } from "../src/config.ts";
import type { GameConfig } from "../src/types.ts";
import { wikiActionRows } from "../src/wikiActions.ts";
import { wikiItemPage } from "../src/wikiCatalog.ts";
import { WIKI_SELECTION_LEFT_OUT, WIKI_SELECTION_REFUSED, wikiSelectionFacts } from "../src/wikiMushSelection.ts";
import { actionSource } from "./actionSource.ts";

const facts = (config: GameConfig = DEFAULT_CONFIG as GameConfig, rules = PRESELECTION) => wikiSelectionFacts(config, rules);

describe("the wiki's Mush selection page (#980)", () => {
  it("lists every action that waits for selection, or says why not", () => {
    const code = actionSource();
    const mushOnly = new Set(wikiActionRows().filter((row) => row.mush).map((row) => row.action));
    const waiting = (Object.keys(ACTIONS) as ActionType[]).filter((type) => code(type).includes("state.preselection"));
    // Only a Mush can do these, so one line on the page covers them. The variants have no row of their own.
    const covered = (type: ActionType) => mushOnly.has(type) || ACTIONS[type].mushOnly;
    const expected = waiting.filter((type) => !covered(type));
    expect([...WIKI_SELECTION_REFUSED, ...Object.keys(WIKI_SELECTION_LEFT_OUT)].sort()).toEqual(expected.sort());
    for (const why of Object.values(WIKI_SELECTION_LEFT_OUT)) expect(why).not.toBe("");
  });

  it("gives every listed action a row to take its skills and items from", () => {
    const rows = wikiActionRows().map((row) => row.action);
    for (const action of WIKI_SELECTION_REFUSED) expect(rows, action).toContain(action);
  });

  it("lists every item that only appears at selection, each with a page", () => {
    const { items } = facts();
    expect(items.map((item) => item.type)).toEqual(DEFAULT_CONFIG.startItems.filter((it) => it.atSelection).map((it) => it.type));
    expect(items).toEqual([
      { type: "book", place: { kind: "storage" } },
      { type: "mush_sample", place: { kind: "any" } },
    ]);
    for (const { type } of items) expect(wikiItemPage("en", { type }), type).toBeDefined();
  });

  it("takes the Mush count, deadline and stopgap from the rules", () => {
    const rules = { ...PRESELECTION, seats: 10, twoMushAbove: 5, minPlayers: 4, endsOn: { day: 2, cycle: 5 }, inactiveKickFrom: { day: 2, cycle: 3 } };
    expect(facts(undefined, rules)).toMatchObject({
      seats: 10,
      deadline: { day: 2, cycle: 5 },
      kickFrom: { day: 2, cycle: 3 },
      few: { players: 5, mush: 1 },
      many: { players: 6, mush: 2 },
      minPlayers: 4,
    });
  });

  it("gives the clean extraction stacks the rules give", () => {
    const rows = facts().cleanExtraction;
    expect(rows.length).toBe(DEFAULT_CONFIG.spores.cleanExtraction.length + 1);
    for (const { from, below, stacks } of rows) {
      expect(cleanExtractionTotal(DEFAULT_CONFIG, from, 1)).toBe(stacks);
      if (below !== undefined) expect(cleanExtractionTotal(DEFAULT_CONFIG, below - 0.01, 1)).toBe(stacks);
    }
  });

  it("follows the config for the rest", () => {
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.selectionAp = 9;
    config.ship.oxygen.preselectionFloor = 13;
    expect(facts(config)).toMatchObject({ ap: 9, oxygenFloor: 13, neverMush: ["chun"], researches: ["PHEROMODEM"] });
  });
});
