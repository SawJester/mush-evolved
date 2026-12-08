// @vitest-environment jsdom
//
// Moderator running-ships section (#433): language filter default + "Show all languages" toggle (#302),
// boarding vs in-progress status, seats, and players aboard.

import type { StaffRunningShip } from "@mush2/shared";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../src/i18n/index.ts";
import { RunningShips } from "../../src/staff/RunningShips.tsx";

const EN_SHIP: StaffRunningShip = {
  roomId: "ship-en-1",
  language: "en",
  launchedAt: Date.UTC(2026, 11, 7, 10, 0),
  seats: 16,
  boarding: true,
  players: [
    { accountId: "a1", displayName: "Alice" },
    { accountId: "a2", displayName: "Bob" },
  ],
};

const FR_SHIP: StaffRunningShip = {
  roomId: "ship-fr-1",
  language: "fr",
  launchedAt: Date.UTC(2026, 11, 7, 9, 0),
  seats: 12,
  boarding: false,
  players: [{ accountId: "a3", displayName: "Camille" }],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("RunningShips (#433)", () => {
  it("defaults to the moderator's UI language and toggles to all languages", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const lang = new URL(url, "https://mush.test").searchParams.get("language");
      const ships = lang === "en" ? [EN_SHIP] : [EN_SHIP, FR_SHIP];
      return new Response(JSON.stringify({ ok: true, ships }), { status: 200, headers: { "Content-Type": "application/json" } });
    });

    render(<RunningShips />);

    expect(await screen.findByText("ship-en-1")).toBeTruthy();
    expect(screen.getByText("Boarding")).toBeTruthy();
    expect(screen.getByText("2 / 16 aboard")).toBeTruthy();
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
    expect(screen.queryByText("ship-fr-1")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Show all languages"));

    expect(await screen.findByText("ship-fr-1")).toBeTruthy();
    expect(screen.getByText("In progress")).toBeTruthy();
    expect(screen.getByText("Camille")).toBeTruthy();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("shows an empty state when no ships are running", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, ships: [] }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );

    render(<RunningShips />);

    expect(await screen.findByText("No running ships.")).toBeTruthy();
  });
});
