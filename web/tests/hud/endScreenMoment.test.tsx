// @vitest-environment jsdom
// A point at the game's last step (#912), in a replay: the end screen covers the room at that step, so choosing the
// point has to close it.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG, startGame, viewFor, type PlayerView } from "@mush2/shared";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { GameView } from "../../src/GameView.tsx";
import type { ReplayHud } from "../../src/hud/replayHud.tsx";

afterEach(cleanup);

const LAST = 40;
const state = startGame({
  seats: [
    { id: "p0", name: "Alice", isBot: false, character: "chun" },
    { id: "p1", name: "Bob", isBot: false, character: "hua" },
    { id: "p2", name: "Carl", isBot: false, character: "ian" },
  ],
  config: { ...DEFAULT_CONFIG, manualCycles: true },
  seed: 912,
  rulesVersion: "test",
});
const playing = viewFor(state, "p0");
const ended = viewFor(
  {
    ...state,
    phase: "ended",
    winner: "mush",
    ending: "humans_dead",
    humansLeft: { start: 1, moments: [{ kind: "died", cycle: state.cycle, mind: "p1", character: "hua", input: LAST }] },
  },
  "p0",
);

const openMoment = vi.fn();
const hud: ReplayHud = { reveal: null, channels: [], characterOf: () => undefined, jump: () => {}, openMoment };
const page = (view: PlayerView, startEndClosed?: boolean) => (
  <MemoryRouter>
    <GameView view={view} onLeave={() => {}} replayHud={hud} startEndClosed={startEndClosed} />
  </MemoryRouter>
);
const graph = () => screen.queryByRole("list", { name: "Humans left" });

describe("a graph point at the last step", () => {
  it("closes the end screen, which comes back the next time the end is reached", () => {
    const { rerender } = render(page(ended));
    fireEvent.click(graph()!.querySelector("button")!);
    expect(openMoment).toHaveBeenCalledExactlyOnceWith(LAST, "p1");
    expect(graph()).toBeNull();
    rerender(page(playing));
    rerender(page(ended));
    expect(graph()).not.toBeNull();
  });

  it("opens the replay with the end screen closed from a graph link, and only until the replay leaves the end", () => {
    const { rerender } = render(page(ended, true));
    expect(graph()).toBeNull();
    rerender(page(playing, true));
    rerender(page(ended, true));
    expect(graph()).not.toBeNull();
  });
});
