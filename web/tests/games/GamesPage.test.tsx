// @vitest-environment jsdom
//
// Finished games card (#155, #634): commentary and upvotes received per crew member.

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import type { FinishedGame } from "@mush2/shared";

import "../../src/i18n/index.ts";
import { GameCard } from "../../src/games/GamesPage.tsx";

afterEach(() => {
  cleanup();
});

const SAMPLE_GAME: FinishedGame = {
  id: "room-634",
  language: "en",
  startedAt: Date.UTC(2026, 11, 6, 10),
  endedAt: Date.UTC(2026, 11, 6, 14),
  cycles: 12,
  winner: "humans",
  ending: "sol",
  singlePlayer: false,
  crew: [
    {
      seat: "p0",
      name: "Alice",
      isBot: false,
      startCharacter: "jin_su",
      endCharacter: "jin_su",
      startRole: "human",
      endRole: "human",
      alive: true,
      commentary: "Great teamwork on day 2!",
      upvotes: 3,
    },
    {
      seat: "p1",
      name: "Bob",
      isBot: false,
      startCharacter: "frieda",
      endCharacter: "frieda",
      startRole: "mush",
      endRole: "mush",
      alive: false,
      commentary: null,
      upvotes: 0,
    },
  ],
};

describe("GameCard (#634)", () => {
  it("shows each player's commentary and upvotes received", () => {
    render(
      <MemoryRouter>
        <ol>
          <GameCard game={SAMPLE_GAME} replay />
        </ol>
      </MemoryRouter>,
    );
    expect(screen.getByText("Great teamwork on day 2!")).toBeTruthy();
    expect(screen.getByText("3 upvotes")).toBeTruthy();
    expect(screen.queryByText("0 upvotes")).toBeNull();
  });
});
