// @vitest-environment jsdom
//
// Finished games card (#155, #634): the crew split into humans and Mush, with glory and upvotes, never commentary.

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
  cyclesPerDay: 8,
  winner: "humans",
  ending: "sol",
  singlePlayer: false,
  disqualified: false,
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
      glory: 42,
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
      glory: null,
    },
  ],
};

describe("GameCard (#634)", () => {
  it("lists humans and Mush apart, with glory and upvotes received but no commentary", () => {
    render(
      <MemoryRouter>
        <ol>
          <GameCard game={SAMPLE_GAME} replay />
        </ol>
      </MemoryRouter>,
    );
    expect(screen.queryByText("Great teamwork on day 2!")).toBeNull();
    expect(screen.getByText("3 upvotes")).toBeTruthy();
    expect(screen.queryByText("0 upvotes")).toBeNull();
    expect(screen.getByText("Glory: 42")).toBeTruthy();
    expect(screen.getByText("Glory not recorded")).toBeTruthy();
    expect(screen.queryByText(/NaN/)).toBeNull();
    expect(screen.getByRole("region", { name: "Humans" }).textContent).toContain("Alice");
    expect(screen.getByRole("region", { name: "Mush" }).textContent).toContain("Bob");
    // 12 cycles at 8 a day ends on day 2.
    expect(screen.getByText("2 days")).toBeTruthy();
    expect(screen.queryByText("Disqualified")).toBeNull();
  });

  it("marks a game staff disqualified (#663)", () => {
    render(
      <MemoryRouter>
        <ol>
          <GameCard game={{ ...SAMPLE_GAME, disqualified: true }} replay />
        </ol>
      </MemoryRouter>,
    );
    expect(screen.getByText("Disqualified")).toBeTruthy();
  });
});
