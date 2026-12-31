// @vitest-environment jsdom
//
// A finished game's page (#792): the ended post-game page for anyone, with no viewer seat; the Voyages card fallback
// when the end can't be read; not found; and the Voyages card's verdict linking here.

import type { CrewReveal, FinishedGame, FinishedGameEnd, StaffRole } from "@mush2/shared";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  window.matchMedia = ((query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList) as typeof window.matchMedia;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { MeProvider } from "../../src/account/api.ts";
import FinishedGamePage from "../../src/games/FinishedGamePage.tsx";
import { GameCard } from "../../src/games/GamesPage.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const GAME: FinishedGame = {
  id: "room-792",
  language: "en",
  endedAt: Date.UTC(2026, 11, 20, 14),
  cycles: 12,
  cyclesPerDay: 8,
  winner: "humans",
  ending: "sol",
  crew: [],
  singlePlayer: false,
  disqualified: false,
};

const member = (i: number, over: Partial<CrewReveal> = {}): CrewReveal => ({
  id: `p${i}`,
  name: `Player${i}`,
  isBot: false,
  character: (["jin_su", "frieda", "kuanti"] as const)[i]!,
  role: i === 1 ? "mush" : "human",
  alive: i !== 2,
  glory: { score: (i + 1) * 10, byCause: {} },
  stats: { actions: i + 1 },
  skills: [],
  titles: [],
  ...over,
});

const END: FinishedGameEnd = {
  winner: "humans",
  ending: "sol",
  cycle: 12,
  cyclesPerDay: 8,
  crew: [member(0), member(1), member(2, { isBot: true })],
  shipStats: {},
  finalTrackers: { research: {}, projects: {}, discardedProjects: [], plants: [], pilgred: 40, planets: [] },
  rebels: {},
  humansLeft: null,
  postGame: { p0: { commentary: "Great teamwork on day 2!", upvotes: 3 }, p1: { commentary: null, upvotes: 0 } },
  singlePlayer: false,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const signedIn = (staffRoles: StaffRole[]) => ({
  status: "signed_in",
  account: {
    id: "me",
    publicId: "x",
    displayName: "Me",
    providers: [],
    renameAllowedAt: null,
    aboard: false,
    staffRoles,
    unreadNotifications: 0,
    doubleMushOdds: false,
    standing: { siteBan: null, gameBan: null, pendingWarnings: [] },
  },
  singlePlayer: false,
});

function serve(end: Response, game: FinishedGame = GAME, me: Response = json({ status: "signed_out" }, 401)) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url, "https://mush.test").pathname;
    if (path === "/api/games/room-792/end") return end.clone();
    if (path === "/api/games/room-792") return json(game);
    return me.clone();
  });
}

function renderPage() {
  render(
    <MeProvider>
      <MemoryRouter initialEntries={["/games/room-792"]}>
        <Routes>
          <Route path="/games/:id" element={<FinishedGamePage />} />
        </Routes>
      </MemoryRouter>
    </MeProvider>,
  );
}

describe("FinishedGamePage (#792)", () => {
  it("shows the verdict, crew, commentary and upvote totals, with no viewer seat and the replay and Voyages links", async () => {
    serve(json(END));
    renderPage();
    expect(await screen.findByRole("heading", { level: 2, name: /reached sol/i })).toBeTruthy();
    const crew = screen.getByRole("list", { name: "Crew" });
    expect(within(crew).getAllByRole("listitem").filter((li) => li.classList.contains("end-row"))).toHaveLength(3);
    expect(screen.getByText("Great teamwork on day 2!")).toBeTruthy();
    expect(screen.getByText("3 upvotes")).toBeTruthy();
    // No "you", no form, no upvote toggles, no report button, no ×.
    expect(screen.queryByText("You")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /upvote/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /report/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(screen.getByRole("link", { name: "Replay" }).getAttribute("href")).toBe("/replay/room-792");
    // The page heading is plain Voyages, not the game's date.
    expect(screen.getByRole("heading", { level: 1, name: "Voyages" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to finished games" }).getAttribute("href")).toBe("/games");
  });

  it("opens Stats on the first seat and the trackers from the final data", async () => {
    serve(json(END));
    renderPage();
    await screen.findByRole("heading", { level: 2 });
    await userEvent.click(screen.getByRole("tab", { name: "Stats" }));
    expect(document.querySelector(".end-stats-seat.you")).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: "PILGRED repair" }));
    expect(screen.getByText("40%")).toBeTruthy();
    expect(screen.getByText("Final report")).toBeTruthy();
  });

  it("shows the Voyages card with a notice when the end can't be read", async () => {
    serve(json({ error: "end_unreadable" }, 409));
    renderPage();
    expect(await screen.findByText(/end screen can't be shown/)).toBeTruthy();
    expect(screen.getByRole("article", { name: /game that ended/i })).toBeTruthy();
    // The card here doesn't link back to this page.
    expect(screen.queryByRole("link", { name: /reached sol/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Watch the replay" })).toBeTruthy();
  });

  it("offers Try again while the record isn't ready", async () => {
    serve(json({ error: "not_ready" }, 409));
    renderPage();
    expect(await screen.findByText(/isn't ready yet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("says not found for a 404 (no such game, running, or someone else's single player)", async () => {
    serve(json({ error: "not_found" }, 404));
    renderPage();
    expect(await screen.findByText(/no finished game to show here/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Watch the replay" })).toBeNull();
  });
});

describe("disqualifying from the page (#663)", () => {
  const button = () => screen.queryByRole("button", { name: "Disqualify this game" });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  it("offers it to staff on a multiplayer game that isn't disqualified yet", async () => {
    serve(json(END), GAME, json(signedIn(["moderator"])));
    renderPage();
    expect(await screen.findByRole("button", { name: "Disqualify this game" })).toBeTruthy();
    expect(screen.queryByText("Disqualified")).toBeNull();
  });

  it("shows the mark instead once it is", async () => {
    serve(json(END), { ...GAME, disqualified: true }, json(signedIn(["moderator"])));
    renderPage();
    expect(await screen.findByText("Disqualified")).toBeTruthy();
    await settle();
    expect(button()).toBeNull();
  });

  it("offers nothing to a player, or on a single-player game", async () => {
    serve(json(END), GAME, json(signedIn([])));
    renderPage();
    await screen.findByRole("list", { name: "Crew" });
    await settle();
    expect(button()).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    serve(json(END), { ...GAME, singlePlayer: true }, json(signedIn(["moderator"])));
    renderPage();
    await screen.findByRole("list", { name: "Crew" });
    await settle();
    expect(button()).toBeNull();
  });
});

describe("GameCard verdict link (#792)", () => {
  it("links the verdict to the game's page in the Voyages list only", () => {
    const { rerender } = render(
      <MemoryRouter>
        <ol>
          <GameCard game={GAME} replay />
        </ol>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /reached sol/i }).getAttribute("href")).toBe("/games/room-792");
    rerender(
      <MemoryRouter>
        <ol>
          <GameCard game={GAME} />
        </ol>
      </MemoryRouter>,
    );
    expect(screen.queryByRole("link", { name: /reached sol/i })).toBeNull();
  });
});
