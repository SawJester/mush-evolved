import { describe, expect, it } from "vitest";
import { shipAlertTotal } from "../src/reports.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameState, PlayerState } from "../src/types.ts";
import { makeSeats, noCharacterModifiers, player, testConfig } from "./support.ts";

const config = noCharacterModifiers(testConfig());
const { lowOxygen, lowHull, famineHungry } = config.alerts;

/** Six humans aboard, oxygen and hull full, the Sol link up: no alerts. */
function ship(): GameState {
  const s = createGame(makeSeats(6), config, 3);
  s.comms.linked = true;
  for (const p of s.players) {
    p.role = "human";
    p.room = "LABORATORY";
  }
  return s;
}
const starve = (s: GameState, p: PlayerState) => {
  p.satiety = 0;
  p.satietyZeroSince = s.cycle - s.config.hunger.hungryAfterCycles;
};

describe("low oxygen, low hull and famine alerts", () => {
  it("uses the owner's numbers: oxygen 8 or less, hull 33 or less, 4 or more hungry", () => {
    expect([lowOxygen, lowHull, famineHungry]).toEqual([8, 33, 4]);
  });

  it("lights low oxygen at its threshold, not above", () => {
    const s = ship();
    s.ship.oxygen = lowOxygen + 1;
    expect(viewFor(s, "p0").alerts.lowOxygen).toBe(false);
    s.ship.oxygen = lowOxygen;
    expect(viewFor(s, "p0").alerts.lowOxygen).toBe(true);
  });

  it("lights low hull at its threshold, not above", () => {
    const s = ship();
    s.ship.hull = lowHull + 1;
    expect(viewFor(s, "p0").alerts.lowHull).toBe(false);
    s.ship.hull = lowHull;
    expect(viewFor(s, "p0").alerts.lowHull).toBe(true);
  });

  it("lights famine with enough living hungry humans; the dead don't count", () => {
    const s = ship();
    const hungry = s.players.slice(0, famineHungry);
    for (const p of hungry.slice(0, -1)) starve(s, p);
    expect(viewFor(s, "p5").alerts.famine).toBe(false);
    starve(s, hungry.at(-1)!);
    expect(viewFor(s, "p5").alerts.famine).toBe(true);
    hungry[0]!.alive = false;
    expect(viewFor(s, "p5").alerts.famine).toBe(false);
  });

  it("counts a Mush whose satiety would leave a human hungry towards famine", () => {
    const s = ship();
    const hungry = s.players.slice(0, famineHungry);
    for (const p of hungry) starve(s, p);
    hungry[0]!.role = "mush";
    expect(viewFor(s, "p5").alerts.famine).toBe(true);
    hungry[0]!.satietyZeroSince = s.cycle;
    expect(viewFor(s, "p5").alerts.famine).toBe(false);
  });

  it("shows them to a living player without an iTrackie, wherever the ship's problems are", () => {
    const s = ship();
    s.ship.oxygen = 0;
    s.ship.hull = 1;
    for (const p of s.players.slice(0, famineHungry)) starve(s, p);
    player(s, "p5").room = "NEXUS";
    expect(viewFor(s, "p5").alerts).toMatchObject({ lowOxygen: true, lowHull: true, famine: true });
  });

  it("counts one each, and one per crew member lost on a planet, in the ship-wide total", () => {
    const s = ship();
    expect(shipAlertTotal(s)).toBe(0);
    s.ship.oxygen = lowOxygen;
    s.ship.hull = lowHull;
    for (const p of s.players.slice(0, famineHungry)) starve(s, p);
    player(s, "p4").room = "LOST:x";
    player(s, "p5").room = "LOST:y";
    expect(shipAlertTotal(s)).toBe(3 + 2);
  });
});
