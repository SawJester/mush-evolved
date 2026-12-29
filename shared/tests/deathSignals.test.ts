// Ship-wide signals while a death is unknown (#466; owner, 2026-12-06, 2026-12-27 and 2026-12-28; rules-design.md
// "Unknown deaths"): titles and their launch keys, the lost, a patrol ship lost with its pilot, the famine alert, the
// jukebox and THE List.

import { describe, expect, it } from "vitest";
import { coupCycle } from "../src/coup.ts";
import { deathBecameKnown, killPlayer } from "../src/death.ts";
import { publicEquipmentView, equipmentSightFor, projectEquipment } from "../src/equipmentView.ts";
import { strandExpedition } from "../src/expeditions.ts";
import { fullViewFor } from "../src/fullView.ts";
import { songAt } from "../src/jukebox.ts";
import { interfaceId, lostPlace, PATROL_INTERFACE, PATROL_SHIPS } from "../src/patrol.ts";
import { revealFor, roomViewFor } from "../src/replayView.ts";
import { alertsFor, shipAlertTotal } from "../src/reports.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { signingOfficer } from "../src/signals.ts";
import { rollList, shownListSize } from "../src/theList.ts";
import { refreshTitles, setTitleHolder } from "../src/titles.ts";
import type { CharacterId } from "../src/characters.ts";
import type { GameState, PlayerId } from "../src/types.ts";
import { clone, giveITrackies, makeSeats, player, testConfig } from "./support.ts";

const HERE = "REFECTORY";
const AWAY = "LABORATORY";
/** In the Commander's line: Jin Su (p0), Chao (p1), Gioele (p2), Stephen (p3); Ian and Terrence are the Mush. */
const CAST: CharacterId[] = ["jinsu", "chao", "gioele", "stephen", "ian", "terrence"];

/** p0 holds Commander and Comms Officer, p3 NERON Admin. BIOS announcements off. p3 in the refectory, the rest in the laboratory. */
function ship(): GameState {
  const s = createGame(makeSeats(6), testConfig({ mushCount: 2, characterModifiers: {} }), 5, { p4: "mush", p5: "mush" });
  s.players.forEach((p, i) => {
    p.character = CAST[i]!;
    p.room = i === 3 ? HERE : AWAY;
  });
  setTitleHolder(s, "commander", "p0");
  setTitleHolder(s, "comms_officer", "p0");
  setTitleHolder(s, "neron_admin", "p3");
  s.chat = [];
  s.bios.death_announcements = false;
  return giveITrackies(s);
}
const kill = (s: GameState, id: PlayerId): GameState => {
  const next = clone(s);
  killPlayer(next, player(next, id), "assassinated");
  return next;
};
const reveal = (s: GameState, id: PlayerId): GameState => {
  const next = clone(s);
  deathBecameKnown(next, player(next, id));
  return next;
};
const announced = (s: GameState) => s.chat.filter((m) => m.channel === "announcements" && m.system).map((m) => [m.system!.key, m.system!.params?.name ?? m.system!.params?.room]);
const commanderFor = (s: GameState, id: PlayerId) => viewFor(s, id).titles.find((t) => t.id === "commander")!.holder;
const cameraCommander = (s: GameState, allSeeing: boolean) => roomViewFor(fullViewFor(s), HERE, allSeeing).view.titles.find((t) => t.id === "commander")!.holder;

describe("titles", () => {
  it("nobody holds a dead holder's title until the death is known; living humans still see them hold it", () => {
    const s = ship();
    const dead = kill(s, "p0");
    expect(dead.titles).toEqual({ commander: null, comms_officer: null, neron_admin: "p3" });
    expect(announced(dead)).toEqual([]);
    expect(viewFor(dead, "p3").titles).toEqual(viewFor(s, "p3").titles);
    expect(commanderFor(dead, "p4")).toBeNull();
    expect(commanderFor(dead, "p0")).toBeNull();
    refreshTitles(dead);
    expect(dead.titles.commander).toBeNull();

    const known = reveal(dead, "p0");
    expect(known.titles.commander).toBe("p1");
    expect(announced(known).slice(0, 2)).toEqual([["diedHuman", "jinsu"], ["titlePassed", "chao"]]);
    expect(commanderFor(known, "p3")).toBe("chao");
    expect(player(known, "p0").deathHolds).toBeUndefined();
  });

  it("a room camera sees what the crew does; the all-seeing modes see the truth", () => {
    const dead = kill(ship(), "p0");
    expect(cameraCommander(dead, false)).toBe("jinsu");
    expect(cameraCommander(dead, true)).toBeNull();
    const all = revealFor(fullViewFor(dead), player(dead, "p3").mind).view;
    expect(all.titles.map((t) => t.holder)).toEqual([null, "stephen", null]);
  });

  it("the launch key stays in until the title passes", () => {
    const s = ship();
    s.launchKeys.commander = true;
    const dead = kill(s, "p0");
    expect(dead.launchKeys.commander).toBe(true);
    expect(reveal(dead, "p0").launchKeys.commander).toBe(false);
  });

  it("passes to the next in line even if they died unknown, and on once that is known", () => {
    const both = kill(kill(ship(), "p1"), "p0");
    const first = reveal(both, "p0");
    expect(first.titles.commander).toBeNull();
    expect(announced(first)).toContainEqual(["titlePassed", "chao"]);
    expect(commanderFor(first, "p3")).toBe("chao");
    expect(commanderFor(first, "p4")).toBeNull();
    expect(first.titleHistory.some((e) => e.holder === "p1")).toBe(false);
    const second = reveal(first, "p1");
    expect(second.titles.commander).toBe("p2");
    expect(announced(second).slice(-2)).toContainEqual(["titlePassed", "gioele"]);
  });

  it("announces a vacancy, with its key out, once the last eligible holder's death is known", () => {
    const s = ship();
    s.launchKeys.commander = true;
    for (const p of s.players) if (p.id !== "p0") p.inactivity = "inactive";
    refreshTitles(s); // p0 takes the NERON Admin's too
    s.chat = [];
    player(s, "p0").alive = false;
    player(s, "p0").deathUnknown = true;
    refreshTitles(s);
    expect(announced(s)).toEqual([]);
    const known = reveal(s, "p0");
    expect(announced(known).map(([key]) => key)).toContain("titleVacant");
    expect([known.titles.commander, known.launchKeys.commander]).toEqual([null, false]);
  });

  it("a coup takes it from an unknown death as from the living", () => {
    const dead = kill(ship(), "p0");
    player(dead, "p2").coupPending = "commander";
    coupCycle(dead);
    expect(dead.titles.commander).toBe("p2");
    expect(commanderFor(dead, "p3")).toBe("gioele");
    const known = reveal(dead, "p0");
    expect(known.titles.commander).toBe("p2");
    expect(announced(known).filter(([key, name]) => key === "titlePassed" && name === "gioele")).toHaveLength(1);
  });

  it("an officer's line is still signed by the Comms Officer the crew sees", () => {
    const dead = kill(ship(), "p0");
    expect(signingOfficer(dead, player(dead, "p3")).id).toBe("p0");
  });
});

describe("the lost", () => {
  const lostShip = (): GameState => {
    const s = ship();
    player(s, "p1").room = lostPlace("p1");
    return s;
  };
  const lostFor = (s: GameState, id: PlayerId) => viewFor(s, id).lost.map((l) => l.name);

  it("an unknown death stays listed to living humans, and in the crew's alert count", () => {
    const s = lostShip();
    const dead = kill(s, "p1");
    expect(viewFor(dead, "p3").lost).toEqual(viewFor(s, "p3").lost);
    expect([lostFor(dead, "p3"), lostFor(dead, "p4"), lostFor(dead, "p1")]).toEqual([["chao"], [], []]);
    expect(shipAlertTotal(dead)).toBe(shipAlertTotal(s));
    expect(revealFor(fullViewFor(dead), player(dead, "p3").mind).view.lost).toEqual([]);
    expect(lostFor(reveal(dead, "p1"), "p3")).toEqual([]);
  });

  it("nobody stays listed once the ship leaves", () => {
    const s = lostShip();
    player(s, "p2").room = lostPlace("p2");
    const dead = kill(s, "p1");
    strandExpedition(dead);
    expect([player(dead, "p1"), player(dead, "p2")].map((p) => p.deathUnknown)).toEqual([true, true]);
    expect(lostFor(dead, "p3")).toEqual([]);
  });
});

describe("a patrol ship lost on a planet with its pilot", () => {
  const craft = PATROL_SHIPS[0]!;
  const landed = (): GameState => {
    const s = ship();
    Object.assign(s.patrolShips[craft.id]!, { out: true, onPlanet: "p1" });
    player(s, "p1").room = lostPlace("p1");
    return s;
  };

  it("is announced with the death, live or later, and the bay shows it as out until then", () => {
    const live = landed();
    live.bios.death_announcements = true;
    expect(announced(kill(live, "p1")).slice(0, 2)).toEqual([["patrolLeftOnPlanet", craft.id], ["diedHuman", "chao"]]);

    const s = landed();
    const dead = kill(s, "p1");
    const panel = { id: interfaceId(craft), type: PATROL_INTERFACE, broken: false };
    expect(dead.patrolShips[craft.id]!.destroyed).toBe(true);
    expect(announced(dead)).toEqual([]);
    expect(publicEquipmentView(dead, panel)).toEqual(publicEquipmentView(s, panel));
    expect(projectEquipment(dead, panel, equipmentSightFor(player(dead, "p3"))).destroyed).toBeUndefined();
    expect(projectEquipment(dead, panel, equipmentSightFor(player(dead, "p4"))).destroyed).toBe(true);

    // An all-seeing replay following a human in the bay shows the truth.
    const inBay = clone(dead);
    player(inBay, "p3").room = craft.bay;
    const destroyedIn = (v: { roomEquipment: { id: string; destroyed?: true }[] }) => v.roomEquipment.find((e) => e.id === panel.id)!.destroyed;
    expect(destroyedIn(viewFor(inBay, "p3"))).toBeUndefined();
    expect(destroyedIn(revealFor(fullViewFor(inBay), player(inBay, "p3").mind).view)).toBe(true);

    const known = reveal(dead, "p1");
    expect(announced(known).slice(0, 2)).toEqual([["patrolLeftOnPlanet", craft.id], ["diedHuman", "chao"]]);
    expect(publicEquipmentView(known, panel).destroyed).toBe(true);
  });
});

describe("what counts the living", () => {
  it("the famine alert counts an unknown death as it was", () => {
    const s = ship();
    s.cycle = 100;
    s.players.forEach((p, i) => Object.assign(p, i < s.config.alerts.famineHungry ? { satiety: 0, satietyZeroSince: 0 } : { satiety: 5, satietyZeroSince: null }));
    const dead = kill(s, "p1");
    expect([alertsFor(s).famine, alertsFor(dead).famine, alertsFor(reveal(dead, "p1")).famine]).toEqual([true, true, false]);
  });

  it("nobody gets hungry after they die", () => {
    const s = ship();
    s.cycle = 100;
    // One short of a famine, and p1 with an empty stomach but not hungry yet.
    s.players.forEach((p, i) => Object.assign(p, i !== 1 && i <= s.config.alerts.famineHungry - 1 ? { satiety: 0, satietyZeroSince: 0 } : { satiety: 5, satietyZeroSince: null }));
    Object.assign(player(s, "p1"), { satiety: 0, satietyZeroSince: 100 });
    const dead = kill(s, "p1");
    s.cycle = dead.cycle = 200;
    expect([alertsFor(s).famine, alertsFor(dead).famine]).toEqual([true, false]);
  });

  it("the jukebox plays the same songs until the death is known", () => {
    const s = ship();
    const songs = (g: GameState) => Array.from({ length: 30 }, (_, i) => songAt(g, i)!.id);
    const dead = kill(s, "p1");
    expect(songs(dead)).toEqual(songs(s));
    expect(songs(reveal(dead, "p1"))).not.toContain("p1");
  });

  it("THE List has the same size and the same names", () => {
    const s = ship();
    const dead = kill(kill(s, "p1"), "p4");
    expect(shownListSize(dead)).toBe(shownListSize(s));
    expect(rollList(clone(dead))).toEqual(rollList(clone(s)));
    // With every Mush dead but unknown, it still names one rather than nobody.
    expect(rollList(kill(dead, "p5")).some((c) => c === "ian" || c === "terrence")).toBe(true);
  });
});
