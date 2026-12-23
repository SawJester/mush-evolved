// @vitest-environment jsdom
//
// The public profile page (#806): the name, the date and the games, and loading, failed and not found as different states.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../src/i18n/index.ts";
import { MeProvider } from "../../src/account/api.ts";
import ProfilePage from "../../src/profile/ProfilePage.tsx";
import { ToastProvider } from "../../src/Toasts.tsx";

const ID = "0123456789abcdef01234567";
const PROFILE = { publicId: ID, name: "Alice", createdAt: Date.UTC(2026, 10, 15, 12) };
const game = (id: string) => ({ id, language: "en", startedAt: 1, endedAt: 2, cycles: 12, cyclesPerDay: 8, winner: "humans", ending: "sol", singlePlayer: false, crew: [] });
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Renders the page with these answers to its two routes, signed out. */
function renderPage(profile: () => Response | Promise<Response>, games: (url: URL) => Response = () => answer({ games: [], next: null })) {
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
      if (url.pathname === "/api/me") return answer({ status: "signed_out", singlePlayer: false });
      return url.pathname.endsWith("/games") ? games(url) : profile();
    }),
  );
  render(
    <MemoryRouter initialEntries={[`/players/${ID}`]}>
      <ToastProvider>
        <MeProvider>
          <Routes>
            <Route path="/players/:publicId" element={<ProfilePage />} />
          </Routes>
        </MeProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ProfilePage (#806)", () => {
  it("shows the name, the date and the games, each linking to its page, a page at a time", async () => {
    renderPage(
      () => answer(PROFILE),
      (url) => (url.searchParams.get("before") === "2:new" ? answer({ games: [game("old")], next: null }) : answer({ games: [game("new")], next: "2:new" })),
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Alice" })).toBeTruthy();
    expect(screen.getByText("Account created on November 15, 2026")).toBeTruthy();
    const links = async () => (await screen.findAllByRole("link")).map((a) => a.getAttribute("href"));
    await screen.findByRole("article");
    expect(await links()).toContain("/games/new");
    fireEvent.click(screen.getByRole("button", { name: "Older games" }));
    await screen.findByRole("article");
    expect(await links()).toContain("/games/old");
  });

  it("says when there are no finished games", async () => {
    renderPage(() => answer(PROFILE));
    expect(await screen.findByText("No finished games.")).toBeTruthy();
  });

  it("shows loading without a guess", () => {
    renderPage(() => new Promise<Response>(() => {}));
    expect(screen.getByText("Loading profile…")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows not found for a 404", async () => {
    renderPage(() => answer({ error: "not_found" }, 404));
    expect((await screen.findByRole("alert")).textContent).toBe("There is no player at this address.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("offers a retry after a failure", async () => {
    let failing = true;
    renderPage(() => (failing ? answer({}, 500) : answer(PROFILE)));
    const retry = await screen.findByRole("button", { name: "Try again" });
    failing = false;
    fireEvent.click(retry);
    expect(await screen.findByRole("heading", { level: 1, name: "Alice" })).toBeTruthy();
  });

  it("hides a name that fails moderation", async () => {
    renderPage(() => answer({ ...PROFILE, name: null }));
    expect(await screen.findByRole("heading", { level: 1, name: "Name hidden" })).toBeTruthy();
  });
});
