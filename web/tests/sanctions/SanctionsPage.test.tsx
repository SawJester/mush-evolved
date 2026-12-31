// @vitest-environment jsdom
//
// The player's own disqualifications on /sanctions (#663): what each card says, and when it links to the game.

import type { MySanctionsResponse, PlayerDisqualification } from "@mush2/shared";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../src/i18n/index.ts";
import { MeProvider } from "../../src/account/api.ts";
import SanctionsPage from "../../src/sanctions/SanctionsPage.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const disqualification = (over: Partial<PlayerDisqualification> = {}): PlayerDisqualification => ({
  roomId: "room-1",
  gamePublic: true,
  ruleCode: "2.1",
  reason: "Shared roles",
  issuedAt: 1,
  reversedAt: null,
  ...over,
});

function show(disqualifications: PlayerDisqualification[]) {
  const mine: MySanctionsResponse = { ok: true, sanctions: [], appeals: [], disqualifications };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = new URL(input instanceof Request ? input.url : String(input), "https://mush.test").pathname;
    const isMine = path === "/api/sanctions/mine";
    const body = isMine ? mine : { status: "signed_out" };
    return new Response(JSON.stringify(body), { status: isMine ? 200 : 401, headers: { "Content-Type": "application/json" } });
  });
  render(
    <MeProvider>
      <MemoryRouter>
        <SanctionsPage />
      </MemoryRouter>
    </MeProvider>,
  );
}

describe("disqualifications on /sanctions (#663)", () => {
  it("shows the reason and links to the game, with no empty list of sanctions", async () => {
    show([disqualification()]);
    const list = await screen.findByRole("list", { name: "Disqualifications" });
    expect(within(list).getByText(/Shared roles/)).toBeTruthy();
    expect(within(list).getByText("The game's stats and glory don't count for you.")).toBeTruthy();
    expect(within(list).getByRole("link", { name: "See the game" }).getAttribute("href")).toBe("/games/room-1");
    expect(document.querySelectorAll(".sanction-list")).toHaveLength(1);
  });

  it("says when one was reversed, and doesn't link to a ship staff retired", async () => {
    show([disqualification({ reversedAt: 2, gamePublic: false })]);
    expect(await screen.findByText(/^Reversed/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "See the game" })).toBeNull();
  });
});
