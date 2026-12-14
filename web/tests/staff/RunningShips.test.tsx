// @vitest-environment jsdom
//
// Staff running & retired ships section (#433, #353): language filter default + "Show all languages" toggle (#302),
// boarding vs in-progress status, seats, players aboard, admin-only Retire ship control, and moderator-visible
// retired ships list with replay links.

import type { FinishedGame, StaffRunningShip } from "@mush2/shared";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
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

const RETIRED_GAME: FinishedGame = {
  id: "ship-retired-1",
  language: "en",
  endedAt: Date.UTC(2026, 11, 6, 15, 30),
  cycles: 4,
  winner: null,
  ending: "retired",
  crew: [],
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const urlOf = (input: RequestInfo | URL) =>
  new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url, "https://mush.test");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("RunningShips (#433, #353)", () => {
  it("defaults to the moderator's UI language and toggles to all languages", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = urlOf(input);
      if (url.pathname === "/api/staff/ships/retired") {
        return jsonResponse({ ok: true, games: [], next: null });
      }
      const lang = url.searchParams.get("language");
      const ships = lang === "en" ? [EN_SHIP] : [EN_SHIP, FR_SHIP];
      return jsonResponse({ ok: true, ships, deployment: "test" });
    });

    render(
      <MemoryRouter>
        <RunningShips />
      </MemoryRouter>,
    );

    expect(await screen.findByText("ship-en-1")).toBeTruthy();
    expect(screen.getByText("Boarding")).toBeTruthy();
    expect(screen.getByText("2 / 16 aboard")).toBeTruthy();
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
    expect(screen.queryByText("ship-fr-1")).toBeNull();
    const runningCalls = () => fetchMock.mock.calls.filter(([i]) => urlOf(i).pathname === "/api/staff/ships").length;
    expect(runningCalls()).toBe(1);

    fireEvent.click(screen.getByLabelText("Show all languages"));

    expect(await screen.findByText("ship-fr-1")).toBeTruthy();
    expect(screen.getByText("In progress")).toBeTruthy();
    expect(screen.getByText("Camille")).toBeTruthy();
    await waitFor(() => expect(runningCalls()).toBe(2));
  });

  it("shows an empty state when no ships are running or retired", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = urlOf(input);
      if (url.pathname === "/api/staff/ships/retired") {
        return jsonResponse({ ok: true, games: [], next: null });
      }
      return jsonResponse({ ok: true, deployment: "test", ships: [] });
    });

    render(
      <MemoryRouter>
        <RunningShips />
      </MemoryRouter>,
    );

    expect(await screen.findByText("No running ships.")).toBeTruthy();
    expect(await screen.findByText("No retired ships.")).toBeTruthy();
  });

  it("shows retired ships with replay links to moderators and hides the Retire button", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = urlOf(input);
      if (url.pathname === "/api/staff/ships/retired") {
        return jsonResponse({ ok: true, games: [RETIRED_GAME], next: null });
      }
      return jsonResponse({ ok: true, deployment: "test", ships: [EN_SHIP] });
    });

    render(
      <MemoryRouter>
        <RunningShips canRetire={false} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("ship-en-1")).toBeTruthy();
    expect(await screen.findByText("ship-retired-1")).toBeTruthy();
    expect(screen.getByText("4 cycles")).toBeTruthy();
    const replayLink = screen.getByRole("link", { name: "Watch the replay" });
    expect(replayLink.getAttribute("href")).toBe("/replay/ship-retired-1");
    expect(screen.queryByRole("button", { name: "Retire ship" })).toBeNull();
  });

  it("lets admins retire a ship with a required reason and the deployment's name typed out, and refreshes both lists", async () => {
    let running: StaffRunningShip[] = [EN_SHIP];
    let retired: FinishedGame[] = [];
    let postedBody: unknown = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = urlOf(input);
      if (url.pathname === "/api/staff/ships/retire") {
        postedBody = JSON.parse(String(init?.body ?? "{}"));
        running = [];
        retired = [RETIRED_GAME];
        return jsonResponse({ ok: true });
      }
      if (url.pathname === "/api/staff/ships/retired") {
        return jsonResponse({ ok: true, games: retired, next: null });
      }
      return jsonResponse({ ok: true, deployment: "test", ships: running });
    });

    render(
      <MemoryRouter>
        <RunningShips canRetire />
      </MemoryRouter>,
    );

    expect(await screen.findByText("ship-en-1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retire ship" }));

    const confirmButton = screen.getByRole("button", { name: "Confirm retirement" }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(true);

    const reasonInput = screen.getByLabelText("Reason");
    fireEvent.change(reasonInput, { target: { value: "   " } });
    expect(confirmButton.disabled).toBe(true);

    fireEvent.change(reasonInput, { target: { value: "Stuck room" } });
    expect(confirmButton.disabled).toBe(true);

    // The deployment's name, exactly.
    const deploymentInput = screen.getByLabelText("Type test to confirm");
    fireEvent.change(deploymentInput, { target: { value: "staging" } });
    expect(confirmButton.disabled).toBe(true);
    fireEvent.change(deploymentInput, { target: { value: "Test" } });
    expect(confirmButton.disabled).toBe(true);
    fireEvent.change(deploymentInput, { target: { value: "test" } });
    expect(confirmButton.disabled).toBe(false);

    fireEvent.click(confirmButton);

    expect((await screen.findByRole("status")).textContent).toBe("Ship ship-en-1 was retired.");
    expect(postedBody).toEqual({ roomId: "ship-en-1", reason: "Stuck room", deployment: "test" });
    expect(await screen.findByText("No running ships.")).toBeTruthy();
    expect(await screen.findByText("ship-retired-1")).toBeTruthy();
  });

  it.each([
    { label: "not_found", status: 400, body: { ok: false, reason: "not_found" }, expected: "That ship is no longer running." },
    { label: "failed", status: 500, body: { ok: false, reason: "failed" }, expected: "The ship couldn't be retired. Try again." },
    { label: "429", status: 429, body: { ok: false, reason: "rate_limited" }, expected: "Too many requests. Wait a moment and try again." },
  ])("shows an error notice on $label without losing the list", async ({ status, body, expected }) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = urlOf(input);
      if (url.pathname === "/api/staff/ships/retire") {
        return jsonResponse(body, status);
      }
      if (url.pathname === "/api/staff/ships/retired") {
        return jsonResponse({ ok: true, games: [RETIRED_GAME], next: null });
      }
      return jsonResponse({ ok: true, deployment: "test", ships: [EN_SHIP] });
    });

    render(
      <MemoryRouter>
        <RunningShips canRetire />
      </MemoryRouter>,
    );

    expect(await screen.findByText("ship-en-1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retire ship" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Stuck room" } });
    fireEvent.change(screen.getByLabelText("Type test to confirm"), { target: { value: "test" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm retirement" }));

    expect((await screen.findByRole("alert")).textContent).toBe(expected);
    expect(screen.getByText("ship-en-1")).toBeTruthy();
    expect(screen.getByText("ship-retired-1")).toBeTruthy();
  });

  it("asks a second time, naming the cost, before retiring a ship this build can't load", async () => {
    const posted: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = urlOf(input);
      if (url.pathname === "/api/staff/ships/retire") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { unreadable?: true };
        posted.push(body);
        return body.unreadable ? jsonResponse({ ok: true, withoutReplay: true }) : jsonResponse({ ok: false, reason: "unreadable" }, 400);
      }
      if (url.pathname === "/api/staff/ships/retired") {
        return jsonResponse({ ok: true, games: [], next: null });
      }
      return jsonResponse({ ok: true, deployment: "test", ships: [EN_SHIP] });
    });

    render(
      <MemoryRouter>
        <RunningShips canRetire />
      </MemoryRouter>,
    );

    expect(await screen.findByText("ship-en-1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retire ship" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Stuck room" } });
    fireEvent.change(screen.getByLabelText("Type test to confirm"), { target: { value: "test" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm retirement" }));

    // The second step: the cost named, the typed fields locked, a different button.
    expect((await screen.findByRole("alert")).textContent).toContain("no replay");
    expect((screen.getByLabelText("Reason") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Type test to confirm") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Retire without a replay" }));

    expect((await screen.findByRole("status")).textContent).toBe("Ship ship-en-1 was retired without a replay.");
    expect(posted).toEqual([
      { roomId: "ship-en-1", reason: "Stuck room", deployment: "test" },
      { roomId: "ship-en-1", reason: "Stuck room", deployment: "test", unreadable: true },
    ]);
  });

  it("drops the second step on Cancel, so the next attempt asks the server again", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = urlOf(input);
      if (url.pathname === "/api/staff/ships/retire") return jsonResponse({ ok: false, reason: "unreadable" }, 400);
      if (url.pathname === "/api/staff/ships/retired") return jsonResponse({ ok: true, games: [], next: null });
      return jsonResponse({ ok: true, deployment: "test", ships: [EN_SHIP] });
    });

    render(
      <MemoryRouter>
        <RunningShips canRetire />
      </MemoryRouter>,
    );

    expect(await screen.findByText("ship-en-1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retire ship" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Stuck room" } });
    fireEvent.change(screen.getByLabelText("Type test to confirm"), { target: { value: "test" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm retirement" }));
    expect(await screen.findByRole("button", { name: "Retire without a replay" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Retire ship" }));
    expect(screen.getByRole("button", { name: "Confirm retirement" })).toBeTruthy();
    expect((screen.getByLabelText("Type test to confirm") as HTMLInputElement).value).toBe("");
  });

  it("paginates retired ships with Older and Newer buttons", async () => {
    const olderGame: FinishedGame = { ...RETIRED_GAME, id: "ship-retired-0", endedAt: Date.UTC(2026, 11, 5, 12, 0) };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = urlOf(input);
      if (url.pathname === "/api/staff/ships/retired") {
        const before = url.searchParams.get("before");
        if (before === "cursor-1") {
          return jsonResponse({ ok: true, games: [olderGame], next: null });
        }
        return jsonResponse({ ok: true, games: [RETIRED_GAME], next: "cursor-1" });
      }
      return jsonResponse({ ok: true, deployment: "test", ships: [] });
    });

    render(
      <MemoryRouter>
        <RunningShips />
      </MemoryRouter>,
    );

    expect(await screen.findByText("ship-retired-1")).toBeTruthy();
    const newerButton = screen.getByRole("button", { name: "Newer" }) as HTMLButtonElement;
    const olderButton = screen.getByRole("button", { name: "Older" }) as HTMLButtonElement;
    expect(newerButton.disabled).toBe(true);
    expect(olderButton.disabled).toBe(false);

    fireEvent.click(olderButton);
    expect(await screen.findByText("ship-retired-0")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Newer" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Older" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Newer" }));
    expect(await screen.findByText("ship-retired-1")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Newer" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
