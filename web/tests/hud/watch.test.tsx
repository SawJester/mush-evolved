// @vitest-environment jsdom
//
// Watching a teammate (#514): the top bar's icon button opens None and each living Mush teammate, and glows while
// watching. Nothing shows without a teammate to watch, or in a replay (no `onWatch`).

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { spectatorViewFor, viewFor, type GameState, type PlayerId } from "@mush2/shared";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { WatchSelect } from "../../src/hud/WatchSelect.tsx";
import { kill, SAMPLE_SEAT, sampleState } from "../../src/designKit/sampleView.ts";

afterEach(cleanup);

/** The kit seat as a dead Mush, with the seed's other Mush alive. */
function deadMush(): { state: GameState; teammate: PlayerId } {
  const state = kill(sampleState({ role: "mush" }));
  const teammate = state.players.find((p) => p.id !== SAMPLE_SEAT && p.role === "mush" && p.alive)?.id;
  if (!teammate) throw new Error("no living Mush teammate in the sample");
  return { state, teammate };
}

/** Opens the drop-down and picks the option named `name`. */
async function pick(name: RegExp | string) {
  await userEvent.click(screen.getByRole("combobox", { name: "Watch a teammate" }));
  await userEvent.click(await screen.findByRole("option", { name }));
}

describe("watch drop-down (#514)", () => {
  it("offers None and each living Mush teammate to a dead Mush, and watches the one picked", async () => {
    const { state, teammate } = deadMush();
    const onWatch = vi.fn();
    render(<WatchSelect view={viewFor(state, SAMPLE_SEAT)} onWatch={onWatch} />);
    expect(screen.getByRole("combobox").hasAttribute("data-watching")).toBe(false);
    await userEvent.click(screen.getByRole("combobox", { name: "Watch a teammate" }));
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toHaveLength(2);
    expect(options[0]!.textContent).toBe("None");
    await userEvent.click(options[1]!);
    expect(onWatch).toHaveBeenCalledExactlyOnceWith(teammate);
  });

  it("glows while watching and stops on None", async () => {
    const { state, teammate } = deadMush();
    const view = spectatorViewFor(state, teammate, SAMPLE_SEAT, "teammate");
    if (!view) throw new Error("may watch");
    const onWatch = vi.fn();
    render(<WatchSelect view={view} onWatch={onWatch} />);
    expect(screen.getByRole("combobox").hasAttribute("data-watching")).toBe(true);
    await pick("None");
    expect(onWatch).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("shows nothing in a replay, or to a dead human", () => {
    const { state } = deadMush();
    const { container } = render(<WatchSelect view={viewFor(state, SAMPLE_SEAT)} />);
    expect(container.innerHTML).toBe("");
    cleanup();
    const human = render(<WatchSelect view={viewFor(kill(sampleState()), SAMPLE_SEAT)} onWatch={vi.fn()} />);
    expect(human.container.innerHTML).toBe("");
  });
});
