// Staff-retiring a running ship (#353): pure rules and hidden-information check.

import { applyInput, CHARACTERS, createGame, DEFAULT_CONFIG, fullViewFor, viewFor, type Seat } from "@mush2/shared";
import { describe, expect, it } from "vitest";

const seats: Seat[] = [
  { id: "p0", name: "AlphaPlayer", isBot: false, character: CHARACTERS[0]!.id },
  { id: "p1", name: "BetaHuman", isBot: false, character: CHARACTERS[1]!.id },
  { id: "p2", name: "GammaHuman", isBot: false, character: CHARACTERS[2]!.id },
];

describe("retire input (#353)", () => {
  it("ends a running game with no winner, drops queues, pays no glory, and reveals no roles in viewFor", () => {
    const start = createGame(seats, { ...DEFAULT_CONFIG, mushCount: 1 }, 11, { p0: "mush", p1: "human", p2: "human" });
    start.launched = { destination: "sol", by: "p1" };
    start.players[1]!.queue = [{ type: "ready" }];

    const res = applyInput(start, { type: "retire" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const ended = res.state;
    expect(ended.phase).toBe("ended");
    expect(ended.winner).toBeNull();
    expect(ended.ending).toBe("retired");
    expect(ended.launched).toBeNull();
    expect(ended.players[1]!.queue).toEqual([]);
    for (const p of ended.players) {
      expect(p.glory.score).toBe(0);
    }

    // Refuses a second retire on an already-ended game.
    expect(applyInput(ended, { type: "retire" })).toEqual({ ok: false, error: "game_over" });

    // Leak check: a human's view gets the neutral ended state and NEVER receives `crew` or Mush roles/names.
    const humanView = viewFor(ended, "p1");
    expect(humanView.phase).toBe("ended");
    expect(humanView.winner).toBeNull();
    expect(humanView.ending).toBe("retired");
    expect(humanView.crew).toBeNull();
    const raw = JSON.stringify(humanView);
    expect(raw).not.toContain("AlphaPlayer");
    expect(raw).not.toContain('"role":"mush"');

    // Full view (for moderator replay) keeps the retired state and real roles.
    const full = fullViewFor(ended);
    expect(full.phase).toBe("ended");
    expect(full.winner).toBeNull();
    expect(full.ending).toBe("retired");
    expect(full.players.find((p) => p.id === "p0")?.role).toBe("mush");
  });
});
