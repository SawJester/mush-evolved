// Character glory, crew and space (#548; rules-design.md "Glory"): Eleesha, Paola, Frieda, Jin Su, Roland, Hua, Chao,
// Gioele, Stephen and Janice earn their own causes, paid to whoever plays the character (a Mush on the human ledger
// only), whoever caused it.

import { describe, expect, it } from "vitest";
import { ScanPlanetAction } from "../src/actions/scan_planet.ts";
import { TurretAttackAction } from "../src/actions/turret_attack.ts";
import type { CharacterId } from "../src/characters.ts";
import { applyXyloph, rebelReached } from "../src/comms.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { killPlayer } from "../src/death.ts";
import { runExpedition } from "../src/expeditions.ts";
import { arriveShip } from "../src/navigation.ts";
import { selectMush } from "../src/preselection.ts";
import { createGame } from "../src/rules.ts";
import { setTitleHolder } from "../src/titles.ts";
import type { ExpeditionEventRule, GameState, GloryCause, PlanetTag, PlayerId } from "../src/types.ts";
import { makeSeats, noCharacterModifiers, player, testConfig } from "./support.ts";

/** p0 Mush, p1–p3 human, everyone in the lab; p1 plays `who`, the others characters with no glory of their own here. */
function ship(who: CharacterId): GameState {
  const s = createGame(makeSeats(4), noCharacterModifiers(testConfig({ maxAp: 99, startAp: 50, mushCount: 1 })), 5, { p0: "mush" });
  const others: CharacterId[] = ["ian", "terrence", "kuanti"];
  for (const p of s.players) {
    p.room = "LABORATORY";
    p.character = p.id === "p1" ? who : others.pop()!;
  }
  return s;
}

const pts = (cause: GloryCause) => DEFAULT_CONFIG.glory[cause].points;
const ledgers = (s: GameState, id: PlayerId) => [player(s, id).glory.score, player(s, id).glory.asHuman];
const tally = (s: GameState, cause: GloryCause, id: PlayerId = "p1") => player(s, id).glory.byCause[cause];
const nobodyElse = (s: GameState) => expect(["p0", "p2", "p3"].map((id) => player(s, id).glory.asHuman)).toEqual([0, 0, 0]);

const CAUSES = ["REBEL_CONTACT", "LOOKING_FOR_KIVANC", "PLANET_SEARCHER", "PLANET_FINDER", "FAST_FORWARD", "HUNTER_NEMESIS", "EXPLORATOR", "PSYCHOPAT", "MUSH_FEAR", "AMBITIOUS", "PRETTY_COOK", "ALIEN_FRIEND"] as const;

describe("character glory config (#548)", () => {
  it("pins the numbers and the characters; none is sealed", () => {
    expect(CAUSES.map(pts)).toEqual([2, 8, 2, 1, 3, 1, 3, 3, 3, 6, 2, 3]);
    expect(CAUSES.map((c) => DEFAULT_CONFIG.glory[c].character)).toEqual(["eleesha", "paola", "frieda", "frieda", "jinsu", "roland", "hua", "chao", "gioele", "stephen", "stephen", "janice"]);
    expect(CAUSES.every((c) => DEFAULT_CONFIG.glory[c].team === "human")).toBe(true);
    expect(CAUSES.filter((c) => DEFAULT_CONFIG.glory[c].sealed)).toEqual([]);
  });
});

describe("Eleesha and Paola", () => {
  it("Eleesha earns +2 per rebel base reached, any base, whoever decoded it", () => {
    const s = ship("eleesha");
    rebelReached(s, "SIRIUS");
    rebelReached(s, "WOLF");
    expect(tally(s, "REBEL_CONTACT")).toEqual({ n: 2, points: 2 * pts("REBEL_CONTACT") });
    expect(["p0", "p2", "p3"].map((id) => tally(s, "REBEL_CONTACT", id))).toEqual([undefined, undefined, undefined]);
  });

  it("Paola earns +8 when Kivanç's entry is drawn, nothing for another entry", () => {
    const s = ship("paola");
    applyXyloph(s, "NERON_BOOST");
    expect(ledgers(s, "p1")).toEqual([0, 0]);
    applyXyloph(s, "KIVANC_TERZI_CONTACT");
    expect(ledgers(s, "p1")).toEqual([pts("LOOKING_FOR_KIVANC"), pts("LOOKING_FOR_KIVANC")]);
    nobodyElse(s);
  });
});

describe("Frieda and Jin Su", () => {
  const arrive = (s: GameState) => {
    s.planets.p2 = [{ id: "planet-1", name: "Fugunys", direction: "north", distance: 3, sectors: [] }];
    s.navigation.arriving = { planet: "planet-1" };
    arriveShip(s);
  };
  const scan = (s: GameState, by: PlayerId) => new ScanPlanetAction().apply(s, player(s, by), { type: "scan_planet", equipment: "x" });

  it("Frieda earns +2 per planet she finds; someone else's scan pays nobody", () => {
    const s = ship("frieda");
    scan(s, "p1");
    scan(s, "p2");
    expect(tally(s, "PLANET_SEARCHER")).toEqual({ n: 1, points: pts("PLANET_SEARCHER") });
    nobodyElse(s);
  });

  it("Frieda earns +1 each time the ship arrives in a planet's orbit; a jump to nowhere pays nothing", () => {
    const s = ship("frieda");
    arrive(s);
    s.navigation.arriving = { planet: null };
    arriveShip(s);
    expect(tally(s, "PLANET_FINDER")).toEqual({ n: 1, points: pts("PLANET_FINDER") });
  });

  it("Jin Su earns +3 per arrival in orbit while he is Commander, nothing otherwise", () => {
    const s = ship("jinsu");
    setTitleHolder(s, "commander", "p2");
    arrive(s);
    expect(tally(s, "FAST_FORWARD")).toBeUndefined();
    setTitleHolder(s, "commander", "p1");
    arrive(s);
    expect(tally(s, "FAST_FORWARD")).toEqual({ n: 1, points: pts("FAST_FORWARD") });
    expect(tally(s, "FAST_FORWARD", "p2")).toBeUndefined();
  });
});

describe("Roland", () => {
  it("earns +1 per hunter he shoots down, on top of Daedalus defender", () => {
    const s = ship("roland");
    for (const by of ["p1", "p2"]) {
      s.hunters.list.push({ id: "h1", hp: 1, hitChance: 0, target: null, type: "hunter", countdown: null });
      new TurretAttackAction().apply(s, player(s, by), { type: "turret_attack", equipment: "LASER_TURRET_A_0:TURRET_COMMAND", hunter: "h1" });
    }
    expect(tally(s, "HUNTER_NEMESIS")).toEqual({ n: 1, points: pts("HUNTER_NEMESIS") });
    expect(tally(s, "HUNTER_NEMESIS", "p2")).toBeUndefined();
  });
});

describe("Chao and Gioele", () => {
  it("Chao earns +3 per killing blow on anyone, human or Mush; a death he didn't cause pays nothing", () => {
    const s = ship("chao");
    s.players.push(...[4, 5].map((i) => ({ ...structuredClone(player(s, "p2")), id: `p${i}` })));
    killPlayer(s, player(s, "p2"), "beaten", player(s, "p1"));
    killPlayer(s, player(s, "p0"), "beaten", player(s, "p1"));
    killPlayer(s, player(s, "p4"), "starvation");
    expect(tally(s, "PSYCHOPAT")).toEqual({ n: 2, points: 2 * pts("PSYCHOPAT") });
  });

  it("Gioele earns +3 per Mush death, any cause, and nothing for a human's", () => {
    const s = ship("gioele");
    s.players.push({ ...structuredClone(player(s, "p0")), id: "p4" });
    killPlayer(s, player(s, "p2"), "starvation");
    killPlayer(s, player(s, "p0"), "starvation");
    expect(tally(s, "MUSH_FEAR")).toEqual({ n: 1, points: pts("MUSH_FEAR") });
  });

  it("Gioele's is sealed when NERON doesn't announce the death", () => {
    const s = ship("gioele");
    s.players.push({ ...structuredClone(player(s, "p0")), id: "p4" });
    s.bios.death_announcements = false;
    killPlayer(s, player(s, "p0"), "starvation");
    expect(tally(s, "MUSH_FEAR")).toBeUndefined();
    expect(player(s, "p1").glory.sealed.MUSH_FEAR).toEqual({ n: 1, points: pts("MUSH_FEAR") });
  });
});

describe("Stephen: titles", () => {
  it("earns +6 the first time he holds each title, never twice for the same one", () => {
    const s = ship("stephen");
    setTitleHolder(s, "commander", "p1");
    setTitleHolder(s, "commander", "p2");
    setTitleHolder(s, "commander", "p1");
    setTitleHolder(s, "comms_officer", "p1");
    expect(tally(s, "AMBITIOUS")).toEqual({ n: 2, points: 2 * pts("AMBITIOUS") });
    expect(s.ambitiousTitles).toEqual(["commander", "comms_officer"]);
    nobodyElse(s);
  });

  it("a title he holds from the start pays, with or without pre-selection", () => {
    const seats = makeSeats(4).map((seat, i) => (i === 0 ? { ...seat, character: "stephen" as const } : seat));
    const config = noCharacterModifiers(testConfig({ mushCount: 1 }));
    const s = createGame(seats, config, 5, { p1: "mush" });
    const held = Object.values(s.titles).filter((id) => id === "p0").length;
    expect(held).toBeGreaterThan(0);
    expect(tally(s, "AMBITIOUS", "p0")).toEqual({ n: held, points: held * pts("AMBITIOUS") });

    const pre = createGame(seats, { ...config, preselection: { ...DEFAULT_CONFIG.preselection!, seats: 4, minPlayers: 1 } }, 5);
    expect(pre.preselection).toBe(true);
    expect(tally(pre, "AMBITIOUS", "p0")).toBeUndefined();
    selectMush(pre);
    const heldAfter = Object.values(pre.titles).filter((id) => id === "p0").length;
    expect(tally(pre, "AMBITIOUS", "p0")?.n ?? 0).toBe(heldAfter);
  });

  it("a Mush Stephen earns it on his human ledger only", () => {
    const s = ship("ian");
    player(s, "p0").character = "stephen";
    for (const id of ["commander", "neron_admin", "comms_officer"] as const) setTitleHolder(s, id, "p2");
    setTitleHolder(s, "neron_admin", "p0");
    expect(ledgers(s, "p0")).toEqual([0, pts("AMBITIOUS")]);
  });
});

describe("expeditions: Hua, Stephen and Janice", () => {
  /** p1 (`who`) and p2 explore a planet of `tags`, every table replaced by `events`; returns the state after. */
  function explore(who: CharacterId, tags: PlanetTag[], events: Record<string, ExpeditionEventRule[]>): GameState {
    const s = ship(who);
    s.config = { ...s.config, instantExpeditions: true, expedition: { ...s.config.expedition, events: { ...s.config.expedition.events, LANDING: [{ kind: "nothing", weight: 1 }], ...events } } };
    s.planets.p3 = [{ id: "planet-1", name: "Fugunys", direction: "north", distance: 3, sectors: tags.map((tag) => ({ tag, known: false })) }];
    s.navigation.orbit = "planet-1";
    for (const id of ["p1", "p2"]) {
      player(s, id).room = "ICARUS";
      s.items.push({ id: `suit-${id}`, type: "space_suit", at: { kind: "player", id } });
    }
    player(s, "p2").boardedIcarus = true;
    runExpedition(s, player(s, "p1"));
    return s;
  }
  const nothing: ExpeditionEventRule[] = [{ kind: "nothing", weight: 1 }];
  const fight: ExpeditionEventRule[] = [{ kind: "fight", weight: 1, creature: "CHAB_CHAB" }];

  it("Hua earns +3 as she sets out, on top of the expedition's", () => {
    const s = explore("hua", ["DESERT"], { DESERT: nothing });
    expect(tally(s, "EXPLORATOR")).toEqual({ n: 1, points: pts("EXPLORATOR") });
    expect(tally(s, "EXPEDITION")?.n).toBe(1);
    expect(tally(s, "EXPLORATOR", "p2")).toBeUndefined();
  });

  it("Stephen earns +2 per fight he is in, nothing in a sector without one", () => {
    const s = explore("stephen", ["PREDATOR", "PREDATOR", "DESERT"], { PREDATOR: fight, DESERT: nothing });
    expect(tally(s, "PRETTY_COOK")).toEqual({ n: 2, points: 2 * pts("PRETTY_COOK") });
    expect(tally(s, "PRETTY_COOK", "p2")).toBeUndefined();
  });

  it("Janice earns +3 per event in Intelligent life, whatever it is, and nothing in other alien sectors", () => {
    const s = explore("janice", ["INTELLIGENT", "INTELLIGENT", "PREDATOR"], { INTELLIGENT: nothing, PREDATOR: nothing });
    expect(tally(s, "ALIEN_FRIEND")).toEqual({ n: 2, points: 2 * pts("ALIEN_FRIEND") });
    expect(tally(s, "ALIEN_FRIEND", "p2")).toBeUndefined();
  });
});
