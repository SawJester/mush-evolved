import { describe, expect, it } from "vitest";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState, PlayerId } from "../src/types.ts";
import { makeSeats, mustApply, nextDay, player, testConfig } from "./support.ts";

// Derek's First Time trait (owner, 2026-12-04). p0 holds it (stands in for Derek), p1 and p3 human, p2 Mush;
// everyone in one room, everyone at 3 morale.
const config = testConfig();
function ship(): GameState {
  const s = createGame(makeSeats(4), config, 3);
  s.players.forEach((p, i) => {
    p.role = i === 2 ? "mush" : "human";
    p.alpha = i === 2;
    p.morale = 3;
  });
  player(s, "p0").modifiers.push("first_time");
  return s;
}

const bondBoth = (s: GameState, a: PlayerId, b: PlayerId) =>
  mustApply(mustApply(s, a, { type: "bond", target: b }), b, { type: "bond", target: a });
const dtt = (target: PlayerId): Action => ({ type: "dtt", target });
const stt = (target: PlayerId): Action => ({ type: "stt", target });

describe("First Time (Derek)", () => {
  it("is Derek's", () => {
    expect(config.characterModifiers.derek).toEqual(["first_time"]);
  });

  it("fills his morale on his first STT, then is gone; the partner gets only the usual gain", () => {
    const s = mustApply(bondBoth(ship(), "p0", "p1"), "p0", stt("p1"));
    const derek = player(s, "p0");
    expect(derek.morale).toBe(derek.maxMorale);
    expect(derek.modifiers).not.toContain("first_time");
    expect(player(s, "p1").morale).toBe(3 + config.share.effect.morale);
  });

  it("fires when the partner starts the DTT too", () => {
    const s = mustApply(bondBoth(ship(), "p0", "p1"), "p1", dtt("p0"));
    expect(player(s, "p0").morale).toBe(player(s, "p0").maxMorale);
    expect(player(s, "p0").modifiers).not.toContain("first_time");
  });

  it("fires only once", () => {
    let s = mustApply(bondBoth(ship(), "p0", "p1"), "p0", stt("p1"));
    s = nextDay(s);
    player(s, "p0").morale = 3;
    s = mustApply(s, "p0", stt("p1"));
    expect(player(s, "p0").morale).toBe(3 + config.share.effect.morale);
  });

  it("works for a Mush holder", () => {
    const base = ship();
    player(base, "p0").role = "mush";
    const s = mustApply(bondBoth(base, "p0", "p2"), "p0", stt("p2"));
    expect(player(s, "p0").morale).toBe(player(s, "p0").maxMorale);
  });

  it("is a public trait status until used, and its log line is private to him", () => {
    const before = bondBoth(ship(), "p0", "p1");
    for (const id of ["p1", "p3"]) {
      expect(viewFor(before, id).players.find((p) => p.id === "p0")!.statuses).toContain("first_time");
    }
    const s = mustApply(before, "p0", stt("p1"));
    expect(viewFor(s, "p1").players.find((p) => p.id === "p0")!.statuses).not.toContain("first_time");
    expect(viewFor(s, "p0").log.some((e) => e.key === "firstTime")).toBe(true);
    for (const id of ["p1", "p2", "p3"]) expect(viewFor(s, id).log.some((e) => e.key === "firstTime")).toBe(false);
  });

  it("isn't used by a refused share", () => {
    const s = ship();
    expect(applyAction(s, "p0", stt("p1")).ok).toBe(false);
    expect(player(s, "p0").modifiers).toContain("first_time");
  });
});
