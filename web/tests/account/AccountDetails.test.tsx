// @vitest-environment jsdom
//
// The double Mush odds toggle (#688): shows the account's value, sends the change to /api/me/double-mush-odds,
// reloads the account, and says so when the server refuses.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../src/i18n/index.ts";
import { type Account, AccountDetails } from "../../src/account/AccountDetails.tsx";

const ACCOUNT: Account = {
  id: "a1",
  publicId: "0123456789abcdef01234567",
  displayName: "Alice",
  providers: ["google"],
  renameAllowedAt: null,
  aboard: false,
  staffRoles: [],
  unreadNotifications: 0,
  standing: { siteBan: null, gameBan: null, pendingWarnings: [] },
  doubleMushOdds: false,
};

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function renderDetails(account: Account, onChange = vi.fn(async () => {})) {
  render(
    <MemoryRouter>
      <AccountDetails account={account} onChange={onChange} onLoggedOut={() => {}} />
    </MemoryRouter>,
  );
  return { onChange, box: screen.getByRole("checkbox", { name: "Enter my name twice in the Mush draw." }) as HTMLInputElement };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("double Mush odds toggle (#688)", () => {
  it("shows the account's value and sends the change", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, on: true }));
    vi.stubGlobal("fetch", fetchMock);
    const { box, onChange } = renderDetails(ACCOUNT);
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const [input, init] = fetchMock.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit];
    expect(String(input instanceof Request ? input.url : input)).toMatch(/\/api\/me\/double-mush-odds$/);
    expect(JSON.parse(String(init.body))).toEqual({ on: true });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is checked when the setting is on", () => {
    vi.stubGlobal("fetch", vi.fn());
    expect(renderDetails({ ...ACCOUNT, doubleMushOdds: true }).box.checked).toBe(true);
  });

  it("goes back and says so when the server refuses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ok: false, reason: "signed_out" }, 400)));
    const { box } = renderDetails(ACCOUNT);
    fireEvent.click(box);
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Couldn't save the setting. Try again.");
    expect(box.checked).toBe(false);
  });

  it("is disabled for a site-banned account", () => {
    vi.stubGlobal("fetch", vi.fn());
    const siteBan = { sanctionId: 1, until: null, ruleCode: "x", reason: null };
    expect(renderDetails({ ...ACCOUNT, standing: { ...ACCOUNT.standing, siteBan } }).box.disabled).toBe(true);
  });
});

describe("the profile link (#806)", () => {
  it("leads to the player's own public profile", () => {
    vi.stubGlobal("fetch", vi.fn());
    renderDetails(ACCOUNT);
    expect(screen.getByRole("link", { name: "View your profile" }).getAttribute("href")).toBe(`/players/${ACCOUNT.publicId}`);
  });
});
