// @vitest-environment jsdom
//
// Emotes in names (#520): channel names draw `:tokens:` as emotes; an item's custom name never does.

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createChannel, ITRACKIE_ITEM, viewFor, type GameState } from "@mush2/shared";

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

import "../../src/i18n/index.ts";
import { PrivateChannels } from "../../src/hud/PrivateChannels.tsx";
import { InspectPanel } from "../../src/hud/InspectPanel.tsx";
import { SAMPLE_SEAT, giveItems, sampleState } from "../../src/designKit/sampleView.ts";

afterEach(cleanup);

describe("emotes in names", () => {
  it("draws a channel name's tokens as emotes in the channel list", () => {
    const s = sampleState();
    s.preselection = false;
    for (const p of s.players) {
      p.room = "LABORATORY";
      s.items.push({ id: `it-itrackie-${p.id}`, type: ITRACKIE_ITEM, at: { kind: "player", id: p.id }, owner: p.id });
    }
    const made = createChannel(s, "p0", ":mush: Ops", ["p1"]);
    if (!made.ok) throw new Error(made.error);
    const state: GameState = made.state;
    const { container } = render(
      <PrivateChannels open={null} onOpen={() => {}} view={viewFor(state, "p0")} pane="chat" onPane={() => {}} composing={false} onComposing={() => {}} onChat={() => {}} onToggle={() => {}} onPostPlan={() => {}} onPlanAction={() => {}} />,
    );
    const name = container.querySelector(".thread-row .thread-name");
    expect(name?.querySelector('img.emote[data-emote="mush"]')).not.toBeNull();
    expect(name?.textContent).toBe(" Ops");
  });

  it("shows an item's custom name as typed", () => {
    const state = giveItems(sampleState(), ["support_drone"]);
    const drone = state.items[state.items.length - 1]!;
    drone.owner = SAMPLE_SEAT;
    drone.customName = ":mush:";
    const { container } = render(
      <InspectPanel view={viewFor(state, SAMPLE_SEAT)} target={{ kind: "item", id: drone.id }} onAction={() => {}} onDeselect={() => {}} onRenameItem={() => {}} />,
    );
    expect(container.querySelector(".inspect-head-sub")?.textContent).toBe(":mush:");
    expect(container.querySelector("img.emote")).toBeNull();
  });
});
