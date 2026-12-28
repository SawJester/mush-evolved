// Reporting a body (#643; owner, 2026-12-06): makes an unknown death known (deathKnown.test.ts has what that brings).

import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { killPlayer } from "../src/death.ts";
import { CORPSE_ITEM } from "../src/itemIds.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState, PlayerId } from "../src/types.ts";
import { clone, giveITrackies, makeSeats, mustApply, offered, option, player, testConfig } from "./support.ts";

const HERE = "REFECTORY";
const ELSEWHERE = "LABORATORY";

/** p2 (human) dead and unknown in the refectory with p0 (human) and p4 (Mush); p1 and p3 in the laboratory. BIOS announcements off. */
function ship(): GameState {
  const s = createGame(makeSeats(5), testConfig({ mushCount: 1, characterModifiers: {}, bios: { crazyChance: 0 } }), 5, { p4: "mush" });
  for (const p of s.players) p.room = p.id === "p1" || p.id === "p3" ? ELSEWHERE : HERE;
  s.bios.death_announcements = false;
  killPlayer(s, player(s, "p2"), "assassinated");
  return giveITrackies(s);
}
const body = (s: GameState) => s.items.find((i) => i.type === CORPSE_ITEM)!;
const report = (s: GameState): Action => ({ type: "report_body", item: body(s).id });
const offers = (s: GameState, id: PlayerId) => offered(s, id).filter((a) => a.type === "report_body");
const refusal = (s: GameState, id: PlayerId, action: Action) => {
  const before = clone(s);
  const result = applyAction(s, id, action);
  expect(s).toEqual(before);
  return result.ok ? null : result.error;
};
const announced = (s: GameState) => s.chat.filter((m) => m.system?.key === "diedHuman").map((m) => m.system!.params);

describe("reporting a body", () => {
  it("is free, names the reporter in the room, then NERON announces the death and the crew pays", () => {
    const s = ship();
    expect(option(s, "p0", report(s))?.cost).toMatchObject({ ap: 0, mp: 0 });
    const after = mustApply(s, "p0", report(s));
    const [p0, p2] = [player(s, "p0"), player(s, "p2")];
    expect(after.log.filter((e) => e.key === "reportedBody")).toMatchObject([{ room: HERE, visibleTo: "all", params: { name: p0.character, body: p2.character } }]);
    expect(player(after, "p2").deathUnknown).toBeUndefined();
    expect(announced(after)).toMatchObject([{ name: p2.character, cause: "assassinated" }]);
    expect(player(after, "p1").morale).toBe(player(s, "p1").morale - DEFAULT_CONFIG.death.moraleLoss);
    expect(player(after, "p0").stats.reports_filed).toBe(1);
    expect(viewFor(after, "p1").players.find((p) => p.id === "p2")!.alive).toBe(false);
  });

  it("works from your own inventory, but not someone else's", () => {
    const s = ship();
    body(s).at = { kind: "player", id: "p0" };
    expect(offers(s, "p4")).toEqual([]);
    expect(applyAction(s, "p4", report(s)).ok).toBe(false);
    expect(offers(s, "p0")).toEqual([report(s)]);
    expect(announced(mustApply(s, "p0", report(s)))).toHaveLength(1);
  });

  it("works for a Mush and in a defaced room", () => {
    const s = ship();
    s.bios.death_announcements = true;
    s.deloggedRooms.push(HERE);
    expect(offers(s, "p4")).toEqual([report(s)]);
    expect(announced(mustApply(s, "p4", report(s)))).toHaveLength(1);
  });

  it("is done once per body, and not at all once the death is known", () => {
    const s = ship();
    const after = mustApply(s, "p0", report(s));
    const known = clone(s);
    delete player(known, "p2").deathUnknown;
    for (const state of [after, known])
      for (const id of ["p0", "p4"]) {
        expect(offers(state, id)).toEqual([]);
        expect(refusal(state, id, report(state))).not.toBeNull();
      }
  });

  it("reports only the body named", () => {
    const s = ship();
    killPlayer(s, player(s, "p3"), "assassinated");
    const other = s.items.find((i) => i.type === CORPSE_ITEM && i.of === "p3")!;
    other.at = { kind: "room", id: HERE };
    expect(offers(s, "p0")).toHaveLength(2);
    const after = mustApply(s, "p0", { type: "report_body", item: other.id });
    expect(player(after, "p2").deathUnknown).toBe(true);
    expect(offers(after, "p0")).toEqual([report(s)]);
  });
});

describe("leak: a body you can't see", () => {
  it("is refused exactly like no body, its death known or not, and isn't offered", () => {
    const elsewhere = ship();
    body(elsewhere).at = { kind: "room", id: ELSEWHERE };
    const hidden = ship();
    body(hidden).hiddenBy = "p4";
    const carried = ship();
    body(carried).at = { kind: "player", id: "p4" };
    for (const s of [elsewhere, hidden, carried]) {
      const none = refusal(s, "p0", { type: "report_body", item: "nothing" });
      expect(none).not.toBeNull();
      const known = clone(s);
      delete player(known, "p2").deathUnknown;
      for (const state of [s, known]) {
        expect(offers(state, "p0")).toEqual([]);
        expect(refusal(state, "p0", report(state))).toBe(none);
      }
    }
    // Whoever hid it still sees it.
    expect(offers(hidden, "p4")).toEqual([report(hidden)]);
  });
});
