import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, PRESELECTION } from "../src/config.ts";
import { hasMushDied } from "../src/death.ts";
import { FORGOTTEN_SOUL_ITEM } from "../src/itemIds.ts";
import { type MerchantDeal, openEvents } from "../src/merchants.ts";
import { joinShip } from "../src/preselection.ts";
import { applyInput, type Input, replayGame, startGame } from "../src/replay.ts";
import { addSignal } from "../src/signals.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState, PlayerId } from "../src/types.ts";
import { makeSeats, must, noAlternates, noHunters, noIncidents, player, testConfig } from "./support.ts";

/** Four players in the Laboratory; p1 is Mush and carries a knife. The Mush have been chosen. */
function ship(): GameState {
  const s = createGame(makeSeats(4), testConfig({ merchants: { arrivalChance: 0 } }), 7, { p1: "mush" });
  for (const p of s.players) p.room = "LABORATORY";
  s.items.push({ id: "item-knife", type: "knife", at: { kind: "player", id: "p1" } });
  return s;
}

const quarantine = (s: GameState, id: PlayerId) => applyInput(s, { type: "quarantine", player: id });
const souls = (s: GameState) => s.items.filter((i) => i.type === FORGOTTEN_SOUL_ITEM);

describe("a kick in pre-selection", () => {
  it("leaves the seat: the body stays unclaimed for the next joiner, nobody dies and no Soul is left", () => {
    const config = noAlternates(noHunters(noIncidents({ ...DEFAULT_CONFIG, preselection: { ...PRESELECTION, seats: 4 } })));
    let s = createGame([], config, 7);
    for (const seat of makeSeats(2)) s = must(joinShip(s, seat));
    const next = must(quarantine(s, "p1"));
    expect(next).toEqual(must(applyInput(s, { type: "leave", player: "p1" })));
    expect(player(next, "p1").alive).toBe(true);
    expect(player(next, "p1").unclaimed).toBe(true);
    expect(souls(next)).toEqual([]);
  });
});

describe("a kick after the Mush are chosen (NERON's quarantine)", () => {
  it("is a death: a corpse, the inventory on the floor and a Soul beside it, and a dead Mush counts", () => {
    const s = ship();
    const next = must(quarantine(s, "p1"));
    const p = player(next, "p1");
    expect(p.alive).toBe(false);
    const here = { kind: "room", id: "LABORATORY" };
    expect(next.items.find((i) => i.type === "corpse")).toMatchObject({ at: here, of: "p1" });
    expect(next.items.find((i) => i.id === "item-knife")?.at).toEqual(here);
    expect(souls(next).map((i) => i.at)).toEqual([here]);
    expect(hasMushDied(next)).toBe(true);
  });

  it("writes no room line; NERON announces quarantine and the role, even with death announcements off", () => {
    const s = ship();
    s.bios.death_announcements = false;
    const logBefore = s.log.length;
    const chatBefore = s.chat.length;
    const next = must(quarantine(s, "p1"));
    expect(next.log.slice(logBefore).filter((e) => e.key === "died")).toEqual([]);
    expect(next.chat.slice(chatBefore).map((m) => m.system)).toContainEqual({ key: "quarantinedMush", params: { name: player(s, "p1").character } });
    const human = must(quarantine(s, "p2"));
    expect(human.chat.slice(chatBefore).map((m) => m.system)).toContainEqual({ key: "quarantinedHuman", params: { name: player(s, "p2").character } });
  });

  it("costs nobody morale or sanity, as a trade doesn't", () => {
    const s = ship();
    const next = must(quarantine(s, "p2"));
    for (const id of ["p0", "p1", "p3"]) {
      expect(player(next, id).morale).toBe(player(s, id).morale);
      expect(player(next, id).witnessedDeath).toBe(player(s, id).witnessedDeath);
    }
  });

  it("reveals only the announced role: the living Mush stays hidden from the humans", () => {
    const next = must(quarantine(ship(), "p2"));
    for (const id of ["p0", "p3"]) {
      expect(JSON.stringify(viewFor(next, id).players.find((o) => o.id === "p1"))).not.toContain("mush");
    }
  });

  it("refuses a dead player, an unknown one, an unclaimed body and a finished game, changing nothing", () => {
    const s = ship();
    const dead = must(quarantine(s, "p2"));
    expect(quarantine(dead, "p2")).toEqual({ ok: false, error: "dead" });
    expect(quarantine(s, "nobody")).toEqual({ ok: false, error: "no_player" });
    player(s, "p3").unclaimed = true;
    expect(quarantine(s, "p3")).toEqual({ ok: false, error: "unclaimed" });
    s.phase = "over";
    expect(quarantine(s, "p0").ok).toBe(false);
  });

  it("ends the game like any death when it kills the last human", () => {
    let s = ship();
    for (const id of ["p0", "p2"]) s = must(quarantine(s, id));
    const end = must(quarantine(s, "p3"));
    expect([end.phase, end.winner]).toEqual(["ended", "mush"]);
  });
});

describe("the Soul of the Forgotten at a merchant", () => {
  const TERMINAL = "COMMAND_CENTER:COM_CENTER";
  const cfg = DEFAULT_CONFIG.merchants;
  const close = (signal: string, deal: number): Action => ({ type: "close_deal", equipment: TERMINAL, signal, deal });
  const crew = (count: number): MerchantDeal => ({ give: [{ kind: "crew", count }], receive: [{ kind: "item", item: "fuel_capsule", count: 1 }] });

  /** p2 quarantined (a Soul in the Laboratory), p0 the Comms Officer at the Com center with a transport offering `deals`. */
  function trading(deals: MerchantDeal[]): { s: GameState; signal: string } {
    const s = must(quarantine(ship(), "p2"));
    player(s, "p0").room = "COMMAND_CENTER";
    s.titles.comms_officer = "p0";
    const m = addSignal(s, "merchant", s.cycle + cfg.stayCycles, { merchant: { kind: "transport", event: "HUMAN_VS_FUEL", deals, hp: cfg.kinds.transport.hp } });
    m.step = "offers";
    return { s, signal: m.id };
  }

  it("pays for one inactive crew member wherever it is, and is used up", () => {
    const { s, signal } = trading([crew(1)]);
    // Carried by someone in another room: it still counts (owner, 2026-12-06).
    souls(s)[0]!.at = { kind: "player", id: "p3" };
    const next = must(applyAction(s, "p0", close(signal, 0)));
    expect(souls(next)).toEqual([]);
    expect(next.players.filter((p) => p.alive).length).toBe(s.players.filter((p) => p.alive).length);
  });

  it("is used before any inactive player, who make up the rest", () => {
    const { s, signal } = trading([crew(2)]);
    player(s, "p3").inactivity = "inactive";
    player(s, "p1").inactivity = "inactive";
    const next = must(applyAction(s, "p0", close(signal, 0)));
    expect(souls(next)).toEqual([]);
    expect(["p1", "p3"].filter((id) => !player(next, id).alive)).toHaveLength(1);
  });

  it("pays for only one: a deal for 2 crew with a Soul and nobody inactive is blocked", () => {
    const { s, signal } = trading([crew(2)]);
    expect(applyAction(s, "p0", close(signal, 0)).ok).toBe(false);
    expect(viewFor(s, "p0").comms.terminal?.signals?.find((x) => x.kind === "merchant")?.merchant?.deals[0]?.blocked).toBe("crew");
  });

  it("counts toward the 3 inactive crew that open PILGREDISSIM", () => {
    const { s } = trading([]);
    player(s, "p3").inactivity = "inactive";
    expect(openEvents(s, "transport")).not.toContain("PILGREDISSIM");
    player(s, "p1").inactivity = "inactive";
    expect(openEvents(s, "transport")).toContain("PILGREDISSIM");
  });
});

describe("the quarantine input in a record", () => {
  it("replays to the same game through JSON, as the server stores it", () => {
    const setup = { seats: makeSeats(4), config: testConfig({ merchants: { arrivalChance: 0 } }), seed: 7, forcedRoles: { p1: "mush" as const } };
    const inputs: Input[] = [{ type: "quarantine", player: "p2" }, { type: "quarantine", player: "p1" }];
    let s = startGame(setup);
    for (const input of inputs) s = must(applyInput(s, input));
    expect(souls(s)).toHaveLength(2);
    expect(replayGame(setup, JSON.parse(JSON.stringify(inputs)) as Input[])).toEqual(s);
  });
});
