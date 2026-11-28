import { describe, expect, it } from "vitest";
import { AT_CAPACITY } from "../src/actions/action.ts";
import { ACTIONS } from "../src/actions.ts";
import { isCriticalItem } from "../src/critical.ts";
import { PHEROMODEM_ITEM } from "../src/itemIds.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { spawnInRoom } from "../src/items.ts";
import { RESEARCH_COMPLETE, researchStatus } from "../src/research.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameConfig, GameState, PlayerId } from "../src/types.ts";
import { clone, costOf, makeSeats, mustApply, nextDay, offered, option, player, setProgress, stockLab, testConfig } from "./support.ts";

const LAB = "LABORATORY";
const base: GameConfig = testConfig({ research: { spoilChance: 0 } });

/** p0 human, p1 Mush, p2 human, all in the lab; p3 human in the refectory. `modem`: the Pheromodem is on the lab floor. */
function ship(modem = true): GameState {
  const s = createGame(makeSeats(4), base, 5);
  s.preselection = false;
  for (const p of s.players) {
    p.role = "human";
    p.ap = 10;
    p.room = LAB;
  }
  player(s, "p1").role = "mush";
  player(s, "p3").room = "REFECTORY";
  if (modem) spawnInRoom(s, LAB, PHEROMODEM_ITEM);
  return s;
}

const modemId = (s: GameState) => s.items.find((i) => i.type === PHEROMODEM_ITEM)!.id;
const query = (s: GameState): Action => ({ type: "query_pheromodem", item: modemId(s) });
const offersQuery = (s: GameState, id: PlayerId) => offered(s, id).some((a) => a.type === "query_pheromodem");
const keys = (s: GameState, id: PlayerId) => viewFor(s, id).log.map((e) => e.key);

describe("Pheromodem", () => {
  it("pins the confirmed numbers", () => {
    expect(base.queryPheromodem.cost.ap).toBe(4);
    expect(ITEM_TYPES[PHEROMODEM_ITEM].repairChance).toBe(0.12);
  });

  it("is left on the lab floor when the PHEROMODEM research completes, and is no longer unimplemented", () => {
    let s = ship(false);
    stockLab(s, LAB, "PHEROMODEM");
    setProgress(s, { research: "PHEROMODEM" }, RESEARCH_COMPLETE - 1);
    s = mustApply(s, "p0", { type: "research", equipment: `${LAB}:RESEARCH_LAB`, research: "PHEROMODEM" });
    expect(s.research.PHEROMODEM).toBe(RESEARCH_COMPLETE);
    expect(s.items.filter((i) => i.type === PHEROMODEM_ITEM).map((i) => i.at)).toEqual([{ kind: "room", id: LAB }]);
    expect(keys(s, "p0")).toContain("pheromodemBuilt");
    expect(offersQuery(s, "p0")).toBe(true);
    expect(researchStatus("PHEROMODEM")).toBe("full");
  });

  it("answers yes to a human while a Mush lives, privately; the use is public in the room", () => {
    const s = ship();
    expect(costOf(s, "p0", query(s))).toEqual({ ap: base.queryPheromodem.cost.ap, mp: 0 });
    const after = mustApply(s, "p0", query(s));
    expect(player(after, "p0").ap).toBe(10 - base.queryPheromodem.cost.ap);
    expect(keys(after, "p0")).toContain("pheromodemYes");
    // Roommates see the use, not the answer; someone elsewhere sees neither.
    for (const id of ["p1", "p2"]) {
      expect(keys(after, id)).toContain("pheromodemQueried");
      const view = JSON.stringify(viewFor(after, id));
      expect(view).not.toContain("pheromodemYes");
      expect(view).not.toContain("pheromodemNo");
      expect(view).not.toContain("pheromodemUsedToday");
    }
    expect(keys(after, "p3")).not.toContain("pheromodemQueried");
    expect(JSON.stringify(viewFor(after, "p3"))).not.toContain("pheromodemYes");
  });

  it("gives a Mush the true answer", () => {
    const s = ship();
    expect(keys(mustApply(s, "p1", query(s)), "p1")).toContain("pheromodemYes");
  });

  it("counts a converted human as Mush, and answers no once no Mush lives", () => {
    const s = ship();
    player(s, "p1").role = "human";
    expect(keys(mustApply(clone(s), "p0", query(s)), "p0")).toContain("pheromodemNo");
    player(s, "p2").role = "mush"; // converted
    expect(keys(mustApply(clone(s), "p0", query(s)), "p0")).toContain("pheromodemYes");
    player(s, "p2").alive = false; // a dead Mush doesn't count
    expect(keys(mustApply(clone(s), "p0", query(s)), "p0")).toContain("pheromodemNo");
  });

  it("works once a day for the whole ship, shown disabled until the next day", () => {
    let s = mustApply(ship(), "p0", query(ship()));
    expect(s.pheromodemUsedToday).toBe(true);
    expect(offersQuery(s, "p2")).toBe(false);
    expect(option(s, "p2", { type: "query_pheromodem" })?.lacks).toContain("capacity");
    expect(ACTIONS.query_pheromodem.validate(s, player(s, "p2"), { type: "query_pheromodem", item: modemId(s) })).toBe(AT_CAPACITY);
    const before = clone(s);
    expect(applyAction(s, "p2", query(s)).ok).toBe(false);
    expect(s).toEqual(before);
    s = nextDay(s);
    for (const p of s.players) {
      p.room = p.id === "p3" ? "REFECTORY" : LAB;
      p.ap = 10;
    }
    expect(s.pheromodemUsedToday).toBe(false);
    expect(offersQuery(s, "p2")).toBe(true);
  });

  it("is usable carried, anywhere, but not from another room", () => {
    const s = ship();
    expect(offersQuery(s, "p3")).toBe(false);
    s.items.find((i) => i.type === PHEROMODEM_ITEM)!.at = { kind: "player", id: "p3" };
    expect(offersQuery(s, "p3")).toBe(true);
    expect(offersQuery(s, "p0")).toBe(false);
  });

  it("can't be queried while broken", () => {
    const s = ship();
    s.items.find((i) => i.type === PHEROMODEM_ITEM)!.broken = true;
    expect(offersQuery(s, "p0")).toBe(false);
    expect(applyAction(s, "p0", query(s)).ok).toBe(false);
  });

  it("is critical, breakable and sabotageable but can't be dismantled", () => {
    const s = ship();
    const t = ITEM_TYPES[PHEROMODEM_ITEM];
    expect([isCriticalItem({ type: PHEROMODEM_ITEM }), t.canBreak, t.canBreakOnCycleChange, t.canBeSabotaged, t.isDestroyedWhenBroken, t.heavy]).toEqual([true, true, true, true, undefined, undefined]);
    expect(offered(s, "p0").some((a) => a.type === "dismantle" && "item" in a && a.item === modemId(s))).toBe(false);
  });
});
