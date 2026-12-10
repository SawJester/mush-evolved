// @vitest-environment jsdom
//
// iTrackie feature mounting and per-channel draft store (#535):
// - Only the open feature's or planet's thread (and, in Expeditions, only the picked thread) is in the DOM.
// - Typing a draft, dragging the composer height, and picking Radio Piracy's "Post as" survive switching features.
// - Empty drafts or a different hack target fall back to posting as yourself; `.posting-as` outlines the composer
//   exactly while the message would go out as someone else.

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerView, SharedPlanet, SharedReport } from "@mush2/shared";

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
import { saveThreadsTab } from "../../src/threadsTab.ts";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { sampleState, sampleView } from "../../src/designKit/sampleView.ts";

const BASE_VIEW = sampleView(sampleState());

function renderITrackie(view: PlayerView = BASE_VIEW, onChat = vi.fn()) {
  const utils = render(
    <ITrackie
      view={view}
      roomLogRequest={0}
      onChat={onChat}
      onCreateThread={() => {}}
      onToggle={() => {}}
      quiet
    />,
  );
  return { ...utils, onChat };
}

function featuresPanel(): HTMLElement {
  return screen.getByRole("tabpanel", { name: "Threads", hidden: true });
}

async function openFeaturesTab(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("tab", { name: /^Threads/ }));
}

async function openFeature(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  const panel = featuresPanel();
  const back = screen.queryByRole("button", { name: /^All threads$/ });
  if (back) await user.click(back);
  await user.click(within(panel).getByRole("button", { name }));
}

beforeEach(() => {
  saveThreadsTab(null);
});

afterEach(() => {
  cleanup();
  saveThreadsTab(null);
});

describe("ITrackie feature mounting and drafts (#535)", () => {
  it("mounts only the open feature or planet thread, and only the picked thread in Expeditions", async () => {
    const user = userEvent.setup();
    const sharedPlanets: SharedPlanet[] = [
      { id: "sp-0", name: "Alpha", text: "Gas giant", sectors: [], by: "p1", day: 1, cycleOfDay: 1, stale: false },
      { id: "sp-1", name: "Beta", text: "Forest world", sectors: [], by: "p1", day: 1, cycleOfDay: 2, stale: false },
    ];
    const sharedReports: SharedReport[] = [
      { id: "report:0", text: "Found oxygen", by: "p1", day: 1, cycleOfDay: 1 },
      { id: "report:1", text: "Found fuel", by: "p1", day: 1, cycleOfDay: 2 },
    ];
    const view: PlayerView = {
      ...BASE_VIEW,
      readChannels: [...BASE_VIEW.readChannels, "sp-0", "sp-1", "report:0", "report:1"],
      chatChannels: [...BASE_VIEW.chatChannels, "sp-0", "sp-1", "report:0", "report:1"],
      sharedPlanets,
      sharedReports,
    };
    const { onChat } = renderITrackie(view);
    await openFeaturesTab(user);

    // Features list open: no feature thread is mounted.
    expect(featuresPanel().querySelectorAll(".thread")).toHaveLength(0);

    // Open Botany: exactly one thread in Features.
    await openFeature(user, /^Botany/);
    expect(featuresPanel().querySelectorAll(".thread")).toHaveLength(1);

    // Each planet is its own row; Astrophysics has none (#675).
    expect(within(featuresPanel()).queryByRole("button", { name: /^Astrophysics/ })).toBeNull();

    // Open Alpha's row: one thread, Alpha's, titled by the planet, without the shared text (that is on its card).
    await openFeature(user, /^Alpha/);
    expect(featuresPanel().querySelectorAll(".thread")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Alpha" })).toBeTruthy();
    expect(within(featuresPanel()).queryByText("Gas giant")).toBeNull();
    await user.type(within(featuresPanel()).getByLabelText("Chat message"), "land here");
    await user.click(within(featuresPanel()).getByRole("button", { name: "Send" }));
    expect(onChat).toHaveBeenCalledWith("sp-0", "land here", undefined);

    // Open Expeditions: only the general thread, then only the picked report.
    await openFeature(user, /^Expeditions/);
    expect(featuresPanel().querySelectorAll(".thread")).toHaveLength(1);
    await user.click(within(featuresPanel()).getByRole("button", { name: /Found oxygen/ }));
    expect(featuresPanel().querySelectorAll(".thread")).toHaveLength(1);
    const reportThread = featuresPanel().querySelector<HTMLElement>(".thread")!;
    expect(within(reportThread).getByText("Found oxygen")).toBeTruthy();
    expect(within(reportThread).queryByText("Found fuel")).toBeNull();
  });

  it("keeps a feature draft across switching and clears it on send", async () => {
    const user = userEvent.setup();
    const { onChat } = renderITrackie();
    await openFeaturesTab(user);

    await openFeature(user, /^Botany/);
    const botanyBox = within(featuresPanel()).getByLabelText("Chat message") as HTMLTextAreaElement;
    await user.type(botanyBox, "water the fern");

    await openFeature(user, /^Research/);
    const researchBox = within(featuresPanel()).getByLabelText("Chat message") as HTMLTextAreaElement;
    expect(researchBox.value).toBe("");

    await openFeature(user, /^Botany/);
    const reopened = within(featuresPanel()).getByLabelText("Chat message") as HTMLTextAreaElement;
    expect(reopened.value).toBe("water the fern");

    await user.click(within(featuresPanel()).getByRole("button", { name: "Send" }));
    expect(onChat).toHaveBeenCalledWith("botany", "water the fern", undefined);
    expect(reopened.value).toBe("");

    // Switching away and back stays empty.
    await openFeature(user, /^Research/);
    await openFeature(user, /^Botany/);
    expect((within(featuresPanel()).getByLabelText("Chat message") as HTMLTextAreaElement).value).toBe("");
  });

  it("remembers a dragged composer height per feature", async () => {
    const user = userEvent.setup();
    renderITrackie();
    await openFeaturesTab(user);
    await openFeature(user, /^Botany/);

    const grip = within(featuresPanel()).getByRole("separator", { name: /Drag up to enlarge/i });
    grip.setPointerCapture = () => {};
    fireEvent.pointerDown(grip, { pointerId: 1, clientY: 300 });
    fireEvent.pointerMove(grip, { pointerId: 1, clientY: 220 });
    fireEvent.pointerUp(grip, { pointerId: 1 });

    const draggedHeight = (within(featuresPanel()).getByLabelText("Chat message") as HTMLTextAreaElement).style.height;
    expect(Number.parseFloat(draggedHeight)).toBeGreaterThan(66);

    // Research has its own default height.
    await openFeature(user, /^Research/);
    const researchHeight = (within(featuresPanel()).getByLabelText("Chat message") as HTMLTextAreaElement).style.height;
    expect(researchHeight).toBe("66px");

    // Botany comes back with the dragged height.
    await openFeature(user, /^Botany/);
    expect((within(featuresPanel()).getByLabelText("Chat message") as HTMLTextAreaElement).style.height).toBe(draggedHeight);
  });

  it("remembers Radio Piracy Post as only while the draft is non-empty and the target is unchanged, and outlines the composer", async () => {
    const user = userEvent.setup();
    const target1 = BASE_VIEW.players[0]!;
    const target2 = BASE_VIEW.players[1]!;
    const withHack = (target: string, ownBotany = true): PlayerView => ({
      ...BASE_VIEW,
      chatChannels: ownBotany ? BASE_VIEW.chatChannels : BASE_VIEW.chatChannels.filter((c) => c !== "botany"),
      radioHack: { target, channels: ["botany", "research"] },
    });

    const { rerender, onChat } = renderITrackie(withHack(target1.id));
    await openFeaturesTab(user);
    await openFeature(user, /^Botany/);

    const form = () => featuresPanel().querySelector("form.chat-compose")!;
    const postAsGroup = () => within(featuresPanel()).getByRole("group", { name: "Post as" });
    const targetButton = () => within(postAsGroup()).getAllByRole("button")[1]!;
    const meButton = () => within(postAsGroup()).getAllByRole("button")[0]!;

    // Initially posting as yourself: no outline.
    expect(meButton().getAttribute("aria-pressed")).toBe("true");
    expect(form().classList.contains("posting-as")).toBe(false);

    // Pick target with an empty draft: outline shows now, but switching away drops it.
    await user.click(targetButton());
    expect(targetButton().getAttribute("aria-pressed")).toBe("true");
    expect(form().classList.contains("posting-as")).toBe(true);

    await openFeature(user, /^Research/);
    await openFeature(user, /^Botany/);
    expect(meButton().getAttribute("aria-pressed")).toBe("true");
    expect(form().classList.contains("posting-as")).toBe(false);

    // Pick target, then type a draft: switching away and back restores both draft and Post as.
    await user.click(targetButton());
    await user.type(within(featuresPanel()).getByLabelText("Chat message"), "spoofed");
    await openFeature(user, /^Research/);
    await openFeature(user, /^Botany/);
    expect((within(featuresPanel()).getByLabelText("Chat message") as HTMLTextAreaElement).value).toBe("spoofed");
    expect(targetButton().getAttribute("aria-pressed")).toBe("true");
    expect(form().classList.contains("posting-as")).toBe(true);

    // If the hack target changes to a different player, reopening falls back to yourself.
    await openFeature(user, /^Research/);
    rerender(
      <ITrackie
        view={withHack(target2.id)}
        roomLogRequest={0}
        onChat={onChat}
        onCreateThread={() => {}}
        onToggle={() => {}}
        quiet
      />,
    );
    await openFeature(user, /^Botany/);
    expect(meButton().getAttribute("aria-pressed")).toBe("true");
    expect(form().classList.contains("posting-as")).toBe(false);

    // Sending as target2 clears draft and drops Post as on reopen.
    await user.click(targetButton());
    await user.click(within(featuresPanel()).getByRole("button", { name: "Send" }));
    expect(onChat).toHaveBeenCalledWith("botany", "spoofed", target2.id);
    await openFeature(user, /^Research/);
    await openFeature(user, /^Botany/);
    expect(meButton().getAttribute("aria-pressed")).toBe("true");
    expect(form().classList.contains("posting-as")).toBe(false);

    // Channel where you can ONLY post as the target (`!own`): composer is outlined without a toggle.
    rerender(
      <ITrackie
        view={withHack(target2.id, false)}
        roomLogRequest={0}
        onChat={onChat}
        onCreateThread={() => {}}
        onToggle={() => {}}
        quiet
      />,
    );
    expect(within(featuresPanel()).queryByRole("group", { name: "Post as" })).toBeNull();
    expect(form().classList.contains("posting-as")).toBe(true);
  });
});
