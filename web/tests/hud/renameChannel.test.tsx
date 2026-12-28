// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { characterGivenName, createChannel, ITRACKIE_ITEM, viewFor, type GameState, type PrivateChannelId } from "@mush2/shared";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { ChannelMenu, PrivateChannels } from "../../src/hud/PrivateChannels.tsx";
import type { SubmitOutcome } from "../../src/reliableSubmit.ts";
import { sampleState } from "../../src/designKit/sampleView.ts";

afterEach(() => {
  cleanup();
});

function makeChannelShip(): { state: GameState; channel: PrivateChannelId } {
  const s = sampleState();
  s.preselection = false;
  for (const p of s.players) {
    if (!s.items.some((i) => i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === p.id)) {
      s.items.push({ id: `it-itrackie-${p.id}`, type: ITRACKIE_ITEM, at: { kind: "player", id: p.id }, owner: p.id });
    }
  }
  const made = createChannel(s, "p0", "Ops", ["p1"]);
  if (!made.ok) throw new Error(made.error);
  return { state: made.state, channel: made.state.channels[0]!.id };
}

describe("ChannelMenu rename", () => {
  it("offers Rename to the creator and submits the new name", async () => {
    const user = userEvent.setup();
    const { state, channel } = makeChannelShip();
    const view = viewFor(state, "p0");
    const c = view.privateChannels.find((ch) => ch.id === channel)!;
    const onRename = vi.fn();

    render(
      <I18nextProvider i18n={i18n}>
        <ChannelMenu view={view} channel={c} pane="messages" onPane={() => {}} onCompose={() => {}} canPlan={false} onRename={onRename} onLeave={() => {}} />
      </I18nextProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Channel options" }));
    await user.click(await screen.findByRole("menuitem", { name: "Rename channel" }));

    const input = await screen.findByLabelText("Channel name");
    expect((input as HTMLInputElement).value).toBe("Ops");
    await user.clear(input);
    await user.type(input, "Bridge Crew");
    await user.click(screen.getByRole("button", { name: "Rename" }));

    await waitFor(() => expect(onRename).toHaveBeenCalledWith(channel, "Bridge Crew"));
  });

  it("hides Rename from non-creator members", async () => {
    const user = userEvent.setup();
    const { state, channel } = makeChannelShip();
    const view = viewFor(state, "p1");
    const c = view.privateChannels.find((ch) => ch.id === channel)!;

    render(
      <I18nextProvider i18n={i18n}>
        <ChannelMenu view={view} channel={c} pane="messages" onPane={() => {}} onCompose={() => {}} canPlan={false} onRename={() => {}} onLeave={() => {}} />
      </I18nextProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Channel options" }));
    expect(await screen.findByRole("menuitem", { name: "Leave channel" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Rename channel" })).toBeNull();
  });
});

describe("ChannelMenu invite (#515)", () => {
  it("shows a player whose channels are full greyed out with the reason, and never invites them", async () => {
    const user = userEvent.setup();
    let { state, channel } = makeChannelShip();
    for (const name of ["a", "b", "c"]) {
      const made = createChannel(state, "p2", name);
      if (!made.ok) throw new Error(made.error);
      state = made.state;
    }
    const view = viewFor(state, "p0");
    const c = view.privateChannels.find((ch) => ch.id === channel)!;
    const full = view.players.find((p) => p.id === "p2")!;
    const open = view.players.find((p) => p.id === "p3")!;
    expect(full.channelsFull).toBe(true);
    const onInvite = vi.fn();

    render(
      <I18nextProvider i18n={i18n}>
        <ChannelMenu view={view} channel={c} pane="messages" onPane={() => {}} onCompose={() => {}} canPlan={false} onInvite={onInvite} onLeave={() => {}} />
      </I18nextProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Channel options" }));
    await user.click(await screen.findByRole("menuitem", { name: "Invite" }));

    const fullTile = await screen.findByRole("button", { name: `${characterGivenName(full.character)} (private channels full)` });
    expect(fullTile.getAttribute("aria-disabled")).toBe("true");
    expect(fullTile.hasAttribute("aria-pressed")).toBe(false);
    await user.click(fullTile);
    expect(await screen.findByText("Their private channels are full.")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: characterGivenName(open.character) }));
    await user.click(screen.getByRole("button", { name: "Invite" }));
    await waitFor(() => expect(onInvite).toHaveBeenCalledTimes(1));
    expect(onInvite).toHaveBeenCalledWith(channel, "p3");
  });
});

describe("PrivateChannels create (#589)", () => {
  it("opens the newly created channel even when the reconnect view arrives before its ack", async () => {
    const user = userEvent.setup();
    const { state } = makeChannelShip();
    const beforeView = viewFor(state, "p0");
    const created = createChannel(state, "p0", "Recon");
    if (!created.ok) throw new Error(created.error);
    const newId = created.state.channels.at(-1)!.id;
    const afterView = viewFor(created.state, "p0");

    let answer!: (outcome: SubmitOutcome) => void;
    const onCreate = vi.fn(() => new Promise<SubmitOutcome>((resolve) => (answer = resolve)));
    const onOpen = vi.fn();

    const ui = (view: typeof beforeView) => (
      <I18nextProvider i18n={i18n}>
        <PrivateChannels
          view={view}
          open={null}
          onOpen={onOpen}
          pane="messages"
          onPane={() => {}}
          composing={false}
          onComposing={() => {}}
          onChat={() => {}}
          onToggle={() => {}}
          onCreate={onCreate}
        />
      </I18nextProvider>
    );

    const { rerender } = render(ui(beforeView));
    await user.click(screen.getAllByRole("button", { name: "New channel" })[0]!);
    await user.type(await screen.findByLabelText("New channel name"), "Recon");
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreate).toHaveBeenCalledWith("Recon", []);

    // View with the new channel arrives first (e.g. after reconnect), then the deduplicated ack.
    rerender(ui(afterView));
    expect(onOpen).not.toHaveBeenCalled();
    await act(async () => answer({ ok: true }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith(newId));
  });
});

describe("PrivateChannels list rows", () => {
  it("matches stacked thread rows with message count, last message cycle, and icon-regular button style", () => {
    const { state, channel } = makeChannelShip();
    const second = createChannel(state, "p0", "Quiet");
    if (!second.ok) throw new Error(second.error);
    const base = viewFor(second.state, "p0");
    const nextSeq = base.chatCounts[channel] ?? 0;
    const view = {
      ...base,
      chat: [...base.chat, { channel, seq: nextSeq, from: "p0", text: "Hello", cycle: 5 }],
      chatCounts: { ...base.chatCounts, [channel]: nextSeq + 1 },
    };

    render(
      <I18nextProvider i18n={i18n}>
        <PrivateChannels
          view={view}
          open={null}
          onOpen={() => {}}
          pane="messages"
          onPane={() => {}}
          composing={false}
          onComposing={() => {}}
          onChat={() => {}}
          onToggle={() => {}}
        />
      </I18nextProvider>,
    );

    const activeRow = screen.getByRole("button", { name: /Ops/ });
    expect(activeRow.classList.contains("stacked")).toBe(true);
    expect(activeRow.querySelector("span.icon-regular img")).not.toBeNull();
    expect(activeRow.querySelector(".thread-count")?.textContent).toBe(`${nextSeq + 1} messages`);
    expect(activeRow.querySelector(".thread-when")?.textContent).toBe("Day 1 · Cycle 5");

    const quietRow = screen.getByRole("button", { name: /Quiet/ });
    expect(quietRow.classList.contains("stacked")).toBe(true);
    expect(quietRow.querySelector("span.icon-regular img")).not.toBeNull();
    expect(quietRow.querySelector(".thread-count")?.textContent).toBe("0 messages");
    expect(quietRow.querySelector(".thread-when")).toBeNull();
  });
});
