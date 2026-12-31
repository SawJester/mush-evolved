// @vitest-environment jsdom
//
// Disqualifications (#663): the end screen's staff action, and the staff game page.

import type { StaffDisqualification, StaffGameRecord, StaffRole } from "@mush2/shared";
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
import { DisqualifyGame, LiveDisqualifyGame } from "../../src/staff/DisqualifyGame.tsx";
import { StaffGame } from "../../src/staff/StaffGame.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const me = (staffRoles: StaffRole[]) => ({
  status: "signed_in",
  account: { id: "me", publicId: "x", displayName: "Me", providers: [], renameAllowedAt: null, aboard: false, staffRoles, unreadNotifications: 0, doubleMushOdds: false, standing: { siteBan: null, gameBan: null, pendingWarnings: [] } },
  singlePlayer: false,
});

/** Answers `/api/me` for `roles` and everything else with `answer`; returns the bodies posted. */
function serve(roles: StaffRole[], answer: (path: string, isPost: boolean) => Response) {
  const posted: { path: string; body: unknown }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : String(input), "https://mush.test").pathname;
    if (path === "/api/me") return json(me(roles));
    const isPost = init?.method === "POST";
    if (isPost) posted.push({ path, body: JSON.parse(String(init!.body)) });
    return answer(path, isPost);
  });
  return posted;
}

describe("DisqualifyGame", () => {
  const show = () =>
    render(
      <MeProvider>
        <DisqualifyGame roomId="room-1" />
        <p>loaded</p>
      </MeProvider>,
    );

  it("shows nothing to a player who isn't staff", async () => {
    serve([], () => json({}));
    show();
    await screen.findByText("loaded");
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("asks for the rule and reason, then says the game is disqualified", async () => {
    const posted = serve(["moderator"], () => json({ ok: true, ids: [1] }));
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Disqualify this game" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.selectOptions(within(dialog).getByLabelText("Rule"), "2.1");
    await userEvent.type(within(dialog).getByRole("textbox"), "Ruined");
    await userEvent.click(within(dialog).getByRole("button", { name: "Disqualify" }));
    expect(await screen.findByText("This game is disqualified.")).toBeTruthy();
    expect(posted).toEqual([{ path: "/api/staff/disqualifications", body: { roomId: "room-1", ruleCode: "2.1", reason: "Ruined" } }]);
  });

  it("keeps the dialog open with the reason when refused", async () => {
    serve(["moderator"], () => json({ ok: false, reason: "already_disqualified" }, 409));
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Disqualify this game" }));
    await userEvent.click(await screen.findByRole("button", { name: "Disqualify" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/already disqualified/);
  });
});

describe("LiveDisqualifyGame", () => {
  const show = () =>
    render(
      <MeProvider>
        <LiveDisqualifyGame roomId="room-1" />
      </MeProvider>,
    );

  it("doesn't offer it again when the end screen is closed and reopened", async () => {
    let disqualified = false;
    serve(["moderator"], (_path, isPost) => {
      if (isPost) disqualified = true;
      return json(isPost ? { ok: true, ids: [1] } : { disqualified });
    });
    const { unmount } = show();
    await userEvent.click(await screen.findByRole("button", { name: "Disqualify this game" }));
    await userEvent.click(await screen.findByRole("button", { name: "Disqualify" }));
    expect(await screen.findByText("This game is disqualified.")).toBeTruthy();
    unmount();
    show();
    expect(await screen.findByText("This game is disqualified.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Disqualify this game" })).toBeNull();
  });

  it("offers it for a game that isn't listed yet", async () => {
    serve(["moderator"], () => json({ error: "not_found" }, 404));
    show();
    expect(await screen.findByRole("button", { name: "Disqualify this game" })).toBeTruthy();
  });

  it("asks nothing about the game for a player who isn't staff", async () => {
    const asked: string[] = [];
    serve([], (path) => {
      asked.push(path);
      return json({ disqualified: true });
    });
    show();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(asked).toEqual([]);
    expect(screen.queryByText("This game is disqualified.")).toBeNull();
  });
});

describe("StaffGame", () => {
  const row = (over: Partial<StaffDisqualification>): StaffDisqualification => ({
    id: 1, roomId: "room-1", seat: "p1", accountId: "bea", sanctionId: null, ruleCode: null, reason: null, issuedBy: "mod", issuedAt: 1, reversedAt: null, reversedBy: null, reverseReason: null, ...over,
  });
  const GAME: StaffGameRecord = {
    roomId: "room-1",
    endedAt: 1,
    retired: false,
    players: [
      { seat: "p0", accountId: "alice", character: "jin_su", outranked: false },
      { seat: "p1", accountId: "bea", character: "frieda", outranked: false },
      { seat: "p2", accountId: "admin", character: "kuanti", outranked: true },
    ],
    disqualifications: [row({}), row({ id: 2, seat: "p2", accountId: "admin" })],
    sanctions: [{ sanctionId: 7, accountId: "alice", kind: "warning", issuedAt: 1 }],
    names: { alice: "Alice", bea: "Bea", admin: "Ada", mod: "Mo" },
  };
  const show = () =>
    render(
      <MemoryRouter initialEntries={["/staff/games/room-1"]}>
        <Routes>
          <Route path="/staff/games/:id?" element={<StaffGame canViewPlayers />} />
        </Routes>
      </MemoryRouter>,
    );

  it("disqualifies the chosen players, linked to their sanction", async () => {
    const posted = serve([], (_path, isPost) => json(isPost ? { ok: true, ids: [3] } : { ok: true, game: GAME }));
    show();
    const players = await screen.findByRole("radio", { name: "Chosen players" });
    // Nothing is chosen at first, so nothing can be disqualified yet.
    expect((screen.getByRole("radio", { name: "The whole game" }) as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByRole("button", { name: "Disqualify" })).toBeNull();
    await userEvent.click(players);
    const submit = screen.getByRole("button", { name: "Disqualify" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    expect((screen.getByRole("checkbox", { name: /Bea/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("checkbox", { name: /Ada/ }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByLabelText(/Linked sanction/)).toBeNull();
    await userEvent.click(screen.getByRole("checkbox", { name: /Alice/ }));
    await userEvent.selectOptions(screen.getByLabelText(/Linked sanction/), "7");
    await userEvent.click(submit);
    expect(await screen.findByText("The disqualification was recorded.")).toBeTruthy();
    expect(posted[0]!.body).toEqual({ roomId: "room-1", seats: ["p0"], sanctionId: 7 });
  });

  it("reverses only the ones the reader outranks", async () => {
    const posted = serve([], (_path, isPost) => json(isPost ? { ok: true } : { ok: true, game: GAME }));
    show();
    const [first, ...others] = await screen.findAllByRole("button", { name: "Reverse" });
    expect(others).toEqual([]);
    await userEvent.click(first!);
    await userEvent.type(screen.getByLabelText("Reason (optional)"), "mistake");
    await userEvent.click(screen.getByRole("button", { name: "Reverse" }));
    expect(await screen.findByText("The disqualification was reversed.")).toBeTruthy();
    expect(posted).toEqual([{ path: "/api/staff/disqualifications/1/reverse", body: { reason: "mistake" } }]);
  });

  it("offers no reversal of a retired ship's own disqualification, only of its players'", async () => {
    const whole = row({ id: 3, seat: null, accountId: null });
    serve([], () => json({ ok: true, game: { ...GAME, retired: true, disqualifications: [whole, row({})] } }));
    show();
    expect(await screen.findByText(/Staff retired this ship/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Reverse" })).toHaveLength(1);
  });

  it("says when there is no such finished game", async () => {
    serve([], () => json({ ok: false, reason: "not_found" }, 404));
    show();
    expect((await screen.findByRole("alert")).textContent).toMatch(/No finished multiplayer game/);
  });
});
