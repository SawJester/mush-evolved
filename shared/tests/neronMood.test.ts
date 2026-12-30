// NERON's mood (owner, 2026-12-05, #555): neutral, crazy 25% of the time while inhibited, uninhibited while the BIOS's
// AI inhibitors are off. The mood and line are rolled when an announcement is posted and stored on it.

import { describe, expect, it } from "vitest";
import { neronAnnounce } from "../src/chat.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { NERON_LINE_KEYS, NERON_MOOD_LINES, neronLinePools, QUIP_POOLS } from "../src/neronMood.ts";
import { normalizeGame } from "../src/normalizeState.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { Action, ChatMessage, ConfigOverrides, GameConfig, GameState } from "../src/types.ts";
import { makeSeats, mustApply, noHunters, noIncidents } from "./support.ts";

const TERMINAL = "NEXUS_ROOM:NERON_BIOS_TERM";
const inhibitors = (value: boolean): Action => ({ type: "set_bios", equipment: TERMINAL, option: "ai_inhibitors", value });

function ship(crazyChance = DEFAULT_CONFIG.bios.crazyChance): GameState {
  const base = noIncidents(noHunters(DEFAULT_CONFIG));
  const config: GameConfig = { ...base, bios: { ...base.bios, crazyChance } };
  const s = createGame(makeSeats(3), config, 7);
  for (const p of s.players) p.room = "NEXUS_ROOM";
  s.titles.neron_admin = "p0";
  return s;
}

const lastAnnouncement = (s: GameState): ChatMessage => s.chat.filter((m) => m.channel === "announcements").at(-1)!;

describe("NERON's mood (#555)", () => {
  it("is crazy 25% of the time while inhibited, and the AI inhibitors start on", () => {
    expect(DEFAULT_CONFIG.bios.crazyChance).toBe(0.25);
    expect(ship().bios.ai_inhibitors).toBe(true);
  });

  it("an inhibited NERON is neutral when the crazy roll fails, stored as no mood and no line", () => {
    const s = ship(0);
    const rng = s.rng;
    neronAnnounce(s, "solLinkLost");
    expect(lastAnnouncement(s).system).toEqual({ key: "solLinkLost" });
    expect(s.rng).not.toEqual(rng);
  });

  it("an inhibited NERON is crazy when the roll succeeds", () => {
    const s = ship(1);
    neronAnnounce(s, "fireReported", { name: "chun", room: "NEXUS_ROOM" });
    expect(lastAnnouncement(s).system).toEqual({ key: "fireReported", params: { name: "chun", room: "NEXUS_ROOM" }, mood: "crazy", line: "fireReported_crazy" });
  });

  it("rolls the crazy project line's two quips, each inside its pool", () => {
    const s = ship(1);
    neronAnnounce(s, "neronProjectCompleted", { project: "PLASMA_SHIELD" });
    const system = lastAnnouncement(s).system!;
    expect(system.line).toBe("neronProjectCompleted_crazy");
    expect(neronLinePools(system.line!)).toEqual(["fantasyError", "fantasy"]);
    expect(system.quips).toHaveLength(2);
    expect(system.quips![0]).toBeLessThan(QUIP_POOLS.fantasyError);
    expect(system.quips![1]).toBeLessThan(QUIP_POOLS.fantasy);
  });

  it("is uninhibited, without a roll, while the AI inhibitors are off, with a quip where the line has one", () => {
    const s = ship(1);
    s.bios.ai_inhibitors = false;
    const rng = s.rng;
    neronAnnounce(s, "shipMoving");
    expect(lastAnnouncement(s).system).toEqual({ key: "shipMoving", mood: "uninhibited", line: "shipMoving_uninhibited" });
    expect(s.rng).toEqual(rng);
    neronAnnounce(s, "equipmentBroken", { equipment: "COM_CENTER" });
    const system = lastAnnouncement(s).system!;
    expect(system).toMatchObject({ mood: "uninhibited", line: "equipmentBroken_uninhibited" });
    expect(system.quips).toHaveLength(1);
    expect(system.quips![0]).toBeLessThan(QUIP_POOLS.motivator);
  });

  it("the Pheromodem's answer has a crazy and an uninhibited line (#957)", () => {
    const s = ship(1);
    neronAnnounce(s, "pheromodemNo");
    expect(lastAnnouncement(s).system).toEqual({ key: "pheromodemNo", mood: "crazy", line: "pheromodemNo_crazy" });
    s.bios.ai_inhibitors = false;
    neronAnnounce(s, "pheromodemNo");
    expect(lastAnnouncement(s).system).toEqual({ key: "pheromodemNo", mood: "uninhibited", line: "pheromodemNo_uninhibited" });
  });

  it("leaves announcements without mood lines neutral, with no mood and no roll", () => {
    const s = ship(1);
    const rng = s.rng;
    neronAnnounce(s, "hunterWave", { count: 2 });
    expect(lastAnnouncement(s).system).toEqual({ key: "hunterWave", params: { count: 2 } });
    expect(s.rng).toEqual(rng);
  });

  it("mourns Janice and Raluca with their own line in every mood, and the inhibited line for neutral or crazy", () => {
    for (const crazyChance of [0, 1]) {
      const s = ship(crazyChance);
      neronAnnounce(s, "diedHuman", { name: "janice", cause: "starvation" });
      expect(lastAnnouncement(s).system).toMatchObject({ line: "diedHuman_janice" });
      neronAnnounce(s, "diedMush", { name: "raluca", cause: "assassinated" });
      expect(lastAnnouncement(s).system).toMatchObject({ line: "diedMush_raluca" });
      expect(lastAnnouncement(s).system!.quips).toBeUndefined();
    }
    const s = ship();
    s.bios.ai_inhibitors = false;
    neronAnnounce(s, "diedHuman", { name: "janice", cause: "starvation" });
    expect(lastAnnouncement(s).system).toMatchObject({ mood: "uninhibited", line: "diedHuman_janice_uninhibited" });
    neronAnnounce(s, "diedHuman", { name: "chun", cause: "starvation" });
    expect(lastAnnouncement(s).system).toMatchObject({ mood: "uninhibited", line: "diedHuman_uninhibited" });
  });

  it("every mood line key is listed, with its pools", () => {
    for (const key of Object.keys(NERON_MOOD_LINES)) {
      expect(NERON_LINE_KEYS).toContain(`${key}_crazy`);
      expect(NERON_LINE_KEYS).toContain(`${key}_uninhibited`);
    }
    expect(NERON_LINE_KEYS).toContain("diedMush_raluca_uninhibited");
    expect(neronLinePools("unknown_line")).toEqual([]);
  });
});

describe("the AI inhibitors BIOS switch (#555)", () => {
  it("the NERON Admin switches them off and on for free: a private line for them, and NERON's transition line for everyone, naming nobody", () => {
    let s = mustApply(ship(), "p0", inhibitors(false));
    expect(s.bios.ai_inhibitors).toBe(false);
    expect(s.log.at(-1)).toMatchObject({ key: "biosInhibitorsOff", visibleTo: ["p0"] });
    expect(lastAnnouncement(s).system).toEqual({ key: "neronUninhibited" });
    s = mustApply(s, "p0", inhibitors(true));
    expect(s.bios.ai_inhibitors).toBe(true);
    expect(s.log.at(-1)).toMatchObject({ key: "biosInhibitorsOn", visibleTo: ["p0"] });
    expect(lastAnnouncement(s).system).toEqual({ key: "neronInhibited" });
    // Everyone reads the transition; only the actor's own log has the private line.
    const other = viewFor(s, "p1");
    expect(other.chat.filter((m) => m.channel === "announcements").map((m) => m.system?.key)).toEqual(expect.arrayContaining(["neronUninhibited", "neronInhibited"]));
    expect(other.log.some((e) => e.key === "biosInhibitorsOff" || e.key === "biosInhibitorsOn")).toBe(false);
  });

  it("only the NERON Admin is offered the switch", () => {
    const s = ship();
    expect(() => mustApply(s, "p1", inhibitors(false))).toThrow();
  });
});

describe("stored shape (#555)", () => {
  it("a game stored before the switch existed loads with the inhibitors on, and a stored mood line survives a load", () => {
    const s = ship(1);
    neronAnnounce(s, "titlePassed", { name: "chun", title: "commander" });
    s.bios.ai_inhibitors = false;
    neronAnnounce(s, "diedHuman", { name: "chun", cause: "starvation" });
    const { config: _config, ...raw } = JSON.parse(JSON.stringify(s)) as GameState;
    const loaded = normalizeGame(raw, {} as ConfigOverrides);
    expect(loaded.chat).toEqual(s.chat);
    delete (raw.bios as Partial<GameState["bios"]>).ai_inhibitors;
    expect(normalizeGame(raw, {} as ConfigOverrides).bios.ai_inhibitors).toBe(true);
  });
});
