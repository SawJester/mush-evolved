import { describe, expect, it } from "vitest";
import { breakDoor, doorId } from "../src/doors.ts";
import { GRAVITY_SIMULATOR } from "../src/gravity.ts";
import { INTRUDER, spawnHostile } from "../src/hostiles.ts";
import { newHunter } from "../src/hunters.ts";
import { shipAlertTotal } from "../src/reports.ts";
import { createGame } from "../src/rules.ts";
import type { GameState, PlayerId } from "../src/types.ts";
import { clone, makeSeats, nextCycle, noCharacterModifiers, pickSkill, player, testConfig } from "./support.ts";

const config = noCharacterModifiers(testConfig());
const { minAlerts, bonusAp, bonusMp } = config.panic;

/** p0 and p1 in the Laboratory with no AP or MP; p1 has Panic; the Sol link up, so no alerts at all. */
function ship(): GameState {
  let s = createGame(makeSeats(2), config, 3);
  s = pickSkill(s, "p1", "panic");
  s.comms.linked = true;
  for (const p of s.players) {
    p.room = "LABORATORY";
    p.ap = 0;
    p.mp = 0;
  }
  return s;
}
/** Adds `n` hunters, one alert each. */
function hunters(s: GameState, n: number): GameState {
  for (let i = 0; i < n; i++) s.hunters.list.push(newHunter(s, "hunter"));
  return s;
}
/** AP and MP `id` gains over the next cycle change. */
function gain(s: GameState, id: PlayerId): [number, number] {
  const next = nextCycle(clone(s));
  return [player(next, id).ap - player(s, id).ap, player(next, id).mp - player(s, id).mp];
}

describe("panic", () => {
  it("uses the owner's numbers: 16 alerts, +1 AP, +1 MP", () => {
    expect([minAlerts, bonusAp, bonusMp]).toEqual([16, 1, 1]);
  });

  it("counts every hunter, hostile, fire, broken equipment and door, the Gravity Simulator once, and the Sol link", () => {
    const s = ship();
    expect(shipAlertTotal(s)).toBe(0);
    hunters(s, 3);
    spawnHostile(s, INTRUDER, "LABORATORY");
    s.fires.push("NEXUS");
    s.equipment.LABORATORY!.find((e) => e.type === "RESEARCH_LAB")!.broken = true;
    breakDoor(s, doorId("CORRIDOR_A", "LABORATORY"));
    const gravity = Object.values(s.equipment).flat().find((e) => e.type === GRAVITY_SIMULATOR)!;
    gravity.broken = true;
    s.comms.linked = false;
    expect(shipAlertTotal(s)).toBe(3 + 1 + 1 + 1 + 1 + 1 + 1);
  });

  it(`gives its holder +${bonusAp} AP and +${bonusMp} MP at a cycle change with ${minAlerts} or more alerts`, () => {
    const s = hunters(ship(), minAlerts);
    const [ap, mp] = gain(s, "p0");
    expect(gain(s, "p1")).toEqual([ap + bonusAp, mp + bonusMp]);
  });

  it(`gives nothing more with ${minAlerts - 1} alerts`, () => {
    const s = hunters(ship(), minAlerts - 1);
    expect(gain(s, "p1")).toEqual(gain(s, "p0"));
  });

  it("counts the whole ship's alerts, not only the holder's room", () => {
    const s = hunters(ship(), minAlerts - 1);
    s.fires.push("NEXUS");
    const [ap, mp] = gain(s, "p0");
    expect(gain(s, "p1")).toEqual([ap + bonusAp, mp + bonusMp]);
  });
});
