// Glory's crew achievements (#544; rules-design.md "Glory"): research, the first Sol contact, a new orbit, Wolf and a
// successful surgery to every living human (a Mush's human ledger only); an expedition to each member, any role; a
// hunter shot down to the shooter, human score only.

import { describe, expect, it } from "vitest";
import { ContactSolAction } from "../src/actions/contact_sol.ts";
import { PatrolAttackAction } from "../src/actions/patrol_attack.ts";
import { SurgeryAction } from "../src/actions/surgery.ts";
import { TurretAttackAction } from "../src/actions/turret_attack.ts";
import { rebelReached } from "../src/comms.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { runExpedition } from "../src/expeditions.ts";
import { arriveShip } from "../src/navigation.ts";
import { commandId, PATROL_SHIPS } from "../src/patrol.ts";
import { RESEARCH_COMPLETE, RESEARCH_GLORY, RESEARCH_IDS, type ResearchId } from "../src/research.ts";
import { createGame } from "../src/rules.ts";
import type { GameState, GloryCause, PlayerId } from "../src/types.ts";
import { makeSeats, mustApply, noCharacterModifiers, player, testConfig } from "./support.ts";

/** p0 Mush, p1–p3 human, everyone in the lab; no character traits or character glory (#547), plenty of AP. */
function ship(): GameState {
  const s = createGame(makeSeats(4), noCharacterModifiers(testConfig({ maxAp: 99, startAp: 50, mushCount: 1 })), 5, { p0: "mush" });
  const characters = ["ian", "terrence", "kuanti", "raluca"] as const;
  s.players.forEach((p, i) => {
    p.room = "LABORATORY";
    p.character = characters[i]!;
  });
  return s;
}

const pts = (cause: GloryCause) => DEFAULT_CONFIG.glory[cause].points;
const ledgers = (s: GameState, id: PlayerId) => [player(s, id).glory.score, player(s, id).glory.asHuman];

/** A crew-wide grant: every living human's score, a living Mush's human ledger only, the dead nothing. */
function expectCrewGrant(before: GameState, act: (s: GameState) => void, cause: GloryCause, times = 1): void {
  const s = structuredClone(before);
  player(s, "p3").alive = false;
  act(s);
  const n = pts(cause) * times;
  expect(ledgers(s, "p0")).toEqual([0, n]);
  expect(ledgers(s, "p1")).toEqual([n, n]);
  expect(ledgers(s, "p2")).toEqual([n, n]);
  expect(ledgers(s, "p3")).toEqual([0, 0]);
  expect(player(s, "p1").glory.byCause[cause]).toEqual({ n: times, points: n });
}

describe("glory config (#544)", () => {
  it("pins the original's numbers and teams", () => {
    const causes = ["RESEARCH_SMALL", "RESEARCH_STANDARD", "RESEARCH_BRILLIANT", "SOL_CONTACT", "NEW_PLANET", "EXPEDITION", "DAEDALUS_DEFENDER", "REBEL_WOLF", "NICE_SURGERY"] as const;
    expect(causes.map(pts)).toEqual([3, 6, 16, 8, 5, 3, 1, 8, 5]);
    expect(causes.map((c) => DEFAULT_CONFIG.glory[c].team)).toEqual(["human", "human", "human", "human", "human", "both", "human", "human", "human"]);
    expect(causes.some((c) => DEFAULT_CONFIG.glory[c].sealed)).toBe(false);
  });

  it("research categories are the original's", () => {
    expect(RESEARCH_GLORY.ANTI_MUSH_SERUM).toBe("RESEARCH_BRILLIANT");
    expect(RESEARCH_GLORY.MUSH_PREDATOR).toBe("RESEARCH_STANDARD");
    expect(RESEARCH_GLORY.MYCOSCAN).toBe("RESEARCH_SMALL");
    expect(RESEARCH_GLORY.DRUG_DISPENSER).toBeUndefined();
    expect(Object.keys(RESEARCH_GLORY).every((id) => RESEARCH_IDS.includes(id as ResearchId))).toBe(true);
  });
});

describe("research", () => {
  /** p1, a Genius, completes `research` at once. */
  const complete = (research: ResearchId) => (s: GameState) => {
    player(s, "p1").statuses.push("genius");
    player(s, "p1").cheats.push("freeHacking"); // skips the lab's requirements
    Object.assign(s, mustApply(s, "p1", { type: "research", equipment: "LABORATORY:RESEARCH_LAB", research }));
    expect(s.research[research]).toBe(RESEARCH_COMPLETE);
  };

  it("completing one gives its category's glory to every living human", () => {
    expectCrewGrant(ship(), complete("MYCOSCAN"), "RESEARCH_SMALL");
    expectCrewGrant(ship(), complete("ANTI_MUSH_SERUM"), "RESEARCH_BRILLIANT");
  });

  it("a research without a category gives none", () => {
    const s = ship();
    complete("DRUG_DISPENSER")(s);
    expect(s.players.map((p) => p.glory.asHuman)).toEqual([0, 0, 0, 0]);
  });
});

describe("Sol, orbit and Wolf", () => {
  it("the first link with Sol pays every living human, a later one nothing", () => {
    const contact = (s: GameState) => new ContactSolAction().apply(s, player(s, "p1"), { type: "contact_sol", equipment: "x" });
    expectCrewGrant(ship(), contact, "SOL_CONTACT");
    const again = ship();
    again.comms.everLinked = true;
    contact(again);
    expect(ledgers(again, "p1")).toEqual([0, 0]);
  });

  it("arriving in a planet's orbit pays every living human; a jump to nowhere pays nothing", () => {
    const arrive = (planet: string | null) => (s: GameState) => {
      s.planets.p2 = [{ id: "planet-1", name: "Fugunys", direction: "north", distance: 3, sectors: [] }];
      s.navigation.arriving = { planet };
      arriveShip(s);
    };
    expectCrewGrant(ship(), arrive("planet-1"), "NEW_PLANET");
    const empty = ship();
    arrive(null)(empty);
    expect(ledgers(empty, "p1")).toEqual([0, 0]);
  });

  it("reaching Wolf pays every living human; other bases nothing", () => {
    expectCrewGrant(ship(), (s) => rebelReached(s, "WOLF"), "REBEL_WOLF");
    const sirius = ship();
    rebelReached(sirius, "SIRIUS");
    expect(ledgers(sirius, "p1")).toEqual([0, 0]);
  });
});

describe("surgery", () => {
  const target = { type: "surgery", target: "p2" } as const;
  const injured = () => {
    const s = ship();
    player(s, "p2").modifiers.push(DEFAULT_CONFIG.diseases.allInjuries[0]!);
    return s;
  };

  it("a success pays every living human", () => {
    expectCrewGrant(injured(), (s) => new SurgeryAction().apply(s, player(s, "p1"), target), "NICE_SURGERY");
  });

  it("a failure pays nothing", () => {
    const s = injured();
    new SurgeryAction().fail(s, player(s, "p1"), target);
    expect(s.players.map((p) => p.glory.asHuman)).toEqual([0, 0, 0, 0]);
  });
});

describe("expedition", () => {
  it("pays +3 to each member as they set out, Mush included on both ledgers", () => {
    const s = ship();
    s.config = { ...s.config, instantExpeditions: false };
    s.planets.p3 = [{ id: "planet-1", name: "Fugunys", direction: "north", distance: 3, sectors: [{ tag: "OXYGEN", known: false }] }];
    s.navigation.orbit = "planet-1";
    for (const id of ["p0", "p1"]) player(s, id).room = "ICARUS";
    player(s, "p1").boardedIcarus = true;
    const report = runExpedition(s, player(s, "p0"));
    expect(report.members).toEqual(["p0", "p1"]);
    const n = pts("EXPEDITION");
    for (const id of report.members) expect(ledgers(s, id)).toEqual([n, n]);
    for (const p of s.players.filter((x) => !report.members.includes(x.id))) expect(ledgers(s, p.id)).toEqual([0, 0]);
  });
});

describe("hunters shot down", () => {
  const hunter = (s: GameState, hp: number) => s.hunters.list.push({ id: "h1", hp, hitChance: 0, target: null, type: "hunter", countdown: null });
  const turret = (s: GameState, by: PlayerId) => new TurretAttackAction().apply(s, player(s, by), { type: "turret_attack", equipment: "LASER_TURRET_A_0:TURRET_COMMAND", hunter: "h1" });

  it("a turret kill gives the shooter +1; a hit that doesn't kill gives nothing", () => {
    const s = ship();
    hunter(s, 1);
    turret(s, "p1");
    expect(ledgers(s, "p1")).toEqual([pts("DAEDALUS_DEFENDER"), pts("DAEDALUS_DEFENDER")]);
    expect(ledgers(s, "p2")).toEqual([0, 0]);
    const tough = ship();
    hunter(tough, 1000);
    turret(tough, "p1");
    expect(ledgers(tough, "p1")).toEqual([0, 0]);
  });

  it("a Mush shooter's kill reaches their human ledger only", () => {
    const s = ship();
    hunter(s, 1);
    turret(s, "p0");
    expect(ledgers(s, "p0")).toEqual([0, pts("DAEDALUS_DEFENDER")]);
  });

  it("a patrol ship kill gives the pilot +1", () => {
    const s = ship();
    const craft = PATROL_SHIPS[0]!;
    player(s, "p1").room = craft.id;
    hunter(s, 1);
    new PatrolAttackAction().apply(s, player(s, "p1"), { type: "patrol_attack", equipment: commandId(craft), hunter: "h1" });
    expect(ledgers(s, "p1")).toEqual([pts("DAEDALUS_DEFENDER"), pts("DAEDALUS_DEFENDER")]);
  });
});
