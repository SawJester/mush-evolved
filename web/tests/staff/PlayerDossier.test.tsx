// @vitest-environment jsdom
//
// Staff player record (#660): a late answer for the previous player never replaces the current one.

import type { StaffPlayerRecord } from "@mush2/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../src/i18n/index.ts";
import { PlayerDossier } from "../../src/staff/PlayerDossier.tsx";

const record = (accountId: string, displayName: string): StaffPlayerRecord => ({
  accountId,
  displayName,
  createdAt: Date.UTC(2026, 11, 1),
  staffRoles: [],
  nameHistory: [],
  activeShip: null,
  reports: [],
  names: {},
  sanctions: [],
  appeals: [],
  disqualifications: [],
  standing: { status: "ok", siteBan: null, gameBan: null, unacknowledgedWarning: null },
  suggestion: { kind: "warning" },
  inactivityGames: 0,
});

const jsonResponse = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

const urlOf = (input: RequestInfo | URL) =>
  new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url, "https://mush.test");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PlayerDossier (#660)", () => {
  it("keeps the newer player when the previous player's answer arrives late", async () => {
    let answerFirst: (r: Response) => void = () => {};
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = urlOf(input).pathname;
      if (path === "/api/staff/players/first") return new Promise<Response>((resolve) => (answerFirst = resolve));
      return Promise.resolve(jsonResponse({ ok: true, player: record("second", "Second") }));
    });
    render(
      <MemoryRouter initialEntries={["/staff/players/first"]}>
        <Link to="/staff/players/second">next</Link>
        <Routes>
          <Route path="/staff/players/:id" element={<PlayerDossier roles={["moderator"]} myId="me" canSanction={false} />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("next"));
    expect(await screen.findByRole("heading", { name: "Second" })).toBeTruthy();
    await act(async () => answerFirst(jsonResponse({ ok: true, player: record("first", "First") })));
    expect(screen.queryByRole("heading", { name: "First" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Second" })).toBeTruthy();
  });
});
