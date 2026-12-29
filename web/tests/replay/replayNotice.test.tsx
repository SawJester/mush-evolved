// @vitest-environment jsdom
// What the replay page shows in place of a replay (#943): always in the system panel, announced, with a way out.

import type { FinishedGame } from "@mush2/shared";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadGameLocale } from "../../src/i18n/index.ts";
import { ReplayNotice } from "../../src/replay/ReplayNotice.tsx";
import type { Replay } from "../../src/replay/useReplay.ts";

await loadGameLocale();
afterEach(cleanup);

const GAME: FinishedGame = { id: "g1", language: "en", startedAt: 0, endedAt: 1, cycles: 8, cyclesPerDay: 8, winner: null, ending: "retired", crew: [], singlePlayer: false };

function show(replay: Partial<Replay>, home: "/" | "/games" = "/games") {
  const retry = vi.fn();
  const props = { status: "loading", rateLimited: false, summary: null, retry, ...replay } as const;
  const { container } = render(<RouterProvider router={createMemoryRouter([{ path: "/", element: <ReplayNotice replay={props} home={home} /> }])} />);
  expect(container.querySelectorAll("main")).toHaveLength(1);
  return { panel: container.querySelector(".system-panel")!, retry };
}

describe("the replay page without a replay", () => {
  it.each([
    [{ status: "loading" }, "Loading"],
    [{ status: "preparing" }, "Preparing replay…"],
    [{ status: "ready" }, "Loading"], // the first chunk is still on its way
    [{ status: "ready", rateLimited: true }, "Too many requests, retrying…"],
  ] as const)("shows the spinner and no way back for %o", (replay, text) => {
    const { panel } = show(replay);
    const line = screen.getByRole("status");
    expect(panel.contains(line)).toBe(true);
    expect(line.classList.contains("loading")).toBe(true);
    expect(line.textContent).toContain(text);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it.each(["notReady", "failed", "notFound", "tooOld"] as const)("announces %s, with the way back, and Try again where it can help", (status) => {
    const { panel, retry } = show({ status });
    expect(panel.contains(screen.getByRole("alert"))).toBe(true);
    expect(panel.contains(screen.getByRole("link"))).toBe(true);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/games");
    const button = screen.queryByRole("button");
    expect(button !== null).toBe(status === "notReady" || status === "failed");
    if (button) fireEvent.click(button);
    expect(retry).toHaveBeenCalledTimes(button ? 1 : 0);
  });

  it("leads back to the lobby for a single-player game", () => {
    show({ status: "failed" }, "/");
    expect(screen.getByRole("link").getAttribute("href")).toBe("/");
  });

  it("opens the summary card of a replay too old over the page, and closes it", async () => {
    const { panel } = show({ status: "tooOld", summary: GAME });
    expect(document.querySelector(".games-card")).toBeNull();
    const results = screen.getByRole("button", { name: "Results" });
    expect(panel.contains(results)).toBe(true);
    fireEvent.click(results);
    const popup = await screen.findByRole("dialog", { name: "Results" });
    expect(popup.querySelector(".games-card")).not.toBeNull();
    fireEvent.click(within(popup).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(document.querySelector(".games-card")).toBeNull());
  });

  it("offers no results without a summary, or for a replay that only failed", () => {
    show({ status: "tooOld" });
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    show({ status: "failed", summary: GAME });
    expect(screen.queryByRole("button", { name: "Results" })).toBeNull();
  });
});
