import { describe, expect, it } from "vitest";
import { actionInTerminal } from "../src/actions.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action } from "../src/types.ts";
import { costOf, makeSeats, must, offered } from "./support.ts";

const seats = makeSeats(3, "others");
const ASTRO: Action = { type: "access", equipment: "COMMAND_CENTER:ASTRO_MODULE" };

function game(room: string) {
  const state = createGame(seats, DEFAULT_CONFIG, 7);
  for (const p of state.players) p.room = room;
  return state;
}

describe("accessing a terminal", () => {
  it("is offered for every terminal in the room, free", () => {
    const s = game("COMMAND_CENTER");
    const types = offered(s, "p0").flatMap((a) => (a.type === "access" ? [a.equipment] : []));
    expect(types.sort()).toEqual(["COMMAND_CENTER:ASTRO_MODULE", "COMMAND_CENTER:COM_CENTER", "COMMAND_CENTER:PILOT_MODULE"]);
    expect(costOf(s, "p0", ASTRO)).toEqual({ ap: 0, mp: 0 });
  });

  it("changes nothing but where you are (you sit at it, spot.ts) and the log, and is left out of the action history (history.ts)", () => {
    const s = game("COMMAND_CENTER");
    const r = applyAction(s, "p0", ASTRO);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r.state.players[0]!.spot = s.players[0]!.spot;
    r.state.players.forEach((p, i) => (p.logSeen = s.players[i]!.logSeen));
    expect({ ...r.state, log: s.log, nextLogId: s.nextLogId, logSeq: s.logSeq }).toEqual(s);
  });

  it("logs every access in the room's public history, naming the terminal", () => {
    const s = game("COMMAND_CENTER");
    s.players[2]!.room = "LABORATORY";
    const once = must(applyAction(s, "p0", ASTRO));
    const twice = must(applyAction(once, "p0", ASTRO));
    const lines = (id: string) => viewFor(twice, id).log.filter((e) => e.key === "accessedTerminal");
    expect(lines("p1")).toHaveLength(2);
    expect(lines("p1")[0]!.params).toMatchObject({ name: s.players[0]!.character, equipment: "ASTRO_MODULE" });
    expect(lines("p2")).toHaveLength(0);
  });

  it("is refused from another room or for a non-terminal", () => {
    expect(applyAction(game("LABORATORY"), "p0", ASTRO).ok).toBe(false);
    expect(offered(game("LABORATORY"), "p0")).not.toContainEqual(ASTRO);
    expect(applyAction(game("REFECTORY"), "p0", { type: "access", equipment: "REFECTORY:COFFEE_DISPENSER" }).ok).toBe(false);
  });

  it("parses from the wire, and rejects a missing equipment", () => {
    expect(parseGameMessage(JSON.stringify({ type: "action", action: ASTRO }))).toEqual({ type: "action", action: ASTRO });
    expect(parseGameMessage(JSON.stringify({ type: "action", action: { type: "access" } }))).toBeNull();
  });

  it("gets you out of bed and sits you at it", () => {
    const s = game("COMMAND_CENTER");
    const me = s.players[0]!;
    me.modifiers.push("lying_down");
    me.lyingIn = "SOME_BED";
    me.lyingSince = s.cycle;
    expect(offered(s, "p0")).toContainEqual(ASTRO);
    const up = must(applyAction(s, "p0", ASTRO)).players[0]!;
    expect(up.modifiers).not.toContain("lying_down");
    expect(up.lyingIn).toBeUndefined();
    expect(up.spot).toMatchObject({ kind: "occupancy", equipment: ASTRO.equipment });
  });

  it("is the only terminal use offered in bed: every terminal action is refused there", () => {
    const s = game("COMMAND_CENTER");
    const inTerminal = (id: string) => offered(s, id).filter((a) => actionInTerminal(a.type));
    expect(inTerminal("p0").length).toBeGreaterThan(0);
    s.players[0]!.modifiers.push("lying_down");
    s.players[0]!.lyingIn = "SOME_BED";
    expect(inTerminal("p0")).toEqual([]);
  });
});
