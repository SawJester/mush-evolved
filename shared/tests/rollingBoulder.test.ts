import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { ROLLING_BOULDER_ITEM } from "../src/itemIds.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { produceItem, spawnInRoom } from "../src/items.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { makeSeats, mustApply, player, testConfig } from "./support.ts";

const base = testConfig();
const extra = base.rollingBoulder.extraMpPerConversion;

/** A ship on cycle `cycleOfDay` of day 1, p0 with no MP so the first move converts AP, and no starting scooter or boulder. */
function ship(cycleOfDay: number) {
  const s = createGame(makeSeats(3), base, 7);
  s.items = s.items.filter((i) => i.type !== "scooter" && i.type !== ROLLING_BOULDER_ITEM);
  s.cycle = cycleOfDay;
  player(s, "p0").mp = 0;
  return s;
}

const give = (s: ReturnType<typeof ship>, type: typeof ROLLING_BOULDER_ITEM | "scooter", n = 1) => {
  for (let i = 0; i < n; i++) produceItem(s, player(s, "p0"), type);
};

function mpAfterFirstMove(s: ReturnType<typeof ship>) {
  const act = viewFor(s, "p0").actions.find((a) => a.action.type === "move")!.action;
  return player(mustApply(s, "p0", act), "p0").mp;
}

describe("Rolling Boulder", () => {
  it("pins the configured number", () => {
    expect(DEFAULT_CONFIG.rollingBoulder.extraMpPerConversion).toBe(1);
    expect(ITEM_TYPES[ROLLING_BOULDER_ITEM].notImplemented).toBeFalsy();
  });

  it("adds MP to a conversion on an even cycle of the day, in the view too", () => {
    const plain = ship(2);
    const s = ship(2);
    give(s, ROLLING_BOULDER_ITEM);
    expect(viewFor(s, "p0").movement.mpPerConversion - viewFor(plain, "p0").movement.mpPerConversion).toBe(extra);
    expect(mpAfterFirstMove(s) - mpAfterFirstMove(plain)).toBe(extra);
  });

  it("does nothing on an odd cycle of the day", () => {
    const plain = ship(3);
    const s = ship(3);
    give(s, ROLLING_BOULDER_ITEM);
    expect(mpAfterFirstMove(s)).toBe(mpAfterFirstMove(plain));
  });

  it("follows the cycle of the day, not the game-wide count", () => {
    const n = base.cyclesPerDay;
    const plain = ship(n + 2);
    const s = ship(n + 2);
    give(s, ROLLING_BOULDER_ITEM);
    expect(mpAfterFirstMove(s) - mpAfterFirstMove(plain)).toBe(extra);
  });

  it("only counts when carried, not on the floor", () => {
    const plain = ship(2);
    const s = ship(2);
    spawnInRoom(s, player(s, "p0").room, ROLLING_BOULDER_ITEM);
    expect(mpAfterFirstMove(s)).toBe(mpAfterFirstMove(plain));
  });

  it("stacks with other boulders", () => {
    const plain = ship(2);
    const s = ship(2);
    give(s, ROLLING_BOULDER_ITEM, 2);
    expect(mpAfterFirstMove(s) - mpAfterFirstMove(plain)).toBe(2 * extra);
  });

  it("stacks with the scooter", () => {
    const scooterOnly = ship(2);
    give(scooterOnly, "scooter");
    const both = ship(2);
    give(both, "scooter");
    give(both, ROLLING_BOULDER_ITEM);
    expect(mpAfterFirstMove(both) - mpAfterFirstMove(scooterOnly)).toBe(extra);
  });

  it("stacks with the scooter, which spends one charge on the move", () => {
    const s = ship(2);
    give(s, "scooter");
    give(s, ROLLING_BOULDER_ITEM);
    const act = viewFor(s, "p0").actions.find((a) => a.action.type === "move")!.action;
    const after = mustApply(s, "p0", act);
    expect(after.items.find((i) => i.type === "scooter" && i.at.kind === "player" && i.at.id === "p0")!.charges).toBe(base.scooter.charges.start - 1);
  });

  it("stacks with Sprinter", () => {
    const sprinter = ship(2);
    player(sprinter, "p0").skills.push("sprint");
    const both = ship(2);
    player(both, "p0").skills.push("sprint");
    give(both, ROLLING_BOULDER_ITEM);
    expect(mpAfterFirstMove(both) - mpAfterFirstMove(sprinter)).toBe(extra);
  });
});
