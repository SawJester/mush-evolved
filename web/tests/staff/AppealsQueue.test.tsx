// @vitest-environment jsdom
//
// The staff appeals queue (#662): a blocked reader's controls are disabled with the reason; others resolve with a note.

import type { StaffAppealEntry } from "@mush2/shared";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../src/i18n/index.ts";
import { AppealsQueue } from "../../src/staff/AppealsQueue.tsx";

const SENT_AT = Date.UTC(2026, 11, 1);

const entry = (blocked: StaffAppealEntry["blocked"], activeDisqualifications = 0): StaffAppealEntry => ({
  id: 7,
  sanctionId: 3,
  accountId: "acc",
  message: "It wasn't me",
  status: "open",
  createdAt: SENT_AT,
  resolvedBy: null,
  resolvedAt: null,
  resolutionNote: null,
  activeDisqualifications,
  blocked,
  sanction: {
    id: 3,
    kind: "warning",
    ruleCode: "people",
    reason: null,
    issuedAt: SENT_AT,
    expiresAt: null,
    acknowledgedAt: null,
    revokedAt: null,
    resetName: null,
    kicked: false,
    accountId: "acc",
    staffNote: null,
    roomId: "ship-1",
    kickedRoomId: null,
    issuedBy: "mod",
    revokedBy: null,
    revokeReason: null,
    revokedViaAppealId: null,
    forgiven: false,
  },
});

const jsonResponse = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

/** Answers the queue with `appeal` and any POST with a rejection; returns the posted bodies. */
function serve(appeal: StaffAppealEntry): unknown[] {
  const posted: unknown[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
    if (init?.method !== "POST") return jsonResponse({ ok: true, appeals: [appeal], names: { acc: "Alice", mod: "Bob" }, next: null });
    posted.push(JSON.parse(String(init.body)));
    return jsonResponse({ ok: true, status: "accepted" });
  });
  return posted;
}

const open = () =>
  render(
    <MemoryRouter initialEntries={["/staff/appeals"]}>
      <AppealsQueue canResolve />
    </MemoryRouter>,
  );

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AppealsQueue (#662)", () => {
  it("disables Accept and Reject, with the reason, for whoever issued the sanction", async () => {
    serve(entry("not_independent"));
    open();
    expect((await screen.findByRole("link", { name: "Alice" })).getAttribute("href")).toBe("/staff/players/acc");
    expect(button("Accept").disabled).toBe(true);
    expect(button("Reject").disabled).toBe(true);
    expect(screen.getByText(/another moderator must answer/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /replay/i }).getAttribute("href")).toBe("/replay/ship-1");
  });

  it("accepts with a note, reversing linked disqualifications unless unticked", async () => {
    const posted = serve(entry(null, 1));
    open();
    await screen.findByText("It wasn't me");
    fireEvent.click(button("Accept"));
    const reverse = screen.getByRole<HTMLInputElement>("checkbox");
    expect(reverse.checked).toBe(true);
    fireEvent.click(reverse);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " Sorry " } });
    fireEvent.click(button("Accept"));
    await waitFor(() => expect(posted).toEqual([{ decision: "accept", note: "Sorry", reverseDisqualifications: false }]));
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it("says why resolving failed inside the appeal's card", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      if (init?.method === "POST") return jsonResponse({ ok: false, reason: "outranked" });
      return jsonResponse({ ok: true, appeals: [entry(null)], names: {}, next: null });
    });
    open();
    await screen.findByText("It wasn't me");
    fireEvent.click(button("Reject"));
    fireEvent.click(button("Reject"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/lower rank/);
    expect(alert.closest(".staff-card")).toBeTruthy();
  });

  it("goes back a page when the last appeal of a later page is resolved", async () => {
    const first = { ...entry(null), id: 1, message: "On page one" };
    const last = { ...entry(null), id: 2, message: "On page two" };
    let isResolved = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (init?.method === "POST") {
        isResolved = true;
        return jsonResponse({ ok: true, status: "rejected" });
      }
      const url = input instanceof Request ? input.url : String(input);
      const isLaterPage = url.includes("cursor=1");
      if (!isLaterPage) return jsonResponse({ ok: true, appeals: [first], names: {}, next: isResolved ? null : 1 });
      return jsonResponse({ ok: true, appeals: isResolved ? [] : [last], names: {}, next: null });
    });
    open();
    await screen.findByText("On page one");
    fireEvent.click(button("Next"));
    await screen.findByText("On page two");
    fireEvent.click(button("Reject"));
    fireEvent.click(button("Reject"));
    expect(await screen.findByText("On page one")).toBeTruthy();
    expect(screen.queryByText("No open appeals.")).toBeNull();
  });
});
