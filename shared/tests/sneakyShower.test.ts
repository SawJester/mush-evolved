import { describe, expect, it } from "vitest";
import { addDisease } from "../src/diseases.ts";
import { doorId } from "../src/doors.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState } from "../src/types.ts";
import { costOf, makeSeats, mustApply, nextDay, noCharacterModifiers, offered, option, player, testConfig } from "./support.ts";

// Sneaky shower (#740, owner 2026-12-19): a Mush beside a dormitory moves in and showers in one action. Others see only
// the Move; the history shows a plain shower. Priced as Move through that door plus Shower in that dormitory.
const config = noCharacterModifiers(testConfig({ mushCount: 1, maxAp: 99, startAp: 20 }));
const FROM = "CORRIDOR_C";
const DORM = "BEDROOM_A";
const SHOWER_ID = "BEDROOM_A:SHOWER";
const sneaky: Action = { type: "sneaky_shower", to: DORM };
const move: Action = { type: "move", to: DORM };
const shower: Action = { type: "shower", equipment: SHOWER_ID };

/** p0 Mush, p1 human beside them in the corridor, p2 human in the dormitory. */
function ship(seed = 5): GameState {
  const s = createGame(makeSeats(3), config, seed, { p0: "mush" });
  for (const p of s.players) {
    p.room = FROM;
    p.ap = 20;
    p.mp = 0;
    p.hp = 14;
  }
  player(s, "p2").room = DORM;
  player(s, "p0").statuses.push("dirty");
  return s;
}

const logKeys = (s: GameState, id: string) => viewFor(s, id).log.map((l) => [l.key, l.params]);
const showerStat = (s: GameState) => (player(s, "p0").stats as Record<string, number | undefined>).showers_taken ?? 0;

describe("Sneaky shower", () => {
  it("is offered to a Mush on the door to a dormitory, never to a human, and never on a door without a shower", () => {
    const s = ship();
    expect(offered(s, "p0")).toContainEqual(sneaky);
    expect(offered(s, "p0").filter((a) => a.type === "sneaky_shower").map((a) => (a as { to: string }).to)).toEqual(["BEDROOM_A", "BEDROOM_B"]);
    expect(config.rooms[FROM]!.filter((r) => !r.startsWith("BEDROOM")).length).toBeGreaterThan(0);
    expect(offered(s, "p1").some((a) => a.type === "sneaky_shower")).toBe(false);
    expect(applyAction(s, "p1", sneaky).ok).toBe(false);
  });

  it("costs Move's price plus Shower's, soap and AP conversion included", () => {
    const s = ship();
    // No MP: the move converts AP.
    const moveAp = config.movement.apPerConversion;
    expect(costOf(s, "p0", sneaky)!.ap).toBe(moveAp + config.shower.cost.ap);
    const after = mustApply(s, "p0", sneaky);
    const viaTwo = mustApply(s, "p0", move, shower);
    expect([player(after, "p0").ap, player(after, "p0").mp]).toEqual([player(viaTwo, "p0").ap, player(viaTwo, "p0").mp]);
    // With MP for the move, only the shower's AP.
    const walking = ship();
    player(walking, "p0").mp = 5;
    expect(costOf(walking, "p0", sneaky)).toMatchObject({ ap: config.shower.cost.ap, mp: config.movement.mpPerMove });
  });

  it("ends where Move then Shower ends: in the dormitory, clean, burnt, with the shower counted", () => {
    const s = ship();
    const after = mustApply(s, "p0", sneaky);
    const viaTwo = mustApply(s, "p0", move, shower);
    for (const end of [after, viaTwo]) {
      const p = player(end, "p0");
      expect(p.room).toBe(DORM);
      expect(p.statuses).not.toContain("dirty");
      expect(p.showeredToday).toBe(true);
      expect(p.hp).toBe(14 - config.shower.effect.mushDamage);
    }
    expect(showerStat(after)).toBe(showerStat(viaTwo));
    expect(logKeys(after, "p0")).toEqual(logKeys(viaTwo, "p0"));
  });

  it("looks exactly like a Move to the origin and the dormitory", () => {
    const s = ship();
    const after = mustApply(s, "p0", sneaky);
    const moved = mustApply(s, "p0", move);
    for (const watcher of ["p1", "p2"]) {
      expect(logKeys(after, watcher)).toEqual(logKeys(moved, watcher));
      expect(JSON.stringify(viewFor(after, watcher))).not.toContain("sneaky");
      expect(JSON.stringify(viewFor(after, watcher).log)).not.toContain("shower");
    }
  });

  it("has Shower's injury odds in that dormitory, modifiers included", () => {
    const s = ship();
    player(s, "p0").skills.push("expert");
    const there = structuredClone(s);
    player(there, "p0").room = DORM;
    const odds = option(s, "p0", sneaky)?.injury;
    expect(odds).not.toBe(config.shower.injuryChance);
    expect(odds).toBeCloseTo(option(there, "p0", shower)!.injury!);
  });

  it("records a plain shower in the history, and no move", () => {
    const after = mustApply(ship(), "p0", sneaky);
    expect(player(after, "p0").history).toEqual(["shower"]);
  });

  it("washes off dirt picked up on the way in (Gastroenteritis vomiting)", () => {
    // A Mush with Bacterial contact still shows symptoms; find a seed where entering makes them vomit.
    let vomited = 0;
    for (let seed = 0; seed < 200 && vomited === 0; seed++) {
      const s = ship(seed);
      const p = player(s, "p0");
      p.statuses = [];
      p.skills.push("bacterial_contact");
      addDisease(s, p, "gastroenteritis_disease");
      player(s, "p2").room = FROM;
      const after = mustApply(s, "p0", sneaky);
      if (viewFor(after, "p0").log.some((l) => l.key === "vomitSelf")) {
        vomited++;
        expect(player(after, "p0").statuses).not.toContain("dirty");
      }
    }
    expect(vomited).toBe(1);
  });

  it("springs a spore trap in the dormitory as a Shower there would", () => {
    const s = ship();
    s.trappedRooms = [DORM];
    expect(mustApply(s, "p0", sneaky).trappedRooms).toEqual(mustApply(s, "p0", move, shower).trappedRooms);
    expect(mustApply(s, "p0", sneaky).trappedRooms).toEqual([]);
  });

  it("is still offered with Aquaphobia after a shower today: its cap never applies to a Mush", () => {
    const s = ship();
    addDisease(s, player(s, "p0"), "aquaphobia_disorder");
    player(s, "p0").showeredToday = true;
    expect(offered(s, "p0")).toContainEqual(sneaky);
  });

  describe("is blocked when either half is", () => {
    const refused = (s: GameState) => {
      expect(offered(s, "p0")).not.toContainEqual(sneaky);
      expect(applyAction(s, "p0", sneaky).ok).toBe(false);
    };

    it("a broken door", () => {
      const s = ship();
      s.doors[doorId(FROM, DORM)] = { broken: true };
      refused(s);
    });

    it("a guarded door", () => {
      const s = mustApply(ship(), "p1", { type: "guard" });
      refused(s);
    });

    it("a broken shower", () => {
      const s = ship();
      s.equipment[DORM]!.find((e) => e.id === SHOWER_ID)!.broken = true;
      refused(s);
    });

    it("shows unaffordable when the AP falls short, leaving state unchanged", () => {
      const s = ship();
      player(s, "p0").ap = config.shower.cost.ap;
      expect(offered(s, "p0")).not.toContainEqual(sneaky);
      expect(option(s, "p0", sneaky)?.lacks).toContain("ap");
      expect(applyAction(s, "p0", sneaky).ok).toBe(false);
    });
  });
});
