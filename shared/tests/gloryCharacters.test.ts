// Character glory, science and ship (#547; rules-design.md "Glory"): Chun, Finola, Raluca, Kuan Ti, Ian and Terrence
// earn their own causes, paid to whoever plays the character (a Mush on the human ledger only), whoever caused it.

import { describe, expect, it } from "vitest";
import { SowAction } from "../src/actions/sow.ts";
import { UpgradeDroneAction } from "../src/actions/upgrade_drone.ts";
import type { CharacterId } from "../src/characters.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { HULL_REPAIR_ITEM, hybridOf, SUPPORT_DRONE_ITEM, TREE_POT_ITEM } from "../src/itemIds.ts";
import { pilgredGlory } from "../src/pilgred.ts";
import { completeProject } from "../src/projectEffects.ts";
import { ANTI_MUSH_RESEARCH, RESEARCH_COMPLETE, type ResearchId } from "../src/research.ts";
import { createGame } from "../src/rules.ts";
import type { GameState, GloryCause, PlayerId } from "../src/types.ts";
import { makeSeats, mustApply, nextCycle, nextDay, noCharacterModifiers, player, testConfig } from "./support.ts";

/** p0 Mush, p1–p3 human, everyone in the lab; p1 plays `who`, the others characters with no glory of their own here. */
function ship(who: CharacterId): GameState {
  const s = createGame(makeSeats(4), noCharacterModifiers(testConfig({ maxAp: 99, startAp: 50, mushCount: 1 })), 5, { p0: "mush" });
  const others: CharacterId[] = ["hua", "janice", "paola"];
  for (const p of s.players) {
    p.room = "LABORATORY";
    p.character = p.id === "p1" ? who : others.pop()!;
  }
  return s;
}

const pts = (cause: GloryCause) => DEFAULT_CONFIG.glory[cause].points;
const ledgers = (s: GameState, id: PlayerId) => [player(s, id).glory.score, player(s, id).glory.asHuman];
const nobodyElse = (s: GameState) => expect(["p0", "p2", "p3"].map((id) => player(s, id).glory.asHuman)).toEqual([0, 0, 0]);

describe("character glory config (#547)", () => {
  it("pins the numbers, the characters and Raluca's sealed marks", () => {
    const causes = ["CHUN_LIVES", "PRECIOUS_BODY", "MUSH_SPECIALIST", "PILGRED_MOTHER", "PILGRED_MOTHER_DONE", "MAGELLAN_ARK", "NATURALIST", "ROBOTIC_GRAAL"] as const;
    expect(causes.map(pts)).toEqual([1, 4, 3, 4, 16, 2, 3, 4]);
    expect(causes.map((c) => DEFAULT_CONFIG.glory[c].character)).toEqual(["chun", "chun", "finola", "raluca", "raluca", "kuanti", "ian", "terrence"]);
    expect(causes.every((c) => DEFAULT_CONFIG.glory[c].team === "human")).toBe(true);
    expect(causes.filter((c) => DEFAULT_CONFIG.glory[c].sealed)).toEqual(["PILGRED_MOTHER"]);
  });

  it("anti-Mush research is eMush's 16: a Mush sample, the genome disk, a dead Mush or Chun", () => {
    expect([...ANTI_MUSH_RESEARCH].sort()).toEqual(["ANTISPORE_GAZ", "ANTI_MUSH_SERUM", "CONSTIPASPORE_SERUM", "FUNGUS_SCRAMBLER", "MUSHICIDE_SOAP", "MUSHOPHAGE_BACTERIA", "MUSH_BREEDING_SYSTEM", "MUSH_BREEDS", "MUSH_PREDATOR", "MYCOSCAN", "MYCO_ALARM", "MYCO_DIALECT", "NATAMY_GUN", "PATULINE_SCRAMBLER", "PHEROMODEM", "SPORE_EXTRACTOR"].sort());
  });
});

describe("Chun", () => {
  it("earns +1 at each new day she is alive, inactive or not, and nothing within a day", () => {
    let s = ship("chun");
    player(s, "p1").inactivity = "inactive";
    s = nextCycle(s);
    const cycleGlory = player(s, "p1").glory.byCause.CHUN_LIVES;
    s = nextDay(s);
    expect(cycleGlory).toBeUndefined();
    expect(player(s, "p1").glory.byCause.CHUN_LIVES).toEqual({ n: 1, points: pts("CHUN_LIVES") });
    s = nextDay(s);
    expect(player(s, "p1").glory.byCause.CHUN_LIVES).toEqual({ n: 2, points: 2 * pts("CHUN_LIVES") });
  });

  it("a dead Chun earns nothing more", () => {
    let s = ship("chun");
    player(s, "p1").alive = false;
    s = nextDay(s);
    expect(player(s, "p1").glory.byCause.CHUN_LIVES).toBeUndefined();
  });
});

/** `by` (p2 by default), a Genius, completes `research` at once, wherever Chun is. */
function complete(s: GameState, research: ResearchId, by: PlayerId = "p2"): GameState {
  player(s, by).statuses.push("genius");
  player(s, by).cheats.push("freeHacking"); // skips the lab's requirements
  const next = mustApply(s, by, { type: "research", equipment: "LABORATORY:RESEARCH_LAB", research });
  expect(next.research[research]).toBe(RESEARCH_COMPLETE);
  return next;
}

describe("research: Chun and Finola", () => {
  it("Chun earns +4 for a research that needs her, done by someone else", () => {
    const s = complete(ship("chun"), "MUSH_PREDATOR");
    expect(player(s, "p1").glory.byCause.PRECIOUS_BODY).toEqual({ n: 1, points: pts("PRECIOUS_BODY") });
    expect(player(s, "p2").glory.byCause.PRECIOUS_BODY).toBeUndefined();
  });

  it("Chun earns nothing for a research that doesn't need her", () => {
    const s = complete(ship("chun"), "SPORE_EXTRACTOR");
    expect(player(s, "p1").glory.byCause.PRECIOUS_BODY).toBeUndefined();
  });

  it("Finola earns +3 for an anti-Mush research, nothing for another", () => {
    let s = complete(ship("finola"), "NATAMY_GUN");
    expect(player(s, "p1").glory.byCause.MUSH_SPECIALIST).toEqual({ n: 1, points: pts("MUSH_SPECIALIST") });
    s = complete(s, "DRUG_DISPENSER", "p3");
    expect(player(s, "p1").glory.byCause.MUSH_SPECIALIST?.n).toBe(1);
  });

  it("a Mush Finola earns it on her human ledger only", () => {
    const s = ship("finola");
    player(s, "p0").character = "finola";
    player(s, "p1").character = "chao";
    const done = complete(s, "NATAMY_GUN");
    expect(ledgers(done, "p0")).toEqual([0, pts("MUSH_SPECIALIST")]);
  });
});

describe("Raluca", () => {
  const raise = (s: GameState, from: number, to: number) => {
    s.pilgred.progress = to;
    pilgredGlory(s, from);
  };

  it("earns +4 sealed per 20% mark below 100, each mark crossed at once, and +16 at 100", () => {
    const s = ship("raluca");
    raise(s, 0, 10);
    expect(player(s, "p1").glory.sealed).toEqual({});
    raise(s, 10, 41);
    expect(player(s, "p1").glory.sealed.PILGRED_MOTHER).toEqual({ n: 2, points: 2 * pts("PILGRED_MOTHER") });
    expect(ledgers(s, "p1")).toEqual([0, 0]);
    raise(s, 41, 100);
    expect(player(s, "p1").glory.sealed.PILGRED_MOTHER).toEqual({ n: 4, points: 4 * pts("PILGRED_MOTHER") });
    expect(player(s, "p1").glory.byCause.PILGRED_MOTHER_DONE).toEqual({ n: 1, points: pts("PILGRED_MOTHER_DONE") });
    raise(s, 100, 100);
    expect(player(s, "p1").glory.byCause.PILGRED_MOTHER_DONE?.n).toBe(1);
    nobodyElse(s);
  });

  it("the merchant's PILGREDISSIM jump pays every mark it skips", () => {
    const s = ship("raluca");
    raise(s, 35, 100);
    expect(player(s, "p1").glory.sealed.PILGRED_MOTHER?.n).toBe(3);
    expect(player(s, "p1").glory.byCause.PILGRED_MOTHER_DONE?.n).toBe(1);
  });
});

describe("Kuan Ti", () => {
  it("earns +2 per NERON project completed, however", () => {
    const s = ship("kuanti");
    completeProject(s, "AUTO_WATERING");
    completeProject(s, "TRAIL_REDUCER");
    expect(player(s, "p1").glory.byCause.MAGELLAN_ARK).toEqual({ n: 2, points: 2 * pts("MAGELLAN_ARK") });
    nobodyElse(s);
  });
});

describe("Ian", () => {
  /** p1 sows a `species` fruit into a pot he carries. */
  const sow = (s: GameState, species: string) => {
    const n = s.items.length;
    s.items.push({ id: `pot-${n}`, type: TREE_POT_ITEM, at: { kind: "player", id: "p1" } }, { id: `fruit-${n}`, type: species, at: { kind: "player", id: "p1" } });
    new SowAction().apply(s, player(s, "p1"), { type: "sow", item: `fruit-${n}` });
  };

  it("earns +3 the first time he sows each alien species, hybrids included; nothing for a banana or a repeat", () => {
    const s = ship("ian");
    sow(s, "fruit01");
    sow(s, "fruit01");
    sow(s, "fruit_banana");
    sow(s, hybridOf("fruit01", "fruit02"));
    expect(player(s, "p1").glory.byCause.NATURALIST).toEqual({ n: 2, points: 2 * pts("NATURALIST") });
    expect(s.naturalistSown).toEqual(["fruit01", hybridOf("fruit01", "fruit02")]);
  });

  it("someone else sowing pays nobody and uses up nothing", () => {
    const s = ship("hua");
    player(s, "p1").character = "hua";
    s.items.push({ id: "pot", type: TREE_POT_ITEM, at: { kind: "player", id: "p1" } }, { id: "fruit", type: "fruit02", at: { kind: "player", id: "p1" } });
    new SowAction().apply(s, player(s, "p1"), { type: "sow", item: "fruit" });
    expect(s.naturalistSown).toEqual([]);
    expect(s.players.map((p) => p.glory.asHuman)).toEqual([0, 0, 0, 0]);
  });
});

describe("Terrence", () => {
  const upgrade = (s: GameState, id: PlayerId, upgrade: "turbo" | "sensor") => {
    s.items.push({ id: `drone-${upgrade}`, type: SUPPORT_DRONE_ITEM, at: { kind: "player", id } });
    for (let i = 0; i < s.config.drones.upgrade.scraps; i++) s.items.push({ id: `scrap-${upgrade}-${i}`, type: HULL_REPAIR_ITEM, at: { kind: "player", id } });
    new UpgradeDroneAction().apply(s, player(s, id), { type: "upgrade_drone", item: `drone-${upgrade}`, upgrade });
  };

  it("earns +4 per drone upgrade he makes; someone else's pays nobody", () => {
    const s = ship("terrence");
    upgrade(s, "p1", "turbo");
    upgrade(s, "p2", "sensor");
    expect(player(s, "p1").glory.byCause.ROBOTIC_GRAAL).toEqual({ n: 1, points: pts("ROBOTIC_GRAAL") });
    nobodyElse(s);
  });
});
