import { describe, expect, it } from "vitest";
import {
  cleanPostGameSubmission,
  createGame,
  DEFAULT_CONFIG,
  MAX_POST_GAME_COMMENTARY_LENGTH,
  MAX_POST_GAME_UPVOTES,
  postGameViewFor,
  swapMinds,
  type PostGameSubmission,
  type Seat,
} from "../src/index.ts";

function makeSeats(n: number): Seat[] {
  const chars = ["chao", "chun", "frieda", "gioele", "hua", "ian"] as const;
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    name: `SecretAccount${i}`,
    isBot: false,
    character: chars[i]!,
  }));
}

describe("postGame (#630)", () => {
  it("cleans stored submissions of unknown shape", () => {
    expect(cleanPostGameSubmission(null)).toBeNull();
    expect(cleanPostGameSubmission("bad")).toBeNull();
    expect(cleanPostGameSubmission([])).toBeNull();
    expect(cleanPostGameSubmission({ commentary: "GG!", upvotes: ["p1", "p2"] })).toEqual({
      commentary: "GG!",
      upvotes: ["p1", "p2"],
    });
    expect(
      cleanPostGameSubmission({
        commentary: "x".repeat(MAX_POST_GAME_COMMENTARY_LENGTH + 20),
        upvotes: ["p1", "p1", "", 42, "p2", "p3", "p4", "p5"],
      }),
    ).toEqual({
      commentary: "x".repeat(MAX_POST_GAME_COMMENTARY_LENGTH),
      upvotes: ["p1", "p2", "p3", "p4"],
    });
    expect(MAX_POST_GAME_UPVOTES).toBe(4);
  });

  it("builds entries with counts only, excludes bots and unclaimed bodies, and never leaks names or others' upvotes", () => {
    const seats = makeSeats(4);
    seats[3]!.isBot = true;
    const state = createGame(seats, DEFAULT_CONFIG, 1);
    state.players[2]!.unclaimed = true;

    const submissions = new Map<string, PostGameSubmission>([
      ["p0", { commentary: "Great ship!", upvotes: ["p1"] }],
      ["p1", { commentary: null, upvotes: ["p0"] }],
    ]);

    // While the game runs, counts are hidden (a Transfer would move them between bodies).
    expect(postGameViewFor(state, "p0", submissions).entries.map((e) => e.upvotesReceived)).toEqual([null, null]);

    state.phase = "ended";
    const viewForP0 = postGameViewFor(state, "p0", submissions);
    expect(viewForP0).toEqual({
      entries: [
        { id: "p0", character: "chao", commentary: "Great ship!", upvotesReceived: 1 },
        { id: "p1", character: "chun", commentary: null, upvotesReceived: 1 },
      ],
      mine: { commentary: "Great ship!", upvotes: ["p1"] },
    });
    expect(JSON.stringify(viewForP0)).not.toContain("SecretAccount");

    const viewForP1 = postGameViewFor(state, "p1", submissions);
    expect(viewForP1.mine).toEqual({ commentary: null, upvotes: ["p0"] });
  });

  it("attributes commentary and upvotes to the mind across a Transfer without exposing mind ids", () => {
    const state = createGame(makeSeats(3), DEFAULT_CONFIG, 1);
    // p0 (chao) and p1 (chun) swap minds: body p0 now has mind p1, body p1 now has mind p0.
    swapMinds(state, state.players[0]!, state.players[1]!);

    const submissions = new Map<string, PostGameSubmission>([
      ["p0", { commentary: "From mind p0", upvotes: ["p2"] }],
      ["p2", { commentary: "Upvoted mind p0", upvotes: ["p0"] }],
    ]);

    // While playing the counts are null, so nothing moves between bodies on a Transfer.
    expect(postGameViewFor(state, "p2", submissions).entries.every((e) => e.upvotesReceived === null)).toBe(true);

    state.phase = "ended";
    const viewForP2 = postGameViewFor(state, "p2", submissions);
    // Mind p0 ended in body p1 (chun); body p0 (chao) is mind p1.
    expect(viewForP2).toEqual({
      entries: [
        { id: "p0", character: "chao", commentary: null, upvotesReceived: 0 },
        { id: "p1", character: "chun", commentary: "From mind p0", upvotesReceived: 1 },
        { id: "p2", character: "frieda", commentary: "Upvoted mind p0", upvotesReceived: 1 },
      ],
      // Receiver's own upvotes are mapped to the target's current body id (p1, chun).
      mine: { commentary: "Upvoted mind p0", upvotes: ["p1"] },
    });
  });
});
