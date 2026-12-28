import { describe, expect, it } from "vitest";
import { actionVisibility } from "../src/actions.ts";
import { ANNOUNCEMENTS_CHANNEL } from "../src/types/chat.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { CAMERA_EQUIPMENT } from "../src/equipment.ts";
import { PROJECT_COMPLETE } from "../src/projects.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState } from "../src/types.ts";
import { clone, costOf, giveITrackies, makeSeats, mustApply, nextCycle, offered, option, player, testConfig } from "./support.ts";

const DEPRESS: Action = { type: "neron_depress" };
const TERMINAL = "NEXUS_ROOM:NERON_BIOS_TERM";
const SHIELD: Action = { type: "set_bios", equipment: TERMINAL, option: "plasma_shield", value: true };
const { freezeCycles, cooldownCycles, cost } = DEFAULT_CONFIG.neronDepress;

/** p0 and p1 are Mush with the skill, in the laboratory and the refectory; p2 (human, NERON Admin) and p3 are in the Nexus. */
function ship(): GameState {
  const s = createGame(makeSeats(4), testConfig(), 5, { p0: "mush" });
  for (const id of ["p0", "p1"]) {
    player(s, id).role = "mush";
    player(s, id).mushSkills.push("nerondepress");
    player(s, id).ap = 6;
  }
  player(s, "p0").room = "LABORATORY";
  player(s, "p1").room = "REFECTORY";
  player(s, "p2").room = "NEXUS_ROOM";
  player(s, "p3").room = "NEXUS_ROOM";
  s.titles.neron_admin = "p2";
  return s;
}
const cycles = (s: GameState, n: number): GameState => (n === 0 ? s : cycles(nextCycle(s), n - 1));
const can = (s: GameState, id: string) => offered(s, id).some((a) => a.type === "neron_depress");

describe("NERON's Depression", () => {
  it("costs 2 AP, freezes for 4 cycles and cools down for 6, covertly, from any room", () => {
    expect([cost.ap, freezeCycles, cooldownCycles]).toEqual([2, 4, 6]);
    expect(actionVisibility("neron_depress")).toBe("covert");
    const s = ship();
    expect(costOf(s, "p0", DEPRESS)).toEqual({ ap: cost.ap, mp: 0 });
    expect(player(mustApply(s, "p0", DEPRESS), "p0").ap).toBe(6 - cost.ap);
  });

  it("counts as a Mush action, its AP included", () => {
    const today = mustApply(ship(), "p0", DEPRESS).mushLedger.at(-1);
    expect(today).toMatchObject({ ap: cost.ap, actions: { neron_depress: 1 } });
  });

  it("refuses every manual BIOS change until the freeze ends, leaving the settings as they are", () => {
    const s = ship();
    s.research.WHOS_WHO = 100;
    s.projects.HEAT_LAMP = PROJECT_COMPLETE;
    // A Mush with BIOS access is frozen out too.
    player(s, "p3").role = "mush";
    player(s, "p3").mushSkills.push("neron_access");
    const changes = offered(s, "p2").filter((a) => a.type === "set_bios");
    expect(new Set(changes.map((a) => a.option)).size).toBeGreaterThanOrEqual(7);
    expect(changes.some((a) => a.option === "project")).toBe(true);
    expect(offered(s, "p3").some((a) => a.type === "set_bios")).toBe(true);

    let next = mustApply(s, "p0", DEPRESS);
    expect(next.bios).toEqual(s.bios);
    for (let left = freezeCycles; left > 0; left--) {
      expect(viewFor(next, "p2").biosFrozen).toBe(left);
      for (const id of ["p2", "p3"]) {
        expect(offered(next, id).some((a) => a.type === "set_bios")).toBe(false);
        for (const change of changes) expect(applyAction(next, id, change)).toMatchObject({ ok: false });
      }
      next = nextCycle(next);
    }
    expect(viewFor(next, "p2").biosFrozen).toBe(0);
    expect(mustApply(next, "p2", SHIELD).bios.plasma_shield).toBe(true);
  });

  it("shares one cooldown between all Mush, counted from the use, and shows the wait", () => {
    const used = mustApply(ship(), "p0", DEPRESS);
    for (const id of ["p0", "p1"]) {
      expect(can(used, id)).toBe(false);
      expect(applyAction(used, id, DEPRESS).ok).toBe(false);
      expect(option(used, id, DEPRESS)).toMatchObject({ lacks: ["cooldown"], cooldown: cooldownCycles });
    }
    const almost = cycles(used, cooldownCycles - 1);
    expect(can(almost, "p1")).toBe(false);
    const ready = nextCycle(almost);
    expect(can(ready, "p1")).toBe(true);
    expect(viewFor(mustApply(ready, "p1", DEPRESS), "p2").biosFrozen).toBe(freezeCycles);
  });

  it("has NERON announce the intrusion to everyone, in its current mood, naming nobody", () => {
    const announced = (change: (s: GameState) => void) => {
      const s = giveITrackies(ship());
      change(s);
      const before = s.chat.length;
      const next = mustApply(s, "p0", DEPRESS);
      expect(next.chat).toHaveLength(before + 1);
      expect(next.chat.at(-1)).toMatchObject({ channel: ANNOUNCEMENTS_CHANNEL, from: null });
      for (const id of ["p0", "p1", "p2", "p3"]) expect(viewFor(next, id).chat.some((m) => m.system?.key === "neronIntrusion")).toBe(true);
      return next.chat.at(-1)!.system;
    };
    expect(announced((s) => (s.config = testConfig({ bios: { crazyChance: 0 } })))).toEqual({ key: "neronIntrusion" });
    expect(announced((s) => (s.config = testConfig({ bios: { crazyChance: 1 } })))).toEqual({ key: "neronIntrusion", mood: "crazy", line: "neronIntrusion_crazy" });
    expect(announced((s) => (s.bios.ai_inhibitors = false))).toEqual({ key: "neronIntrusion", mood: "uninhibited", line: "neronIntrusion_uninhibited" });
  });

  it("is only for a living Mush with the skill, after pre-selection, with the AP, and not on a planet", () => {
    expect(can(ship(), "p0")).toBe(true);
    const refused = (change: (s: GameState) => void) => {
      const s = ship();
      change(s);
      const before = clone(s);
      expect(can(s, "p0")).toBe(false);
      expect(applyAction(s, "p0", DEPRESS).ok).toBe(false);
      expect(s).toEqual(before);
    };
    refused((s) => (player(s, "p0").role = "human"));
    refused((s) => (player(s, "p0").mushSkills = []));
    refused((s) => (player(s, "p0").alive = false));
    refused((s) => (player(s, "p0").ap = cost.ap - 1));
    refused((s) => (s.preselection = true));
    refused((s) => (player(s, "p0").room = "LOST:p0"));
  });

  it("shows who did it only to the user, unless a camera sees it; the cycles left show only at a BIOS terminal", () => {
    const s = ship();
    player(s, "p3").room = "LABORATORY";
    const next = mustApply(s, "p0", DEPRESS);
    const sees = (g: GameState, id: string) => viewFor(g, id).log.some((e) => e.key === "neronDepressed");
    expect(["p0", "p1", "p2", "p3"].map((id) => sees(next, id))).toEqual([true, false, false, false]);
    expect(["p0", "p1", "p2", "p3"].map((id) => viewFor(next, id).biosFrozen)).toEqual([0, 0, freezeCycles, 0]);
    for (const id of ["p2", "p3"]) {
      const view = viewFor(next, id);
      expect(JSON.stringify(view)).not.toMatch(/biosFrozenOn|neron_depress/);
    }
    player(next, "p2").alive = false;
    expect(viewFor(next, "p2").biosFrozen).toBe(0);

    const filmed = clone(s);
    filmed.equipment.LABORATORY!.push({ id: `LABORATORY:${CAMERA_EQUIPMENT}`, type: CAMERA_EQUIPMENT, broken: false } as never);
    const caught = mustApply(filmed, "p0", DEPRESS);
    expect(["p2", "p3"].map((id) => sees(caught, id))).toEqual([false, true]);
  });
});
