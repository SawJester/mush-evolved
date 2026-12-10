import { applyInput, DEFAULT_CONFIG, startGame, viewFor, type GameState } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import type { BotMemory } from "../src/bots/goals/types.ts";
import { newFireMemory } from "../src/bots/fireShare.ts";
import { formatItemLine, newItemMemory, observeItems, parseItemLine, roomsHolding, SHARED_ITEMS } from "../src/bots/itemShare.ts";
import { newJumpMemory } from "../src/bots/planetShare.ts";
import { exploredOn, exploredSectors } from "../src/bots/explored.ts";
import { newExpeditionEndMemory } from "../src/bots/expeditionShare.ts";
import { newMoraleMemory } from "../src/bots/moraleShare.ts";
import { newTankMemory } from "../src/bots/tankShare.ts";
import { newFuelMemory } from "../src/bots/fuelShare.ts";
import { newBedMemory } from "../src/bots/bedShare.ts";
import { seats } from "../src/testing/fakes.ts";

const config = { ...DEFAULT_CONFIG, manualCycles: true };
const freshGame = (): GameState => startGame({ seats: seats(0), config, seed: 1, rulesVersion: "test" });

const makeMemory = (): BotMemory => ({
  reserve: 2,
  scripted: true,
  language: "en",
  ended: new Set(),
  today: new Set(),
  once: new Set(),
  visited: new Set(),
  shrinks: new Set(),
  fullBeds: new Map(),
  beds: newBedMemory(),
  lastExpedition: null,
  asteroidsOnly: null,
  items: newItemMemory(),
  fires: newFireMemory(),
  tanks: newTankMemory(),
  morale: newMoraleMemory(),
  expeditionEnd: newExpeditionEndMemory(),
  fuel: newFuelMemory(),
  combustion: null,
  holdSince: null,
  jump: newJumpMemory(),
  heading: null,
  cancelHold: false,
  justJumped: false,
  failedReason: null,
  roll: () => 0,
});

describe("expedition gear sharing (itemShare.ts)", () => {
  const gear = ["space_suit", "rope", "quad_compass", "white_flag", "drill"] as const;

  it("includes expedition gear in SHARED_ITEMS and parses its lines", () => {
    for (const type of gear) {
      expect(SHARED_ITEMS).toContain(type);
      expect(parseItemLine(formatItemLine({ type, room: "LABORATORY", present: true }))).toEqual({ type, room: "LABORATORY", present: true });
      expect(parseItemLine(formatItemLine({ type, room: "CORRIDOR_A", present: false }))).toEqual({ type, room: "CORRIDOR_A", present: false });
    }
  });

  it("shares and learns where expedition gear lies", () => {
    const game = freshGame();
    const botA = game.players[0]!.id;
    const botB = game.players[1]!.id;
    const room = "CORRIDOR_A";
    game.items = game.items.filter((i) => i.at.kind !== "room" || (i.at.id !== room && i.at.id !== "REFECTORY"));
    game.items.push({ id: "suit-1", type: "space_suit", at: { kind: "room", id: room } });
    game.players[0]!.room = room;
    game.players[1]!.room = "REFECTORY";

    const memA = makeMemory();
    const post = observeItems(viewFor(game, botA), memA);
    expect(post).toEqual({ type: "chat", channel: "global", text: `Item: space_suit in ${room}` });
    expect(roomsHolding(memA, "space_suit")).toEqual([room]);

    const said = applyInput(game, { ...post!, by: botA });
    expect(said.ok).toBe(true);
    if (!said.ok) return;

    const memB = makeMemory();
    expect(observeItems(viewFor(said.state, botB), memB)).toBeNull();
    expect(roomsHolding(memB, "space_suit")).toEqual([room]);
  });
});

describe("explored sectors from published reports (explored.ts, #676)", () => {
  it("extracts explored sectors while skipping landing and again events", () => {
    const explored = exploredSectors([
      { sector: "LANDING", kind: "nothing" },
      { sector: "FOREST", kind: "again" },
      { sector: "OXYGEN", kind: "oxygen", amount: 2 },
      { sector: "FOREST", kind: "nothing" },
    ]);
    expect(explored).toEqual(["OXYGEN", "FOREST"]);
  });

  it("reads every report published under the planet's entry, oldest first, and none while the expedition is away", () => {
    const game = freshGame();
    const crewId = game.players[0]!.id;
    const commanderId = game.players[1]!.id;
    const crew = [game.players[0]!.character];
    game.expeditions.push(
      { id: "ex-1", members: [crewId], crew, planet: "Fugunys", events: [{ sector: "LANDING", kind: "nothing" }, { sector: "OXYGEN", kind: "oxygen", amount: 2 }, { sector: "FOREST", kind: "nothing" }] },
      { id: "ex-2", members: [crewId], crew, planet: "Fugunys", events: [{ sector: "HYDROCARBON", kind: "fuel", amount: 2 }] },
    );
    game.sharedPlanets.push({ id: "sp-1", planet: "p-1", name: "Fugunys", sectors: [null, null, null], text: "", by: null, day: 1, cycleOfDay: 1, stale: false, reports: [] });
    expect(exploredOn(viewFor(game, commanderId), "Fugunys")).toEqual([]);
    game.sharedPlanets[0]!.reports = ["ex-1", "ex-2"];
    expect(exploredOn(viewFor(game, commanderId), "Fugunys")).toEqual(["OXYGEN", "FOREST", "HYDROCARBON"]);
    expect(exploredOn(viewFor(game, commanderId), "Elsewhere")).toEqual([]);
  });
});
