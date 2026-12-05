// End-of-game glory (#546; rules-design.md "Glory"): Return to Sol, Eden, the Mush victory and the research paid
// again, granted by endGame to the living before sealed gains are revealed; and the Persecutor's sealed ±8 per curse.

import { describe, expect, it } from "vitest";
import type { CharacterId } from "../src/characters.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { killPlayer } from "../src/death.ts";
import { SUPER_CALC_EQUIPMENT } from "../src/equipment.ts";
import { destroyShip } from "../src/hunters.ts";
import { CAT_ITEM, TREE_POT_ITEM } from "../src/itemIds.ts";
import { spawnInRoom } from "../src/items.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState, GloryCause, PlayerId } from "../src/types.ts";
import { endGame } from "../src/victory.ts";
import { makeSeats, noCharacterModifiers, pickSkill, player, testConfig } from "./support.ts";

/**
 * p0 Mush, p1–p3 human, all in the lab, as characters with no glory of their own at the end (Kuan Ti and Terrence
 * male, Hua and Eleesha female), no skills, no cat and no alien plant.
 */
function ship(characters: CharacterId[] = ["kuanti", "terrence", "hua", "eleesha"], computeChance = 0.33): GameState {
  const config = testConfig({ maxAp: 99, startAp: 50, mushCount: 1, eden: { compute: { successChance: computeChance } } });
  const s = createGame(makeSeats(4), noCharacterModifiers(config), 5, { p0: "mush" });
  s.players.forEach((p, i) => {
    p.room = "LABORATORY";
    p.character = characters[i]!;
    p.skills = [];
  });
  s.items = s.items.filter((i) => i.type !== CAT_ITEM && i.plant === undefined);
  return s;
}

const pts = (cause: GloryCause) => DEFAULT_CONFIG.glory[cause].points;
const score = (s: GameState, id: PlayerId) => player(s, id).glory.score;
const asHuman = (s: GameState, id: PlayerId) => player(s, id).glory.asHuman;
const tally = (s: GameState, cause: GloryCause, id: PlayerId) => player(s, id).glory.byCause[cause];

describe("end-of-game glory config (#546)", () => {
  it("pins the numbers", () => {
    const causes = ["TR_ANATHEM", "RETURN_TO_SOL", "SOL_MUSH_INTRUDER", "SOL_MUSH_INVASION", "MUSH_VICTORY", "EDEN_AT_LEAST", "EDEN_ONE_MAN", "EDEN_SEXY", "EDEN_CAT", "EDEN_NO_CAT", "EDEN_MUSH_CAT", "EDEN_MICROBES", "EDEN_ALIEN_PLANT", "EDEN_ALIEN_PLANT_PLUS", "EDEN_ENGINEERS", "EDEN_BIOLOGISTS", "PREGNANT_IN_EDEN", "EDEN_PREGNANT", "EDEN_COMPUTED", "EDEN_MUSH_INTRUDER"] as const;
    expect(causes.map(pts)).toEqual([8, 20, -10, 16, 8, 6, 1, 4, 4, -4, -8, -4, 1, 3, 6, 3, 8, 4, 4, -16]);
    expect(causes.filter((c) => DEFAULT_CONFIG.glory[c].sealed)).toEqual(["TR_ANATHEM"]);
    expect(causes.filter((c) => DEFAULT_CONFIG.glory[c].team === "mush")).toEqual(["SOL_MUSH_INVASION", "MUSH_VICTORY", "EDEN_MUSH_INTRUDER"]);
  });
});

describe("Return to Sol", () => {
  it("pays every living human +20 and −10 per living Mush; each living Mush +16, and their human ledger the human rows", () => {
    const s = ship();
    endGame(s, "mush", "sol");
    const human = pts("RETURN_TO_SOL") + pts("SOL_MUSH_INTRUDER");
    expect(["p1", "p2", "p3"].map((id) => score(s, id))).toEqual([human, human, human]);
    expect(tally(s, "SOL_MUSH_INTRUDER", "p1")).toEqual({ n: 1, points: pts("SOL_MUSH_INTRUDER") });
    expect(score(s, "p0")).toBe(pts("SOL_MUSH_INVASION"));
    expect(asHuman(s, "p0")).toBe(human);
  });

  it("counts only the living: the dead earn nothing, a dead Mush costs nothing", () => {
    const s = ship();
    killPlayer(s, player(s, "p0"), "beaten");
    killPlayer(s, player(s, "p3"), "beaten");
    endGame(s, "humans", "sol");
    expect([score(s, "p1"), score(s, "p3")]).toEqual([pts("RETURN_TO_SOL"), 0]);
    expect(score(s, "p0")).toBe(0);
  });

  it("pays every completed research's category again to the living humans; unfinished ones pay nothing", () => {
    const s = ship();
    s.research.MYCOSCAN = 100;
    s.research.ANTI_MUSH_SERUM = 100;
    s.research.MUSH_LANGUAGE = 50;
    endGame(s, "mush", "sol");
    expect(tally(s, "RESEARCH_SMALL", "p1")).toEqual({ n: 1, points: pts("RESEARCH_SMALL") });
    expect(tally(s, "RESEARCH_BRILLIANT", "p1")).toEqual({ n: 1, points: pts("RESEARCH_BRILLIANT") });
    expect(tally(s, "RESEARCH_STANDARD", "p1")).toBeUndefined();
    expect(tally(s, "RESEARCH_SMALL", "p0")).toBeUndefined();
  });
});

describe("Mush victory", () => {
  it("pays every living Mush +8 when the last human dies or the ship is destroyed, never on Sol", () => {
    for (const ending of ["humans_dead", "ship_destroyed"] as const) {
      const s = ship();
      endGame(s, "mush", ending);
      expect([score(s, "p0"), score(s, "p1")]).toEqual([pts("MUSH_VICTORY"), 0]);
    }
    const sol = ship();
    endGame(sol, "mush", "sol");
    expect(tally(sol, "MUSH_VICTORY", "p0")).toBeUndefined();
  });

  it("pays the Mush the explosion kills, since they were alive when it happened", () => {
    const s = ship();
    destroyShip(s);
    expect(player(s, "p0").alive).toBe(false);
    expect(tally(s, "MUSH_VICTORY", "p0")).toEqual({ n: 1, points: pts("MUSH_VICTORY") });
  });

  it("logs a private line for a loss as a loss", () => {
    const s = ship();
    endGame(s, "humans", "eden");
    expect(viewFor(s, "p0").log.find((e) => e.key === "gloryLost")?.params).toMatchObject({ gloryCause: "EDEN_MUSH_INTRUDER", points: -pts("EDEN_MUSH_INTRUDER") });
  });
});

describe("Eden", () => {
  it("base rows: +6, +1 per living crew member, both sexes, no cat; the Mush −16 and the human rows on their human ledger", () => {
    const s = ship();
    endGame(s, "humans", "eden");
    const human = pts("EDEN_AT_LEAST") + 4 * pts("EDEN_ONE_MAN") + pts("EDEN_SEXY") + pts("EDEN_NO_CAT");
    expect(["p1", "p2", "p3"].map((id) => score(s, id))).toEqual([human, human, human]);
    expect(score(s, "p0")).toBe(pts("EDEN_MUSH_INTRUDER"));
    expect(asHuman(s, "p0")).toBe(human);
  });

  it("no Pluralism with one sex, nor with Andie as the only other", () => {
    const s = ship(["kuanti", "terrence", "andie", "chao"]);
    endGame(s, "humans", "eden");
    expect(tally(s, "EDEN_SEXY", "p1")).toBeUndefined();
  });

  it("the cat aboard: +4 healthy, −8 infected", () => {
    const healthy = ship();
    spawnInRoom(healthy, "LABORATORY", CAT_ITEM);
    endGame(healthy, "humans", "eden");
    expect(tally(healthy, "EDEN_CAT", "p1")).toEqual({ n: 1, points: pts("EDEN_CAT") });
    const infected = ship();
    spawnInRoom(infected, "LABORATORY", CAT_ITEM, 1, { mush: true });
    endGame(infected, "humans", "eden");
    expect(tally(infected, "EDEN_MUSH_CAT", "p1")).toEqual({ n: 1, points: pts("EDEN_MUSH_CAT") });
    expect(tally(infected, "EDEN_NO_CAT", "p1")).toBeUndefined();
  });

  it("−4 per living crew member with a disease (not an injury), any role", () => {
    const s = ship();
    const disease = s.config.diseases.allDiseases[0]!;
    for (const id of ["p0", "p2"]) player(s, id).diseaseTrackers.push({ name: disease, duration: 5, resistance: 8, complete: false, forever: false });
    player(s, "p3").diseaseTrackers.push({ name: s.config.diseases.allInjuries[0]!, duration: 99, resistance: 8, complete: false, forever: true });
    endGame(s, "humans", "eden");
    expect(tally(s, "EDEN_MICROBES", "p1")).toEqual({ n: 2, points: 2 * pts("EDEN_MICROBES") });
  });

  it("+1 per alien species growing aboard to the humans, +3 more to Ian; duplicates and bananas don't count", () => {
    const s = ship(["kuanti", "ian", "hua", "eleesha"]);
    const plant = (species: string) => ({ plant: { species, age: 0, thirst: 0, sick: false } });
    spawnInRoom(s, "HYDROPONIC_GARDEN", TREE_POT_ITEM, 2, plant("fruit01"));
    spawnInRoom(s, "HYDROPONIC_GARDEN", TREE_POT_ITEM, 1, plant("fruit02"));
    spawnInRoom(s, "HYDROPONIC_GARDEN", TREE_POT_ITEM, 1, plant("fruit_banana"));
    endGame(s, "humans", "eden");
    expect(tally(s, "EDEN_ALIEN_PLANT", "p2")).toEqual({ n: 2, points: 2 * pts("EDEN_ALIEN_PLANT") });
    expect(tally(s, "EDEN_ALIEN_PLANT_PLUS", "p1")).toEqual({ n: 2, points: 2 * pts("EDEN_ALIEN_PLANT_PLUS") });
    expect(tally(s, "EDEN_ALIEN_PLANT_PLUS", "p2")).toBeUndefined();
  });

  it("+6 to Technicians; +3 to Biologists, Nurses and Medics; a Mush's on the human ledger only", () => {
    const s = ship();
    player(s, "p1").skills = ["engineer"];
    player(s, "p2").skills = ["medic"];
    player(s, "p3").skills = ["first_aid", "biologist"];
    player(s, "p0").skills = ["engineer"];
    endGame(s, "humans", "eden");
    expect(tally(s, "EDEN_ENGINEERS", "p1")).toEqual({ n: 1, points: pts("EDEN_ENGINEERS") });
    expect(tally(s, "EDEN_BIOLOGISTS", "p2")).toEqual({ n: 1, points: pts("EDEN_BIOLOGISTS") });
    expect(tally(s, "EDEN_BIOLOGISTS", "p3")).toEqual({ n: 1, points: pts("EDEN_BIOLOGISTS") });
    expect(tally(s, "EDEN_ENGINEERS", "p0")).toBeUndefined();
    expect(asHuman(s, "p0") - asHuman(s, "p2")).toBe(pts("EDEN_ENGINEERS") - pts("EDEN_BIOLOGISTS"));
  });

  it("pregnancy: +8 per pregnant crew member to the humans, +4 to each pregnant player whatever the role", () => {
    const s = ship();
    player(s, "p0").statuses.push("pregnant");
    player(s, "p2").statuses.push("pregnant");
    endGame(s, "humans", "eden");
    expect(tally(s, "PREGNANT_IN_EDEN", "p1")).toEqual({ n: 2, points: 2 * pts("PREGNANT_IN_EDEN") });
    expect(tally(s, "EDEN_PREGNANT", "p0")).toEqual({ n: 1, points: pts("EDEN_PREGNANT") });
    expect(tally(s, "EDEN_PREGNANT", "p1")).toBeUndefined();
  });

  it("+4 to whoever computed Eden, through Compute", () => {
    const s = ship(undefined, 1);
    const calc = `NEXUS_ROOM:${SUPER_CALC_EQUIPMENT}`;
    (s.equipment.NEXUS_ROOM ??= []).push({ id: calc, type: SUPER_CALC_EQUIPMENT });
    spawnInRoom(s, "NEXUS_ROOM", s.config.eden.compute.fragmentItem, s.config.eden.compute.fragments);
    player(s, "p2").room = "NEXUS_ROOM";
    const r = applyAction(s, "p2", { type: "compute_eden", equipment: calc });
    if (!r.ok) throw new Error(r.error);
    endGame(r.state, "humans", "eden");
    expect(tally(r.state, "EDEN_COMPUTED", "p2")).toEqual({ n: 1, points: pts("EDEN_COMPUTED") });
    expect(tally(r.state, "EDEN_COMPUTED", "p1")).toBeUndefined();
  });
});

describe("Persecutor", () => {
  /** p1 a Persecutor, in the lab with everyone. */
  const persecutor = () => pickSkill(ship(), "p1", "juge");

  it("each curse seals +8 on a Mush, −8 on a human; nothing shows until the end", () => {
    let s = persecutor();
    for (const target of ["p0", "p2", "p0"]) {
      const r = applyAction(s, "p1", { type: "anathema", target });
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
    expect(player(s, "p1").glory.sealed.TR_ANATHEM).toEqual({ n: 3, points: 2 * pts("TR_ANATHEM") - pts("TR_ANATHEM") });
    expect([score(s, "p1"), asHuman(s, "p1")]).toEqual([0, 0]);
    expect(viewFor(s, "p1").log.some((e) => e.key === "gloryGained" || e.key === "gloryLost")).toBe(false);
    endGame(s, "humans", "humans_dead");
    expect(tally(s, "TR_ANATHEM", "p1")).toEqual({ n: 3, points: pts("TR_ANATHEM"), sealed: pts("TR_ANATHEM") });
  });
});
