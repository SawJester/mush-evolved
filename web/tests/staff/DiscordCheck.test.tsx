// @vitest-environment jsdom
//
// The staff record's Discord check (#970): each answer, a username refused without asking, and no answer left over
// once the ID changes.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../src/i18n/index.ts";
import { DiscordCheck } from "../../src/staff/DiscordCheck.tsx";

const DISCORD_ID = "123456789012345678";

const answerWith = (body: unknown) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));

function check(entered: string): void {
  render(<DiscordCheck accountId="acc" />);
  fireEvent.change(screen.getByLabelText("Discord user ID"), { target: { value: entered } });
  fireEvent.click(screen.getByRole("button", { name: "Check" }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DiscordCheck (#970)", () => {
  it.each([
    ["match", "This Discord ID is linked to this account."],
    ["mismatch", "This Discord ID doesn't match the one linked to this account."],
    ["not_linked", "This account has no Discord linked."],
  ])("shows the answer %s", async (result, text) => {
    const fetched = answerWith({ ok: true, result });
    check(` ${DISCORD_ID} `);
    expect((await screen.findByRole("status")).textContent).toBe(text);
    expect(JSON.parse(String(fetched.mock.calls[0]![1]?.body))).toEqual({ discordId: DISCORD_ID });
  });

  it("refuses a username without asking the server", () => {
    const fetched = answerWith({ ok: true, result: "mismatch" });
    check("someone");
    expect(screen.getByRole("alert").textContent).toContain("numeric Discord user ID");
    expect(fetched).not.toHaveBeenCalled();
  });

  it("drops the answer when the ID is edited", async () => {
    answerWith({ ok: true, result: "match" });
    check(DISCORD_ID);
    await screen.findByRole("status");
    fireEvent.change(screen.getByLabelText("Discord user ID"), { target: { value: `${DISCORD_ID}1` } });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
