import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { NEROX_EQUIPMENT } from "../src/equipment.ts";
import { BLUEPRINT_ITEM } from "../src/itemIds.ts";
import { hasSpace } from "../src/items.ts";
import { PROJECT_COMPLETE, projectEfficiency, projectSkills } from "../src/projects.ts";
import { applyAction, createGame, unaffordableActions, viewFor } from "../src/rules.ts";
import type { Action, GameState } from "../src/types.ts";
import { makeSeats, mustApply, offered, player, setProgress, mustWork } from "./support.ts";

const ROOM = DEFAULT_CONFIG.project.nerox.room;
const NEROX_ID = `${ROOM}:${NEROX_EQUIPMENT}`;
const work: Action = { type: "project", equipment: "NEXUS_ROOM:NERON_CORE", project: "NEROX" };
const print: Action = { type: "print_blueprint", equipment: NEROX_ID };

function ship(progress = PROJECT_COMPLETE - 1): GameState {
  const s = createGame(makeSeats(4, "others"), DEFAULT_CONFIG, 7);
  s.players[0]!.room = "NEXUS_ROOM";
  for (const p of s.players.slice(1)) p.room = ROOM;
  setProgress(s, { project: "NEROX" }, progress);
  return s;
}

const builtShip = (): GameState => mustWork(ship(), "p0", work);

/** Advances `s.cycle` to cycle `cycleOfDay` (1-based) of `day` (1-based). */
function atDay(s: GameState, day: number, cycleOfDay = 1): GameState {
  const next = structuredClone(s);
  next.cycle = (day - 1) * next.config.cyclesPerDay + cycleOfDay;
  return next;
}

describe("Nerox machine (NEROX)", () => {
  it("pins the confirmed config numbers", () => {
    const { room, cost, buildsWeights } = DEFAULT_CONFIG.project.nerox;
    expect([room, cost.ap, projectEfficiency("NEROX"), projectSkills("NEROX")]).toEqual([
      "STORAGE_A_1",
      0,
      6,
      ["engineer", "designer"],
    ]);
    const startTable = DEFAULT_CONFIG.startItems.find((it) => it.buildsWeights)?.buildsWeights;
    expect(buildsWeights).toEqual(startTable);
  });

  it("is hidden before the project completes and spawns in Rear Alpha Storage after", () => {
    const s = ship(0);
    expect(Object.values(s.equipment).flat().some((e) => e.type === NEROX_EQUIPMENT)).toBe(false);
    expect(viewFor(s, "p1").roomEquipment.some((e) => e.type === NEROX_EQUIPMENT)).toBe(false);
    expect(offered(s, "p1")).not.toContainEqual(print);

    const done = builtShip();
    expect(done.equipment[ROOM]!.filter((e) => e.type === NEROX_EQUIPMENT)).toEqual([{ id: NEROX_ID, type: NEROX_EQUIPMENT }]);
    expect(viewFor(done, "p1").roomEquipment.some((e) => e.id === NEROX_ID)).toBe(true);
    expect(viewFor(done, "p0").roomEquipment.some((e) => e.id === NEROX_ID)).toBe(false);
  });

  it("is disabled on odd days with remaining cycles until the next even day", () => {
    const s = atDay(builtShip(), 1, 3);
    const before = structuredClone(s);
    expect(offered(s, "p1")).not.toContainEqual(print);
    const blocked = unaffordableActions(s, "p1").find((o) => o.action.type === "print_blueprint");
    expect(blocked?.lacks).toEqual(["cooldown"]);
    expect(blocked?.cooldown).toBe(s.config.cyclesPerDay - 3 + 1);
    expect(applyAction(s, "p1", print)).toEqual({ ok: false, error: "illegal_action" });
    expect(s).toEqual(before);
  });

  it("prints a random start-of-ship blueprint on even days, logs publicly, and goes on ship-wide cooldown until the next even day", () => {
    const s = atDay(builtShip(), 2, 2);
    const ap = player(s, "p1").ap;
    const after = mustApply(s, "p1", print);

    expect(player(after, "p1").ap).toBe(ap - s.config.project.nerox.cost.ap);
    const created = after.items.filter((i) => !s.items.some((old) => old.id === i.id));
    expect(created).toHaveLength(1);
    const bp = created[0]!;
    expect(bp.type).toBe(BLUEPRINT_ITEM);
    expect(bp.at).toEqual({ kind: "player", id: "p1" });
    expect(Object.keys(s.config.project.nerox.buildsWeights)).toContain(bp.builds);

    // Public room log names the actor and the blueprint; players in another room don't see it.
    expect(after.log.at(-1)).toMatchObject({
      key: "printedBlueprint",
      params: { name: player(s, "p1").character, item: BLUEPRINT_ITEM, builds: bp.builds },
      visibleTo: "all",
      room: ROOM,
    });
    expect(viewFor(after, "p2").log.some((e) => e.key === "printedBlueprint")).toBe(true);
    expect(viewFor(after, "p0").log.some((e) => e.key === "printedBlueprint")).toBe(false);

    // Ship-wide cooldown: disabled for everyone on the same even day (cooldown reaches day 4).
    const expectedCooldown = s.config.cyclesPerDay - 2 + 1 + s.config.cyclesPerDay;
    for (const id of ["p1", "p2"] as const) {
      expect(offered(after, id)).not.toContainEqual(print);
      const blocked = unaffordableActions(after, id).find((o) => o.action.type === "print_blueprint");
      expect(blocked?.lacks).toEqual(["cooldown"]);
      expect(blocked?.cooldown).toBe(expectedCooldown);
      expect(applyAction(after, id, print).ok).toBe(false);
    }

    // neroxPrintDay never leaks directly into PlayerView.
    expect(JSON.stringify(viewFor(after, "p1"))).not.toContain("neroxPrintDay");

    // Still on cooldown on day 3 (odd), ready again on day 4 (even).
    const day3 = atDay(after, 3, 1);
    expect(offered(day3, "p2")).not.toContainEqual(print);
    expect(unaffordableActions(day3, "p2").find((o) => o.action.type === "print_blueprint")?.cooldown).toBe(s.config.cyclesPerDay);

    const day4 = atDay(after, 4, 1);
    expect(offered(day4, "p2")).toContainEqual(print);
    const afterDay4 = mustApply(day4, "p2", print);
    expect(afterDay4.neroxPrintDay).toBe(4);
  });

  it("drops the blueprint on the room floor when the actor's inventory is full, and lets Mush print", () => {
    const s = atDay(builtShip(), 2, 1);
    s.players[1]!.role = "mush";
    // Fill p1's inventory to capacity (non-stackable items).
    let fill = 0;
    while (hasSpace(s, { kind: "player", id: "p1" })) {
      s.items.push({ id: `fill_${fill++}`, type: "knife", at: { kind: "player", id: "p1" } });
    }
    const after = mustApply(s, "p1", print);
    const created = after.items.filter((i) => !s.items.some((old) => old.id === i.id));
    expect(created).toHaveLength(1);
    expect(created[0]!.at).toEqual({ kind: "room", id: ROOM });
  });

  it("refuses Print blueprint when the Nerox machine is broken", () => {
    const s = atDay(builtShip(), 2, 1);
    s.equipment[ROOM]!.find((e) => e.id === NEROX_ID)!.broken = true;
    expect(offered(s, "p1")).not.toContainEqual(print);
    expect(unaffordableActions(s, "p1").some((o) => o.action.type === "print_blueprint")).toBe(false);
    expect(applyAction(s, "p1", print).ok).toBe(false);
  });
});
