// Glory's upkeep and Mush sabotage (#545; rules-design.md "Glory"): +1 per repair, hull repair, fire put out and heal
// on another (sealed) for humans, a Mush's human ledger only; +1 per Sabotage, green jelly, spore extracted, door and
// expedition sabotage, +8 for Mass Mushification, 6 split per 10 hull lost, and the Pyromaniac's and Bacteriophile's
// cascades down the whole chain (sealed), to the mind that started it while it is alive and Mush.

import { describe, expect, it } from "vitest";
import { ExtinguishAction } from "../src/actions/extinguish.ts";
import { ExtractSporeAction } from "../src/actions/extract_spore.ts";
import { GiveDiseaseAction } from "../src/actions/give_disease.ts";
import { GreenJellyAction } from "../src/actions/green_jelly.ts";
import { HealAction } from "../src/actions/heal.ts";
import { IgniteAction } from "../src/actions/ignite.ts";
import { MassMoulderingAction } from "../src/actions/mass_mouldering.ts";
import { RenovateAction } from "../src/actions/renovate.ts";
import { RepairAction } from "../src/actions/repair.ts";
import { RepairHullAction } from "../src/actions/repair_hull.ts";
import { SabotageAction } from "../src/actions/sabotage.ts";
import { SabotageDoorAction } from "../src/actions/sabotage_door.ts";
import { TapFairyRingAction } from "../src/actions/tap_fairy_ring.ts";
import { UseBandageAction } from "../src/actions/use_bandage.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { addDisease, removeDisease, spreadAtCycle } from "../src/diseases.ts";
import { doorId } from "../src/doors.ts";
import { fireCycle, ignitePending, startFire } from "../src/fire.ts";
import { settleGlory } from "../src/glory.ts";
import { cure } from "../src/infection.ts";
import { interfaceId, PATROL_SHIPS } from "../src/patrol.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { damageShip } from "../src/ship.ts";
import type { GameState, GloryCause, PlayerId } from "../src/types.ts";
import { makeSeats, noCharacterModifiers, player, testConfig } from "./support.ts";

/** p0 Mush, p1–p3 human, everyone in the lab; no character traits, plenty of AP. */
function ship(): GameState {
  const s = createGame(makeSeats(4), noCharacterModifiers(testConfig({ maxAp: 99, startAp: 50, mushCount: 1 })), 5, { p0: "mush" });
  for (const p of s.players) p.room = "LABORATORY";
  return s;
}

const ledgers = (s: GameState, id: PlayerId) => [player(s, id).glory.score, player(s, id).glory.asHuman];
const byCause = (s: GameState, id: PlayerId, cause: GloryCause) => player(s, id).glory.byCause[cause]?.points ?? 0;
/** A sealed cause's points, waiting for the end (the cascades). */
const sealedPts = (s: GameState, id: PlayerId, cause: GloryCause) => player(s, id).glory.sealed[cause]?.points ?? 0;
/** A sealed cause reaches no view while playing, the receiver's own included. */
const inNoView = (s: GameState, cause: GloryCause) => s.players.every((p) => !JSON.stringify(viewFor(s, p.id)).includes(cause));

describe("glory config (#545)", () => {
  it("pins the decided numbers and teams", () => {
    const causes = ["REPAIR", "HULL_REPAIR", "FIRE_PUT_OUT", "HEAL_OTHER", "HULL_LOST", "SABOTAGE", "GREEN_JELLY", "SPORE_EXTRACTED", "DOOR_SABOTAGE", "EXPEDITION_SABOTAGE", "MASS_MUSHIFICATION", "FIRE_CASCADE", "DISEASE_CASCADE"] as const;
    expect(causes.map((c) => DEFAULT_CONFIG.glory[c].points)).toEqual([1, 1, 1, 1, 6, 1, 1, 1, 1, 1, 8, 1, 1]);
    expect(causes.map((c) => DEFAULT_CONFIG.glory[c].team)).toEqual(["human", "human", "human", "human", ...Array(9).fill("mush")]);
    expect(causes.filter((c) => DEFAULT_CONFIG.glory[c].sealed)).toEqual(["HEAL_OTHER", "EXPEDITION_SABOTAGE", "FIRE_CASCADE", "DISEASE_CASCADE"]);
  });
});

describe("upkeep", () => {
  /** Each successful upkeep action, by `id`, once. */
  function upkeep(s: GameState, id: PlayerId): void {
    const p = player(s, id);
    const repair = new RepairAction();
    s.equipment.LABORATORY!.find((e) => e.type === "GRAVITY_SIMULATOR")!.broken = true;
    repair.apply(s, p, { type: "repair", equipment: "LABORATORY:GRAVITY_SIMULATOR" });
    const door = doorId("LABORATORY", "CORRIDOR_A");
    s.doors[door] = { broken: true };
    repair.apply(s, p, { type: "repair", door });
    s.items.push({ id: "scrap1", type: "metal_scraps", at: { kind: "player", id } });
    s.ship.hull = 50;
    new RepairHullAction().apply(s, p, { type: "repair_hull", item: "scrap1" });
    s.fires.push("LABORATORY");
    new ExtinguishAction().apply(s, p, { type: "extinguish" } as never);
  }

  it("gives a human +1 for each repair, hull repair and fire put out", () => {
    const s = ship();
    upkeep(s, "p1");
    expect(ledgers(s, "p1")).toEqual([4, 4]);
    expect([byCause(s, "p1", "REPAIR"), byCause(s, "p1", "HULL_REPAIR"), byCause(s, "p1", "FIRE_PUT_OUT")]).toEqual([2, 1, 1]);
  });

  it("gives a Mush the human ledger only", () => {
    const s = ship();
    upkeep(s, "p0");
    expect(ledgers(s, "p0")).toEqual([0, 4]);
  });

  it("counts Renovate as a repair", () => {
    const s = ship();
    const pship = PATROL_SHIPS[0]!;
    const p1 = player(s, "p1");
    p1.room = pship.bay;
    s.items.push({ id: "scrap1", type: "metal_scraps", at: { kind: "player", id: "p1" } });
    s.patrolShips[pship.id]!.armor = 1;
    new RenovateAction().apply(s, p1, { type: "renovate", equipment: interfaceId(pship) });
    expect(byCause(s, "p1", "REPAIR")).toBe(1);
  });

  it("seals a heal or bandage on another that restores HP, and gives nothing at full HP or on yourself (owner, 2026-12-03)", () => {
    const s = ship();
    const p1 = player(s, "p1");
    s.items.push({ id: "kit", type: "medikit", at: { kind: "player", id: "p1" } });
    const heal = new HealAction();
    heal.apply(s, p1, { type: "heal", target: "p2" }); // p2 at full HP
    player(s, "p2").hp -= 5;
    heal.apply(s, p1, { type: "heal", target: "p2" });
    s.items.push({ id: "b1", type: "bandage", at: { kind: "player", id: "p1" } }, { id: "b2", type: "bandage", at: { kind: "player", id: "p1" } });
    player(s, "p3").hp -= 5;
    new UseBandageAction().apply(s, p1, { type: "use_bandage", target: "p3" });
    p1.hp -= 5;
    new UseBandageAction().apply(s, p1, { type: "use_bandage", target: "p1" });
    // Sealed: in neither ledger while playing.
    expect(ledgers(s, "p1")).toEqual([0, 0]);
    expect(p1.glory.sealed.HEAL_OTHER).toEqual({ n: 2, points: 2 });
    expect(viewFor(s, "p1").you.glory).toEqual({ score: 0, asHuman: 0 });
    expect(inNoView(s, "HEAL_OTHER")).toBe(true);
    settleGlory(s);
    expect(p1.glory.score).toBe(2);
  });
});

describe("Mush sabotage", () => {
  it("gives the Mush +1 per Sabotage, green jelly, spore extracted and door sabotage, +8 for Mass Mushification", () => {
    const s = ship();
    const p0 = player(s, "p0");
    p0.spores = 2;
    new SabotageAction().apply(s, p0, { type: "sabotage", equipment: "LABORATORY:GRAVITY_SIMULATOR" });
    new GreenJellyAction().apply(s, p0, { type: "green_jelly", equipment: "LABORATORY:CRYO_MODULE" });
    new ExtractSporeAction().apply(s, p0, { type: "extract_spore" });
    s.fairyRings.push({ room: p0.room, owner: p0.mind });
    new TapFairyRingAction().apply(s, p0);
    new SabotageDoorAction().apply(s, p0, { type: "sabotage_door", door: doorId("LABORATORY", "CORRIDOR_A") });
    new MassMoulderingAction().apply(s, p0, { type: "mass_mouldering" } as never);
    expect(ledgers(s, "p0")).toEqual([13, 0]);
    for (const c of ["SABOTAGE", "GREEN_JELLY", "DOOR_SABOTAGE"] as const) expect(byCause(s, "p0", c)).toBe(1);
    expect(byCause(s, "p0", "SPORE_EXTRACTED")).toBe(2);
    expect(byCause(s, "p0", "MASS_MUSHIFICATION")).toBe(8);
  });

  it("splits 6 among the living Mush for every 10 hull lost, whatever repairs do", () => {
    const s = ship();
    damageShip(s, 9);
    expect(ledgers(s, "p0")).toEqual([0, 0]);
    s.ship.hull = 100; // a repair doesn't win the lost points back
    damageShip(s, 3);
    expect(byCause(s, "p0", "HULL_LOST")).toBe(6);
    damageShip(s, 30);
    expect(byCause(s, "p0", "HULL_LOST")).toBe(24);
    expect(s.hullLost).toBe(42);
    expect(player(s, "p1").glory.asHuman).toBe(0);
  });
});

describe("cascades", () => {
  it("gives the Pyromaniac +1 when their fire catches and for each fire it spreads to, down the chain", () => {
    const s = ship();
    s.config.fire = { ...s.config.fire, spreadChance: 1, maxSpreads: 1 };
    new IgniteAction().apply(s, player(s, "p0"), { type: "ignite" } as never);
    expect(sealedPts(s, "p0", "FIRE_CASCADE")).toBe(0);
    ignitePending(s);
    expect(sealedPts(s, "p0", "FIRE_CASCADE")).toBe(1);
    fireCycle(s); // the lab spreads to a neighbour
    expect(s.fires).toHaveLength(2);
    fireCycle(s); // and one of those to the next room: the whole chain counts
    expect(sealedPts(s, "p0", "FIRE_CASCADE")).toBe(3);
    expect(viewFor(s, "p0").you.glory?.score).toBe(0);
    expect(inNoView(s, "FIRE_CASCADE")).toBe(true);
    // A fire nobody set earns nothing, and clears what the room held before.
    s.fires = [];
    startFire(s, "LABORATORY");
    expect(s.fireBy.LABORATORY).toBeUndefined();
  });

  it("gives a human igniter (Pyromania) nothing", () => {
    const s = ship();
    new IgniteAction().apply(s, player(s, "p1"), { type: "ignite" } as never);
    ignitePending(s);
    expect(ledgers(s, "p1")).toEqual([0, 0]);
  });

  it("gives the Bacteriophile +1 per disease caught and each catch down the chain, while they are alive and Mush", () => {
    const s = ship();
    s.config.diseases = {
      ...s.config.diseases,
      mushSkillDiseases: ["cold_disease"],
      allDiseaseStats: s.config.diseases.allDiseaseStats.map((d) => (d.label === "cold_disease" ? { ...d, cycleSpread: 1 } : d)),
    };
    player(s, "p2").room = "BRIDGE";
    player(s, "p3").room = "SICK_BAY";
    new GiveDiseaseAction().apply(s, player(s, "p0"), { type: "give_disease", target: "p1" });
    expect(sealedPts(s, "p0", "DISEASE_CASCADE")).toBe(1);
    // p1 carries it to p2 on the bridge, and p2 passes it on to p3: the whole chain counts.
    player(s, "p1").room = "BRIDGE";
    spreadAtCycle(s, player(s, "p1"));
    player(s, "p2").room = "SICK_BAY";
    spreadAtCycle(s, player(s, "p2"));
    expect(sealedPts(s, "p0", "DISEASE_CASCADE")).toBe(3);
    expect(viewFor(s, "p0").you.glory?.score).toBe(0);
    expect(inNoView(s, "DISEASE_CASCADE")).toBe(true);
    expect(s.diseaseBy.p3?.cold_disease).toBe(player(s, "p0").mind);
    // A cure clears the chain; caught again from nobody, it pays nothing.
    removeDisease(s, player(s, "p3"), "cold_disease");
    expect(s.diseaseBy.p3?.cold_disease).toBeUndefined();
    addDisease(s, player(s, "p3"), "cold_disease");
    expect(s.diseaseBy.p3?.cold_disease).toBeUndefined();
    // Once the Bacteriophile is cured, the chain pays nothing more.
    const before = sealedPts(s, "p0", "DISEASE_CASCADE");
    cure(s, player(s, "p0"));
    removeDisease(s, player(s, "p2"), "cold_disease");
    addDisease(s, player(s, "p2"), "cold_disease", player(s, "p0").mind);
    expect(sealedPts(s, "p0", "DISEASE_CASCADE")).toBe(before);
    expect(ledgers(s, "p0")).toEqual([0, 0]);
  });

  it("gives no DISEASE_CASCADE when a Mush catches a disease (self or teammate), but keeps the chain for human spreads", () => {
    const s = ship();
    s.config.diseases = {
      ...s.config.diseases,
      mushSkillDiseases: ["cold_disease"],
      allDiseaseStats: s.config.diseases.allDiseaseStats.map((d) => (d.label === "cold_disease" ? { ...d, cycleSpread: 1 } : d)),
    };
    player(s, "p2").role = "mush";
    player(s, "p1").room = "BRIDGE";
    player(s, "p2").room = "SICK_BAY";
    // Self-infecting pays nothing, but starts the chain.
    new GiveDiseaseAction().apply(s, player(s, "p0"), { type: "give_disease", target: "p0" });
    expect(sealedPts(s, "p0", "DISEASE_CASCADE")).toBe(0);
    expect(s.diseaseBy.p0?.cold_disease).toBe(player(s, "p0").mind);
    // Spreading from the Mush to a human pays +1.
    player(s, "p0").room = "BRIDGE";
    spreadAtCycle(s, player(s, "p0"));
    expect(sealedPts(s, "p0", "DISEASE_CASCADE")).toBe(1);
    // Infecting another Mush also pays nothing.
    player(s, "p0").room = "SICK_BAY";
    new GiveDiseaseAction().apply(s, player(s, "p0"), { type: "give_disease", target: "p2" });
    expect(sealedPts(s, "p0", "DISEASE_CASCADE")).toBe(1);
    expect(s.diseaseBy.p2?.cold_disease).toBe(player(s, "p0").mind);
  });
});
