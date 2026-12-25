// @vitest-environment jsdom
//
// Dismantling is irreversible, so it waits for a confirmation: going back sends nothing, confirming sends once.

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewFor, type GameClientMessage, type GameState } from "@mush2/shared";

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
import { setSinglePress } from "../../src/pressMode.ts";
import { giveItems, SAMPLE_SEAT, sampleState } from "../../src/designKit/sampleView.ts";

beforeEach(() => setSinglePress(true)); // which must not skip the confirmation
afterEach(() => {
  cleanup();
  setSinglePress(false);
});

/** The kit seat as an Engineer carrying a blaster. */
function engineer(): GameState {
  const s = giveItems(sampleState(), ["blaster"]);
  s.players.find((p) => p.id === SAMPLE_SEAT)!.skills.push("engineer");
  return s;
}
const blasterOf = (s: GameState) => viewFor(s, SAMPLE_SEAT).inventory.find((i) => i.type === "blaster")!.id;

const dialog = () => screen.queryByRole("dialog", { name: "Dismantle this?" });
const answer = (name: string) => userEvent.click(within(dialog()!).getByRole("button", { name }));

async function pressDismantle(state: GameState) {
  const sent: GameClientMessage[] = [];
  const send = (m: GameClientMessage) => void sent.push(m);
  const el = (s: GameState) => <GameView view={viewFor(s, SAMPLE_SEAT)} send={send} onLeave={() => {}} />;
  const { rerender } = render(el(state));
  await userEvent.click(screen.getAllByRole("button", { name: /Blaster/ })[0]!);
  const press = () => userEvent.click(screen.getAllByRole("button", { name: /^Dismantle/ })[0]!);
  await press();
  return { press, actions: () => sent.flatMap((m) => (m.type === "action" ? [m.action] : [])), update: (s: GameState) => rerender(el(s)) };
}

describe("dismantling", () => {
  it("asks first: going back sends nothing, confirming sends it once", async () => {
    const state = engineer();
    const { press, actions } = await pressDismantle(state);
    expect(dialog()!.textContent).toContain("dismantling is irreversible");
    expect(dialog()!.textContent).toContain("Blaster");
    await answer("Back");
    expect(dialog()).toBeNull();
    expect(actions()).toEqual([]);
    await press();
    await answer("Dismantle");
    expect(dialog()).toBeNull();
    expect(actions()).toEqual([{ type: "dismantle", item: blasterOf(state) }]);
  });

  it("closes for good when the item is gone", async () => {
    const state = engineer();
    const { actions, update } = await pressDismantle(state);
    expect(dialog()).not.toBeNull();
    const without = structuredClone(state);
    without.items = without.items.filter((i) => i.id !== blasterOf(state));
    update(without);
    expect(dialog()).toBeNull();
    update(state);
    expect(dialog()).toBeNull();
    expect(actions()).toEqual([]);
  });
});
