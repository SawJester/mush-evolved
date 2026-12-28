// The game's key moments (#913), for the replay's timeline.
import { describe, expect, it } from "vitest";
import { killPlayer } from "../src/death.ts";
import { fullViewFor, seatStarts } from "../src/fullView.ts";
import { cloneState } from "../src/helpers.ts";
import { convert, cure } from "../src/infection.ts";
import { swapMinds } from "../src/mind.ts";
import { normalizeKeyMoment } from "../src/normalizeState.ts";
import { completeProject } from "../src/projectEffects.ts";
import { stampEntries } from "../src/replay.ts";
import { replayIndex } from "../src/replayChunks.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { damageShip, loseOxygen } from "../src/ship.ts";
import { setStatusCycles } from "../src/statuses.ts";
import { refreshTitles } from "../src/titles.ts";
import type { GameState } from "../src/types.ts";
import { endGame } from "../src/victory.ts";
import { makeSeats, player, testConfig } from "./support.ts";

const ship = (n = 5) => createGame(makeSeats(n), testConfig({}), 1, { p0: "mush" });
const mush = (s: GameState) => s.players.filter((p) => p.role === "mush").map((p) => p.mind);
const everyone = ["p0", "p1", "p2", "p3", "p4"];
/** The moments `act` adds. */
function added(s: GameState, act: () => void) {
  const from = s.keyMoments!.length;
  act();
  return s.keyMoments!.slice(from);
}

describe("key moments", () => {
  it("starts with the choice of the Mush, which everyone knows of and which names nobody", () => {
    expect(ship().keyMoments![0]).toEqual({ kind: "mushChosen", cycle: ship().cycle, public: true, knownBy: everyone });
  });

  it("keeps a conversion to the convert and the Mush, and a cure to them and whoever gave it", () => {
    const s = ship();
    const before = mush(s);
    const human = s.players.find((p) => p.role === "human" && p.id !== "p4")!;
    const [converted] = added(s, () => convert(s, human));
    expect(converted).toMatchObject({ kind: "converted", character: human.character });
    expect(converted).not.toHaveProperty("public");
    expect([...converted!.knownBy].sort()).toEqual([...before, human.mind].sort());
    const [cured] = added(s, () => cure(s, human, player(s, "p4")));
    expect(cured).not.toHaveProperty("public");
    expect([...cured!.knownBy].sort()).toEqual([...new Set([...before, human.mind, "p4"])].sort());
  });

  it("notes human and Mush deaths alike, announced or not, with the cause but never the killer or the role", () => {
    const s = ship();
    s.bios.death_announcements = false;
    for (const id of ["p0", "p1"]) {
      const [died] = added(s, () => killPlayer(s, player(s, id), "assassinated", player(s, "p2")));
      expect(died).toEqual({ kind: "died", cycle: s.cycle, public: true, knownBy: everyone, character: player(s, id).character, cause: "assassinated" });
    }
  });

  it("leaves out the comatose, who see nothing, and names seats across a Transfer", () => {
    const s = ship();
    setStatusCycles(player(s, "p3"), "coma", 3);
    expect(added(s, () => completeProject(s, "TRAIL_REDUCER"))[0]).toMatchObject({ kind: "projectDone", project: "TRAIL_REDUCER", knownBy: ["p0", "p1", "p2", "p4"] });
    swapMinds(s, player(s, "p3"), player(s, "p4"));
    expect(added(s, () => completeProject(s, "AUTO_WATERING"))[0]!.knownBy).not.toContain("p4");
  });

  it("notes a title passing on, but not one left vacant", () => {
    const s = ship();
    const holder = s.titles.commander!;
    const passed = added(s, () => killPlayer(s, player(s, holder), "injury")).filter((m) => m.kind === "titlePassed" && m.title === "commander");
    expect(passed).toHaveLength(1);
    expect(passed[0]!.character).toBe(player(s, s.titles.commander!).character);
    for (const p of s.players) p.alive = false;
    expect(added(s, () => refreshTitles(s))).toEqual([]);
  });

  it("notes the oxygen running out and the shield giving way once each", () => {
    const s = ship();
    s.ship.oxygen = 1;
    const dry = added(s, () => {
      loseOxygen(s, 1);
      loseOxygen(s, 1);
    });
    expect(dry.map((m) => m.kind)).toEqual(["oxygenOut"]);
    s.bios.plasma_shield = true;
    s.ship.plasmaShield = 1;
    expect(added(s, () => damageShip(s, 10)).map((m) => m.kind)).toEqual(["shieldBreach"]);
    expect(added(s, () => damageShip(s, 10))).toEqual([]);
  });

  it("is stamped once with its step and time, and survives storage", () => {
    let s = stampEntries(ship(), 7, -1);
    expect(s.keyMoments!.every((m) => m.input === -1 && m.at === 7)).toBe(true);
    s = cloneState(s);
    killPlayer(s, player(s, "p1"), "injury");
    stampEntries(s, 9, 4);
    expect(s.keyMoments!.at(-1)).toMatchObject({ input: 4, at: 9 });
    expect(s.keyMoments![0]).toMatchObject({ input: -1, at: 7 });
    expect((JSON.parse(JSON.stringify(s.keyMoments)) as typeof s.keyMoments)!.map(normalizeKeyMoment)).toEqual(s.keyMoments);
  });

  it("records nothing in a game under way before they were kept, whose index has no list", () => {
    const s = ship();
    s.keyMoments = null;
    killPlayer(s, player(s, "p1"), "injury");
    expect(s.keyMoments).toBeNull();
    const meta = { roomId: "r", rulesVersion: "x", endedAt: 1, starts: {} };
    expect(replayIndex({ ...meta, moments: s.keyMoments }, [])).not.toHaveProperty("moments");
    expect(replayIndex({ ...meta, moments: ship().keyMoments }, []).moments).toEqual(ship().keyMoments);
  });

  it("is in no view, live or ended, nor the full view", () => {
    const s = ship();
    endGame(s, "humans", "sol");
    for (const p of s.players) expect(viewFor(s, p.id)).not.toHaveProperty("keyMoments");
    expect(fullViewFor(s, seatStarts(s))).not.toHaveProperty("keyMoments");
  });
});
