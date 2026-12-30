// @vitest-environment jsdom
//
// A sanction's appeals on /sanctions (#662): when the form is offered, the cooldown date, and sending.

import type { PlayerAppeal, PlayerSanction } from "@mush2/shared";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../src/i18n/index.ts";
import { Appeals } from "../../src/sanctions/Appeals.tsx";

const DAY = 24 * 60 * 60 * 1000;

const sanction = (revokedAt: number | null = null): PlayerSanction => ({
  id: 3,
  kind: "game_ban",
  ruleCode: "people",
  reason: null,
  issuedAt: 1,
  // Ended long ago: still appealable.
  expiresAt: 2,
  acknowledgedAt: null,
  revokedAt,
  resetName: null,
  kicked: false,
});

const appeal = (status: PlayerAppeal["status"], resolvedAt: number | null, resolutionNote: string | null = null): PlayerAppeal => ({
  id: 1,
  sanctionId: 3,
  message: "Please",
  status,
  createdAt: 1,
  resolvedAt,
  resolutionNote,
});

const show = (s: PlayerSanction, appeals: PlayerAppeal[], onChanged = () => {}) => render(<Appeals sanction={s} appeals={appeals} onChanged={onChanged} />);
const appealButton = () => screen.queryByRole<HTMLButtonElement>("button", { name: "Appeal" });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Appeals (#662)", () => {
  it("offers no appeal while one is open or once the sanction is lifted", () => {
    show(sanction(), [appeal("open", null)]);
    expect(screen.getByText("Your appeal is waiting for an answer.")).toBeTruthy();
    expect(appealButton()).toBeNull();
    cleanup();
    show(sanction(5), []);
    expect(appealButton()).toBeNull();
  });

  it("disables it with the date for 7 days after a rejection, and shows the answer", () => {
    show(sanction(), [appeal("rejected", Date.now() - DAY, "No")]);
    expect(appealButton()!.disabled).toBe(true);
    expect(screen.getByText(/You can appeal this sanction again from/)).toBeTruthy();
    expect(screen.getByText("Answer: No")).toBeTruthy();
    cleanup();
    show(sanction(), [appeal("rejected", Date.now() - 8 * DAY)]);
    expect(appealButton()!.disabled).toBe(false);
  });

  it("sends the message for an ended ban", async () => {
    const onChanged = vi.fn();
    const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ ok: true, appealId: 9 }), { status: 200 }));
    show(sanction(), [], onChanged);
    fireEvent.click(appealButton()!);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "It wasn't me" } });
    fireEvent.click(screen.getByRole("button", { name: "Send the appeal" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(JSON.parse(String(fetched.mock.calls[0]![1]!.body))).toEqual({ message: "It wasn't me" });
  });
});
