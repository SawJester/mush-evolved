// @vitest-environment jsdom
//
// The report dialog (#74): what it sends, the "not applicable" cycle default, the daily-limit error, and that the
// replay's mapping hides your own seat.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayerId, SubmitReportResponse } from "@mush2/shared";

vi.hoisted(() => {
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { DocumentReader } from "../../src/hud/DocumentDialog.tsx";
import { ReportProvider, useReportActions } from "../../src/hud/ReportDialog.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubFetch(status: number, body: SubmitReportResponse) {
  const calls: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: unknown, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

function Opener({ target }: { target: PlayerId }) {
  const actions = useReportActions();
  if (!actions?.canReportPlayer(target)) return <p>no report</p>;
  return (
    <button type="button" onClick={() => actions.reportPlayer({ target, targetBy: "body", label: "Frieda", maxCycle: 10, cyclesPerDay: 8 })}>
      open
    </button>
  );
}

describe("reporting a post-it (#978)", () => {
  const openPostIt = (text: string, allowTexts: boolean) => {
    render(
      <ReportProvider roomId="room-1" allowTexts={allowTexts}>
        <DocumentReader document={{ kind: "post_it", text }} item="i7" />
      </ReportProvider>,
    );
    fireEvent.click(screen.getByText("Read"));
  };

  it("sends the item from the button right after the window's title, and says nothing of who wrote it", async () => {
    const calls = stubFetch(200, { ok: true });
    openPostIt("mean note", true);
    const button = screen.getByRole("button", { name: "Report a post-it" });
    expect(button.previousElementSibling?.textContent).toBe("Post-it");
    fireEvent.click(button);
    expect(await screen.findByText("Reporting a post-it. The report is about whoever wrote it.")).toBeTruthy();
    fireEvent.click(screen.getByText("Send report"));
    await waitFor(() => expect(calls).toEqual([{ roomId: "room-1", targetKind: "post_it", item: "i7", reason: "harassment" }]));
  });

  it("isn't offered on a blank post-it, nor where texts can't be reported", () => {
    openPostIt("", true);
    expect(screen.queryByRole("button", { name: "Report a post-it" })).toBeNull();
    cleanup();
    openPostIt("mean note", false);
    expect(screen.queryByRole("button", { name: "Report a post-it" })).toBeNull();
  });
});

describe("ReportDialog (#74)", () => {
  it("sends a player report with the reason, the trimmed note and no cycle by default", async () => {
    const calls = stubFetch(200, { ok: true });
    render(
      <ReportProvider roomId="room-1">
        <Opener target="p1" />
      </ReportProvider>,
    );
    fireEvent.click(screen.getByText("open"));
    fireEvent.click(screen.getByLabelText(/^Spam/));
    fireEvent.change(screen.getByPlaceholderText("What happened?"), { target: { value: "  flooded global  " } });
    fireEvent.click(screen.getByText("Send report"));
    await waitFor(() => expect(screen.queryByText("Send report")).toBeNull());
    expect(calls).toEqual([{ roomId: "room-1", targetKind: "player", target: "p1", targetBy: "body", reason: "spam", note: "flooded global", cycle: null }]);
  });

  it("sends the picked cycle and shows the daily limit", async () => {
    const calls = stubFetch(429, { ok: false, reason: "daily_limit" });
    render(
      <ReportProvider roomId="room-1">
        <Opener target="p1" />
      </ReportProvider>,
    );
    fireEvent.click(screen.getByText("open"));
    fireEvent.change(screen.getByLabelText("When (optional)"), { target: { value: "9" } });
    fireEvent.click(screen.getByText("Send report"));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "You've reached the limit of 10 reports a day. Try again tomorrow.");
    expect(calls).toEqual([{ roomId: "room-1", targetKind: "player", target: "p1", targetBy: "body", reason: "harassment", cycle: 9 }]);
  });

  it("offers nothing for a body the replay maps to your own seat, and reports others by seat", async () => {
    const calls = stubFetch(200, { ok: true });
    const resolve = (target: PlayerId) => (target === "p0" ? null : { target: "p5", targetBy: "seat" as const });
    render(
      <ReportProvider roomId="room-1" allowMessages={false} resolvePlayerTarget={resolve}>
        <Opener target="p0" />
        <Opener target="p1" />
      </ReportProvider>,
    );
    expect(screen.getByText("no report")).toBeTruthy();
    fireEvent.click(screen.getByText("open"));
    fireEvent.click(screen.getByText("Send report"));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ target: "p5", targetBy: "seat" });
  });

  it("is off when not enabled", () => {
    render(
      <ReportProvider roomId="room-1" enabled={false}>
        <Opener target="p1" />
      </ReportProvider>,
    );
    expect(screen.getByText("no report")).toBeTruthy();
  });

  it("uses provider minCycle and maxCycle over the opener's current-frame cycle", () => {
    render(
      <ReportProvider roomId="room-1" minCycle={3} maxCycle={12}>
        <Opener target="p1" />
      </ReportProvider>,
    );
    fireEvent.click(screen.getByText("open"));
    const select = screen.getByLabelText("When (optional)") as HTMLSelectElement;
    const values = [...select.options].map((o) => o.value);
    expect(values).toEqual(["", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);
  });

  it("ignores Escape while submitting and discards a stale response after switching targets", async () => {
    let resolveFirst!: (res: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => (resolveFirst = resolve))),
    );
    const { rerender } = render(
      <ReportProvider roomId="room-1">
        <Opener target="p1" />
      </ReportProvider>,
    );
    fireEvent.click(screen.getByText("open"));
    fireEvent.click(screen.getByText("Send report"));
    expect(screen.getByText("Sending…")).toBeTruthy();

    // Pressing Escape while busy must not dismiss the dialog.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByText("Sending…")).toBeTruthy();

    // Opening a different target invalidates the first in-flight request.
    rerender(
      <ReportProvider roomId="room-1">
        <Opener target="p2" />
      </ReportProvider>,
    );
    fireEvent.click(screen.getByText("open"));
    expect(screen.getByText("Send report")).toBeTruthy();

    // Resolving the stale first request with an error must neither close nor show an error on the new dialog.
    resolveFirst(new Response(JSON.stringify({ ok: false, reason: "daily_limit" }), { status: 429, headers: { "Content-Type": "application/json" } }));
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.getByText("Send report")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
