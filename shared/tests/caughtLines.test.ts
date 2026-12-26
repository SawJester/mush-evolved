import { describe, expect, it } from "vitest";
import { ANTI_MUSH_SERUM_ITEM } from "../src/itemIds.ts";
import { addCurse, addDisease, catchIncidentDisease, removeDisease, spreadAtCycle, spreadByTouch, statusCycleChange } from "../src/diseases.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameState, PlayerId } from "../src/types.ts";
import { makeSeats, mustApply, nextCycle, noCharacterModifiers, player, testConfig } from "./support.ts";

// #863: the private lines that tell a player they got sick, hurt or knocked out.

const LINES = ["diseaseCaught", "diseaseFromPartner", "diseaseFromExpedition", "diseaseFromFight", "incidentDisease", "incidentDiseaseCaught", "wounded", "comaBegan"];
const config = noCharacterModifiers(testConfig({ strongSkin: { resistOdds: 1 } }));

/** p0 Mush, the rest human, all together on the bridge and healthy. */
function ship(): GameState {
  const s = createGame(makeSeats(4), config, 1, { p0: "mush" });
  for (const p of s.players) Object.assign(p, { room: "BRIDGE", modifiers: [], skills: [] });
  return s;
}

/** The lines above in `id`'s own view, as [key, status]. */
const told = (s: GameState, id: PlayerId) => viewFor(s, id).log.filter((e) => LINES.includes(e.key)).map((e) => [e.key, e.params?.status]);

/** Only `id` is told, and exactly `lines`. */
function onlyTold(s: GameState, id: PlayerId, lines: unknown[][]): void {
  for (const p of s.players) expect(told(s, p.id), p.id).toEqual(p.id === id ? lines : []);
}

describe("lines for getting sick or hurt", () => {
  it("names a disease to whoever caught it, human or Mush, and to nobody else in the room", () => {
    for (const id of ["p0", "p1"]) {
      const s = ship();
      addDisease(s, player(s, id), "flu_disease");
      onlyTold(s, id, [["diseaseCaught", "flu_disease"]]);
      addDisease(s, player(s, id), "flu_disease"); // already has it: no second line
      onlyTold(s, id, [["diseaseCaught", "flu_disease"]]);
    }
  });

  it("names an injury, then the worse one it turns into, and says nothing when a worse one is already there", () => {
    const s = ship();
    for (let i = 0; i < 3; i++) addDisease(s, player(s, "p1"), "damaged_ears_injury");
    onlyTold(s, "p1", [["wounded", "damaged_ears_injury"], ["wounded", "destroyed_ears_injury"]]);
  });

  it("tells an injury before the one it causes", () => {
    const s = ship();
    addDisease(s, player(s, "p1"), "unusable_legs_injury");
    onlyTold(s, "p1", [["wounded", "unusable_legs_injury"], ["wounded", "critical_haemorrhage_injury"]]);
  });

  it("says nothing when a Hygienist resists or the player is immune, from an incident or not", () => {
    const resists = ship();
    player(resists, "p1").skills.push("strong_skin");
    addDisease(resists, player(resists, "p1"), "flu_disease");
    catchIncidentDisease(resists, player(resists, "p1"));
    expect(player(resists, "p1").modifiers).toEqual([]);
    onlyTold(resists, "p1", []);

    const immune = ship();
    player(immune, "p1").diseaseImmunity = Object.fromEntries(config.diseases.allDiseases.map((d) => [d, immune.cycle + 5]));
    addDisease(immune, player(immune, "p1"), "flu_disease");
    catchIncidentDisease(immune, player(immune, "p1"));
    onlyTold(immune, "p1", []);
  });

  it("tells nobody of a curse, its holder included", () => {
    const s = ship();
    const before = s.log.length;
    addCurse(s, player(s, "p1"), "bad_luck_curse");
    expect(player(s, "p1").modifiers).toContain("bad_luck_curse");
    expect(s.log).toHaveLength(before);
  });

  it("leaves a disorder to its own line", () => {
    const s = ship();
    addDisease(s, player(s, "p1"), config.diseases.allDisorders[0]!);
    onlyTold(s, "p1", []);
  });

  it("an incident's disease is named in the incident's one line", () => {
    const s = ship();
    catchIncidentDisease(s, player(s, "p1"));
    onlyTold(s, "p1", [["incidentDiseaseCaught", player(s, "p1").modifiers[0]]]);
  });

  it("STT and DTT tell the partner who caught it, not the carrier; spread in the room is the plain line", () => {
    const s = ship();
    player(s, "p0").modifiers.push("syphilis_disease");
    spreadByTouch(s, player(s, "p0"), player(s, "p1"));
    onlyTold(s, "p1", [["diseaseFromPartner", "syphilis_disease"]]);

    const spread = createGame(makeSeats(2), { ...config, diseases: { ...config.diseases, allDiseaseStats: config.diseases.allDiseaseStats.map((d) => ({ ...d, cycleSpread: 1 })) } }, 1);
    for (const p of spread.players) Object.assign(p, { room: "BRIDGE", modifiers: [], skills: [] });
    player(spread, "p0").modifiers.push("flu_disease");
    spreadAtCycle(spread, player(spread, "p0"));
    onlyTold(spread, "p1", [["diseaseCaught", "flu_disease"]]);
  });

  it("a delayed fruit disease is told when it strikes", () => {
    const s = ship();
    player(s, "p1").pendingDiseases = [{ id: "migraine_disease", atCycle: s.cycle + 1 }];
    onlyTold(s, "p1", []);
    s.cycle += 1;
    statusCycleChange(s);
    onlyTold(s, "p1", [["diseaseCaught", "migraine_disease"]]);
  });

  it("the line stays after the cure", () => {
    const s = ship();
    addDisease(s, player(s, "p1"), "flu_disease");
    removeDisease(s, player(s, "p1"), "flu_disease");
    onlyTold(s, "p1", [["diseaseCaught", "flu_disease"]]);
  });

  it("the serum's coma is told to the patient once awake, at the cycle it began, and never to anyone else", () => {
    const s = ship();
    s.items.push({ id: `item-${s.nextItemId++}`, type: ANTI_MUSH_SERUM_ITEM, at: { kind: "player", id: "p1" } });
    let after = mustApply(s, "p1", { type: "vaccinate", target: "p2" });
    onlyTold(after, "p2", []);
    for (let i = 0; i < config.vaccine.comaCycles; i++) after = nextCycle(after);
    onlyTold(after, "p2", [["comaBegan", undefined]]);
    expect(viewFor(after, "p2").log.find((e) => e.key === "comaBegan")).toMatchObject({ cycle: s.cycle, params: { count: config.vaccine.comaCycles } });
  });
});
