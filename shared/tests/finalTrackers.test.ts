import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { fullViewFor } from "../src/fullView.ts";
import { ITRACKIE_ITEM, TREE_POT_ITEM } from "../src/itemIds.ts";
import { offeredProjects } from "../src/projectEffects.ts";
import { PROJECT_COMPLETE } from "../src/projects.ts";
import { revealFor, roomViewFor } from "../src/replayView.ts";
import { RESEARCH_COMPLETE } from "../src/research.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { clone, makeSeats, player } from "./support.ts";

const seats = makeSeats(4, "others");

function setupShip(): GameState {
  const s = createGame(seats, structuredClone(DEFAULT_CONFIG), 42);
  for (const p of s.players) p.role = "human";
  player(s, "p3").role = "mush";

  // p0: alive in Bridge with iTrackie
  player(s, "p0").room = "BRIDGE";
  player(s, "p0").skills = [];
  // p1: dead (no room access)
  player(s, "p1").alive = false;
  // p2: alive in Bridge without iTrackie
  player(s, "p2").room = "BRIDGE";
  player(s, "p2").skills = [];
  s.items = s.items.filter((i) => !(i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p2"));

  // Research: one complete, one unfinished
  s.research = { MYCOSCAN: RESEARCH_COMPLETE, PATULINE_SCRAMBLER: 37 };

  // Projects: one completed, one offered with progress, one offered at 0%, one non-offered (discarded) with progress
  const offered = offeredProjects(s);
  const firstOffered = offered[0]!;
  const secondOffered = offered[1]!;
  const nonOffered = s.projectDeck.find((id) => !offered.includes(id))!;
  // Remove a project from deck to simulate a discarded project that still had partial progress
  s.projectDeck = s.projectDeck.filter((id) => id !== nonOffered);
  s.projects = {
    PLASMA_SHIELD: PROJECT_COMPLETE,
    [firstOffered]: 55,
    [nonOffered]: 20,
  };
  // Lying/stale project share
  s.sharedProjects = { cards: [{ project: secondOffered, percent: 90 }], by: "p3", day: 1, cycleOfDay: 2 };

  // PILGRED: real 42%, lying share 99%
  s.pilgred.progress = 42;
  s.sharedPilgred = { percent: 99, text: "Almost repaired!", by: "p3", day: 1, cycleOfDay: 3 };

  // Botany: real plants in garden room + one pot outside garden (ignored), plus a lying share
  const gardenRoom = s.config.botany.gardenRoom;
  s.items = s.items.filter((i) => i.type !== TREE_POT_ITEM);
  s.items.push(
    {
      id: "pot-banana",
      type: TREE_POT_ITEM,
      at: { kind: "room", id: gardenRoom },
      plant: { species: "fruit_banana", age: null, thirst: 1, sick: true, sickCycles: 2 },
    },
    {
      id: "pot-alien",
      type: TREE_POT_ITEM,
      at: { kind: "room", id: gardenRoom },
      plant: { species: "fruit01", age: 3, thirst: 2, sick: false },
    },
    {
      id: "pot-outside",
      type: TREE_POT_ITEM,
      at: { kind: "room", id: "BRIDGE" },
      plant: { species: "fruit_banana", age: null, thirst: 0, sick: false },
    },
  );
  s.sharedPlants = {
    plants: [{ species: "fruit_banana", effects: "+99 AP", thirst: 0, sickCycles: null, young: false }],
    text: "All healthy!",
    by: "p3",
    day: 1,
    cycleOfDay: 4,
  };

  // Astrophysics: one planet still in state.planets with mislabeled shared sectors, and one lost planet no longer in state.planets
  s.planets.p0 = [
    {
      id: "pl-1",
      name: "Kepler",
      direction: "N",
      distance: 2,
      sectors: [
        { tag: "FOREST", known: true },
        { tag: "HYDROCARBON", known: false },
        { tag: "PREDATOR", known: false },
      ],
    },
  ];
  s.expeditions.push({
    id: "ex-1",
    planet: "Kepler",
    crew: ["ian"],
    members: ["p0"],
    events: [{ sector: "LANDING", kind: "nothing" }],
  });
  s.sharedPlanets = [
    {
      id: "sp-1",
      planet: "pl-1",
      name: "Kepler",
      sectors: ["OXYGEN", null, null], // lie + unknown
      text: "Totally safe oxygen planet",
      by: "p3",
      day: 1,
      cycleOfDay: 5,
      stale: false,
      reports: ["ex-1"],
    },
    {
      id: "sp-2",
      planet: "pl-gone",
      name: "LostWorld",
      sectors: ["SWAMP", null],
      text: "We jumped away",
      by: "p0",
      day: 1,
      cycleOfDay: 6,
      stale: true,
      reports: [],
    },
  ];

  return s;
}

describe("finalTrackersView (#767)", () => {
  it("is null for every seat while the game is playing and when retired", () => {
    const playing = setupShip();
    for (const p of playing.players) {
      expect(viewFor(playing, p.id).finalTrackers).toBeNull();
    }
    const fullPlaying = fullViewFor(playing, null);
    expect(revealFor(fullPlaying, "p0").view.finalTrackers).toBeNull();
    expect(roomViewFor(fullPlaying, "BRIDGE", false).view.finalTrackers).toBeNull();
    expect(roomViewFor(fullPlaying, "BRIDGE", true).view.finalTrackers).toBeNull();

    const retired = clone(playing);
    retired.phase = "ended";
    retired.ending = "retired";
    retired.winner = null;
    for (const p of retired.players) {
      expect(viewFor(retired, p.id).finalTrackers).toBeNull();
    }
  });

  it("fills every tracker from real state once ended for all seats (living, dead, no iTrackie) and replays", () => {
    const ended = setupShip();
    ended.phase = "ended";
    ended.ending = "sol";
    ended.winner = "humans";

    const offered = offeredProjects(ended);
    const firstOffered = offered[0]!;
    const secondOffered = offered[1]!;

    const v0 = viewFor(ended, "p0");
    const vDead = viewFor(ended, "p1");
    const vNoTrackie = viewFor(ended, "p2");

    // Every seat gets the exact same finalTrackers, including dead and no-iTrackie seats.
    expect(v0.finalTrackers).not.toBeNull();
    expect(vDead.finalTrackers).toEqual(v0.finalTrackers);
    expect(vNoTrackie.finalTrackers).toEqual(v0.finalTrackers);

    const ft = v0.finalTrackers!;

    // Research: real progress, unfinished included.
    expect(ft.research).toEqual({ MYCOSCAN: RESEARCH_COMPLETE, PATULINE_SCRAMBLER: 37 });

    // NERON: offered at end (0% included), completed, and any others with progress; ignores lying share.
    expect(ft.projects.PLASMA_SHIELD).toBe(PROJECT_COMPLETE);
    expect(ft.projects[firstOffered]).toBe(55);
    expect(ft.projects[secondOffered]).toBe(0);
    expect(Object.values(ft.projects)).toContain(20); // discarded project with 20% progress
    expect(ft.discardedProjects).toEqual(Object.keys(ft.projects).filter((id) => ft.projects[id] === 20));
    expect(ft.projects[secondOffered]).not.toBe(90); // lying share ignored

    // PILGRED: real repair percent, not the lying 99% share.
    expect(ft.pilgred).toBe(42);

    // Botany: only garden room plants, real thirst / disease cyclesLeft / young / alien fruit effects (even for seats without fruit lore).
    expect(v0.fruitEffects).toBeNull(); // p0 had no fruit lore
    expect(ft.plants).toHaveLength(2);
    const banana = ft.plants[0]!;
    expect(banana.species).toBe("fruit_banana");
    expect(banana.thirst).toBe(1);
    expect(banana.cyclesLeft).toBe(ended.config.botany.diseaseDeathCycles - 2 + 1);
    expect(banana.young).toBe(false);
    expect(banana.deltas.ap).toBeGreaterThan(0);
    expect(banana.fruit).toBeUndefined();

    const alien = ft.plants[1]!;
    const realAlien = ended.fruits.fruit01!;
    expect(alien.species).toBe("fruit01");
    expect(alien.thirst).toBe(2);
    expect(alien.cyclesLeft).toBeNull();
    expect(alien.young).toBe(true);
    expect(alien.deltas.ap).toBe(1 + realAlien.ap);
    expect(alien.fruit).toEqual({ buffs: realAlien.buffs, diseases: realAlien.diseases });

    // Astrophysics: real sector tags for existing planets; lost planets keep shared sectors; notes and reports preserved; never `planet` id.
    expect(ft.planets).toHaveLength(2);
    expect(ft.planets[0]).toMatchObject({
      id: "sp-1",
      name: "Kepler",
      sectors: ["FOREST", "HYDROCARBON", "PREDATOR"],
      text: "Totally safe oxygen planet",
      by: "p3",
      stale: false,
    });
    expect(ft.planets[0]!.reports).toHaveLength(1);
    expect("planet" in ft.planets[0]!).toBe(false);

    expect(ft.planets[1]).toMatchObject({
      id: "sp-2",
      name: "LostWorld",
      sectors: ["SWAMP", null],
      text: "We jumped away",
      stale: false, // shown like the rest once the game is over
    });

    // Replay builders produce the same finalTrackers on the ended frame.
    const fullEnded = fullViewFor(ended, null);
    expect(revealFor(fullEnded, "p0").view.finalTrackers).toEqual(ft);
    expect(roomViewFor(fullEnded, "BRIDGE", false).view.finalTrackers).toEqual(ft);
    expect(roomViewFor(fullEnded, "BRIDGE", true).view.finalTrackers).toEqual(ft);
  });
});
