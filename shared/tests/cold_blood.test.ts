import { describe, expect, it } from "vitest";
import { killPlayer } from "../src/death.ts";
import { damageHostile, INTRUDER, spawnHostile } from "../src/hostiles.ts";
import { COLD_BLOODED, coldBloodStacks } from "../src/modifiers/skills/cold_blood.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState, PlayerId } from "../src/types.ts";
import { makeSeats, must, noCharacterModifiers, option, pickSkill, player, testConfig, withoutDrugs } from "./support.ts";

const sure = { punch: { successChance: 1, crit: { chance: 0 } } } as const;
const base = noCharacterModifiers(testConfig());

/** p0 (Cold Blooded, 4 AP short of max), p1 and p2 in the sick bay; p3 in the refectory. p0 carries a knife ("k"). */
function ship(config = base): GameState {
  let s = withoutDrugs(createGame(makeSeats(4), config, 5));
  for (const id of ["p0", "p1", "p2"]) player(s, id).room = "SICK_BAY";
  player(s, "p3").room = "REFECTORY";
  s = pickSkill(s, "p0", "cold_blood");
  player(s, "p0").ap = player(s, "p0").maxAp - 4;
  s.items.push({ id: "k", type: "knife", at: { kind: "player", id: "p0" } });
  return s;
}

/** Gives p0 `n` stacks of the buff directly. */
const stack = (s: GameState, n: number) => {
  player(s, "p0").statuses.push(COLD_BLOODED);
  player(s, "p0").coldBloodStacks = n;
};
const buffed = (s: GameState, id: PlayerId = "p0") => player(s, id).statuses.includes(COLD_BLOODED);
const knifeChance = (s: GameState) => option(s, "p0", { type: "attack", weapon: "k", target: "p1" })!.chance!;
const punchChance = (s: GameState) => option(s, "p0", { type: "punch", target: "p1" })!.chance!;

describe("Cold Blooded", () => {
  it("pins the owner's numbers", () => {
    expect([base.coldBlood.ap, base.coldBlood.successFactor]).toEqual([3, 1.25]);
  });

  describe("deaths in the room", () => {
    it("a Mush's death gives the holder AP, even unannounced; a human's doesn't", () => {
      const s = ship();
      const ap = player(s, "p0").ap;
      player(s, "p1").role = "mush";
      s.bios.death_announcements = false;
      killPlayer(s, player(s, "p1"), "assassinated");
      expect(player(s, "p0").ap).toBe(ap + base.coldBlood.ap);
      killPlayer(s, player(s, "p2"), "assassinated");
      expect(player(s, "p0").ap).toBe(ap + base.coldBlood.ap);
    });

    it("only in the holder's room, and capped at max AP", () => {
      const away = ship();
      player(away, "p3").role = "mush";
      const ap = player(away, "p0").ap;
      killPlayer(away, player(away, "p3"), "assassinated");
      expect(player(away, "p0").ap).toBe(ap);

      const full = ship();
      player(full, "p0").ap = player(full, "p0").maxAp - 1;
      player(full, "p1").role = "mush";
      killPlayer(full, player(full, "p1"), "assassinated");
      expect(player(full, "p0").ap).toBe(player(full, "p0").maxAp);
    });

    it("a hostile's death gives the holder AP", () => {
      const s = ship();
      const ap = player(s, "p0").ap;
      const hostile = spawnHostile(s, INTRUDER, "SICK_BAY");
      damageHostile(s, hostile, hostile.hp);
      expect(player(s, "p0").ap).toBe(ap + base.coldBlood.ap);
    });
  });

  describe("the combat buff", () => {
    it("a hit from someone else gives it, privately; a non-holder gets nothing", () => {
      const s = must(applyAction(ship(testConfig({ ...sure, characterModifiers: {} })), "p1", { type: "punch", target: "p0" }));
      expect(buffed(s)).toBe(true);
      expect(viewFor(s, "p0").you.statuses).toContain(COLD_BLOODED);
      expect(JSON.stringify(viewFor(s, "p1"))).not.toContain(COLD_BLOODED);
      expect(buffed(must(applyAction(s, "p0", { type: "punch", target: "p2" })), "p2")).toBe(false);
    });

    it("each hit adds a stack, shown to the holder only", () => {
      let s = ship(testConfig({ ...sure, characterModifiers: {} }));
      for (const id of ["p1", "p2"]) s = must(applyAction(s, id, { type: "punch", target: "p0" }));
      expect(coldBloodStacks(player(s, "p0"))).toBe(2);
      expect(viewFor(s, "p0").you.coldBloodStacks).toBe(2);
      expect(JSON.stringify(viewFor(s, "p1"))).not.toContain("coldBloodStacks");
    });

    it("multiplies the next attack's or punch's success chance once per stack, compounded", () => {
      const s = ship();
      const [knife, punch] = [knifeChance(s), punchChance(s)];
      stack(s, 2);
      const factor = base.coldBlood.successFactor ** 2;
      expect(knifeChance(s)).toBeCloseTo(Math.min(0.99, knife * factor));
      expect(punchChance(s)).toBeCloseTo(Math.min(0.99, punch * factor));
    });

    it("lasts through a miss and ends with a success", () => {
      const missCfg = { ...base, punch: { ...base.punch, successChance: 0 } };
      const missed = ship(missCfg);
      stack(missed, 2);
      expect(coldBloodStacks(player(must(applyAction(missed, "p0", { type: "punch", target: "p1" })), "p0"))).toBe(2);

      const hit = ship(testConfig({ ...sure, characterModifiers: {} }));
      stack(hit, 3);
      const next = must(applyAction(hit, "p0", { type: "punch", target: "p1" }));
      expect([buffed(next), player(next, "p0").coldBloodStacks]).toEqual([false, undefined]);
    });

    it("a hostile's punch gives it too, after a success has spent it", () => {
      const s = ship(testConfig({ ...sure, characterModifiers: {} }));
      for (const id of ["p1", "p2"]) player(s, id).room = "REFECTORY";
      const intruder = spawnHostile(s, INTRUDER, "SICK_BAY");
      stack(s, 2);
      // p0's sure punch spends both stacks; the intruder's sure counter-punch gives one back.
      const next = must(applyAction(s, "p0", { type: "punch", target: intruder.id }));
      expect(next.log.some((e) => e.key === "hostilePunched")).toBe(true);
      expect(coldBloodStacks(player(next, "p0"))).toBe(1);
    });
  });
});
