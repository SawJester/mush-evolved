// @vitest-environment jsdom
//
// The staff reports queue (#961): a group's reports with the cited message marked, the replay links, and closing the
// reports on screen; and the reports the sanction form ticks.

import type { LinkableSanction, StaffPlayerRecord, StaffReportDetail, StaffReportGroup } from "@mush2/shared";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../src/i18n/index.ts";
import { PlayerDossier } from "../../src/staff/PlayerDossier.tsx";
import { ReportsQueue } from "../../src/staff/ReportsQueue.tsx";

const SENT_AT = Date.UTC(2026, 11, 1);

const report = (id: number, over: Partial<StaffReportDetail> = {}): StaffReportDetail => ({
  id,
  roomId: "ship-1",
  reporterId: "ann",
  targetKind: "player",
  reason: "spam",
  note: null,
  cycle: 5,
  status: "open",
  createdAt: SENT_AT,
  outcome: null,
  closedAt: null,
  closedBy: null,
  sanctions: [],
  channel: null,
  context: null,
  writing: null,
  ...over,
});

const cited = report(2, {
  targetKind: "message",
  channel: "mush",
  context: [
    { id: 1, channel: "global", seq: 0, from: "p2", character: "chun", at: SENT_AT, cycle: 5, text: "hello" },
    { id: 2, channel: "mush", seq: 0, from: "p1", at: SENT_AT, cycle: 5, text: "bad words", cited: true },
  ],
});

const group = (finished: boolean): StaffReportGroup => ({ roomId: "ship-1", accountId: "acc", count: 2, oldestAt: SENT_AT, newestAt: SENT_AT, finished });

const jsonResponse = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const urlOf = (input: RequestInfo | URL) => new URL(input instanceof Request ? input.url : String(input), "https://mush.test");

/** Answers the queue and its group; returns the URLs asked for and the posted bodies. */
function serve(finished = true, linkable: LinkableSanction[] = []) {
  const asked: string[] = [];
  const posted: unknown[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = urlOf(input);
    asked.push(url.pathname + url.search);
    if (init?.method === "POST") {
      posted.push(JSON.parse(String(init.body)));
      return jsonResponse({ ok: true, closed: 2 });
    }
    const names = { acc: "Alice", ann: "Ann" };
    if (url.pathname.endsWith("/group")) return jsonResponse({ ok: true, reports: [cited, report(1)], names, linkable });
    const groups = posted.length > 0 ? [] : [group(finished)];
    return jsonResponse({ ok: true, groups, names, next: null });
  });
  return { asked, posted };
}

function Address() {
  const { pathname, search, hash } = useLocation();
  return <span data-testid="address">{pathname + search + hash}</span>;
}

const open = () =>
  render(
    <MemoryRouter initialEntries={["/staff/reports"]}>
      <ReportsQueue canClose canSanction canViewPlayers />
      <Address />
    </MemoryRouter>,
  );
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ReportsQueue (#961)", () => {
  it("shows a group's reports with the cited message marked, and links to the record and the replay's cycle", async () => {
    serve();
    open();
    expect((await screen.findByRole("link", { name: "Alice" })).getAttribute("href")).toBe("/staff/players/acc?game=ship-1");
    click("Show the reports");
    const message = (await screen.findByText("bad words")).closest("li")!;
    expect(within(message).getByText("Reported message")).toBeTruthy();
    expect(within(message).getByText(/Mush channel/)).toBeTruthy();
    expect(within(screen.getByText("hello").closest("li")!).queryByText("Reported message")).toBeNull();
    expect(screen.getAllByRole("link", { name: "Watch the replay at this cycle" })[0]!.getAttribute("href")).toBe("/replay/ship-1?cycle=5");
  });

  it("shows a reported joke's or post-it's text, which it is, and when it was written (#978)", async () => {
    const writing = (text: string) => ({ text, at: SENT_AT });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const names = { acc: "Alice", ann: "Ann" };
      if (!urlOf(input).pathname.endsWith("/group")) return jsonResponse({ ok: true, groups: [group(false)], names, next: null });
      const reports = [report(3, { targetKind: "joke", writing: writing("bad joke") }), report(4, { targetKind: "post_it", writing: writing("bad note") })];
      return jsonResponse({ ok: true, reports, names, linkable: [] });
    });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Show the reports" }));
    const joke = (await screen.findByText("bad joke")).parentElement!;
    expect(within(joke).getByText("Reported joke")).toBeTruthy();
    expect(within(joke).getByText(/^Written /)).toBeTruthy();
    expect(within(screen.getByText("bad note").parentElement!).getByText("Reported post-it")).toBeTruthy();
  });

  it("has no replay link while the game runs", async () => {
    serve(false);
    open();
    await screen.findByRole("link", { name: "Alice" });
    click("Show the reports");
    await screen.findByText("bad words");
    expect(screen.queryByRole("link", { name: /replay/ })).toBeNull();
  });

  it("goes to the player's sanction form for this game", async () => {
    serve();
    open();
    await screen.findByRole("link", { name: "Alice" });
    click("Show the reports");
    await screen.findByText("bad words");
    expect(screen.queryByRole("button", { name: "Link to a sanction" })).toBeNull();
    click("Sanction");
    expect(screen.getByTestId("address").textContent).toBe("/staff/players/acc?game=ship-1#sanction");
  });

  it("links the reports on screen to the sanction chosen", async () => {
    const { posted } = serve(true, [
      { sanctionId: 9, kind: "game_ban", issuedAt: SENT_AT },
      { sanctionId: 7, kind: "warning", issuedAt: SENT_AT },
    ]);
    open();
    await screen.findByRole("link", { name: "Alice" });
    click("Show the reports");
    await screen.findByText("bad words");
    click("Link to a sanction");
    fireEvent.change(screen.getByRole("combobox", { name: "Sanction" }), { target: { value: "7" } });
    click("Link to a sanction");
    await waitFor(() => expect(posted).toEqual([{ roomId: "ship-1", accountId: "acc", reportIds: [2, 1], sanctionId: 7 }]));
  });

  it("dismisses the reports on screen after a confirmation", async () => {
    const { posted } = serve();
    open();
    await screen.findByRole("link", { name: "Alice" });
    click("Show the reports");
    await screen.findByText("bad words");
    click("Dismiss");
    expect(posted).toEqual([]);
    click("Dismiss");
    await waitFor(() => expect(posted).toEqual([{ roomId: "ship-1", accountId: "acc", reportIds: [2, 1], sanctionId: null }]));
    expect((await screen.findByRole("status")).textContent).toBe("2 reports were closed.");
    expect(await screen.findByText("No open reports.")).toBeTruthy();
  });

  it("asks for the chosen sort", async () => {
    const { asked } = serve();
    open();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "most" } });
    await waitFor(() => expect(asked.at(-1)).toBe("/api/staff/reports?show=open&sort=most"));
  });
});

describe("the sanction form's reports (#961)", () => {
  const upheld = report(3, { status: "closed", outcome: "upheld", closedAt: SENT_AT, closedBy: "mod" });
  const dismissed = report(4, { status: "closed", outcome: "dismissed", closedAt: SENT_AT, closedBy: "mod" });
  const player: StaffPlayerRecord = {
    accountId: "acc",
    displayName: "Alice",
    createdAt: SENT_AT,
    staffRoles: [],
    nameHistory: [],
    activeShip: null,
    reports: [report(1), report(2, { roomId: "ship-2" }), upheld, dismissed],
    names: { ann: "Ann", mod: "Mo" },
    sanctions: [],
    appeals: [],
    disqualifications: [],
    standing: { status: "ok", siteBan: null, gameBan: null, unacknowledgedWarning: null },
    suggestion: { kind: "warning" },
    inactivityGames: 0,
  };

  it("starts at the form when opened by the queue's Sanction button", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse({ ok: true, player }));
    render(
      <MemoryRouter initialEntries={["/staff/players/acc?game=ship-1#sanction"]}>
        <Routes>
          <Route path="/staff/players/:id" element={<PlayerDossier roles={["moderator"]} myId="me" canSanction />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole("group", { name: "Reports this sanction answers" });
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("ticks the open reports of the sanction's game, offers upheld ones unticked, and sends the ticked ones", async () => {
    let posted: any = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      if (init?.method !== "POST") return jsonResponse({ ok: true, player });
      posted = JSON.parse(String(init.body));
      return jsonResponse({ ok: false, reason: "invalid" });
    });
    render(
      <MemoryRouter initialEntries={["/staff/players/acc?game=ship-1"]}>
        <Routes>
          <Route path="/staff/players/:id" element={<PlayerDossier roles={["moderator"]} myId="me" canSanction />} />
        </Routes>
      </MemoryRouter>,
    );
    const form = await screen.findByRole("group", { name: "Reports this sanction answers" });
    const boxes = within(form).getAllByRole<HTMLInputElement>("checkbox");
    const ticked = () => boxes.map((b) => b.checked);
    expect(ticked()).toEqual([true, false, false]);
    fireEvent.change(screen.getByRole("textbox", { name: /Game/i }), { target: { value: "ship-2" } });
    expect(ticked()).toEqual([false, true, false]);
    fireEvent.click(boxes[2]!);
    fireEvent.click(screen.getByRole("button", { name: "Issue" }));
    await waitFor(() => expect(posted).toMatchObject({ roomId: "ship-2", reportIds: [2, 3] }));
  });
});
