// @vitest-environment jsdom
//
// Unsent chat inline in the feeds (#588): failed rows with Retry and Edit in their "⋯" menu, Edit restoring text and
// Radio Piracy's Post as into a composer already on screen, and the Room tab swapping drafts between rooms without
// remounting its composer, with failed rows shown in an empty room and in Personal.

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { roomChannel, type ChannelId, type GameClientMessage, type PlayerView } from "@mush2/shared";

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
import { ChatOutboxContext, createChatOutbox, type ChatOutbox } from "../../src/chatOutbox.ts";
import { ITrackie } from "../../src/hud/ITrackie.tsx";
import { SENDING_AFTER_MS } from "../../src/hud/OutboxRows.tsx";
import { setRoomLogMode } from "../../src/roomLogMode.ts";
import { moveTo, sampleState, sampleView } from "../../src/designKit/sampleView.ts";

afterEach(() => {
  cleanup();
  setRoomLogMode("both");
  vi.useRealTimers();
});

const BASE_VIEW = sampleView(sampleState());
const CHANNELS = { onCreate() {}, onInvite() {}, onRename() {}, onLeave() {} };

function setup(view: PlayerView = BASE_VIEW) {
  const sent: (GameClientMessage & { reqId?: string })[] = [];
  const outbox = createChatOutbox({
    isOpen: () => true,
    request: (msg, reqId) => {
      sent.push({ ...msg, ...(reqId !== undefined && { reqId }) });
      return true;
    },
  });
  // As GameView does: chat goes through the outbox.
  const ui = (v: PlayerView) => (
    <ChatOutboxContext.Provider value={outbox}>
      <ITrackie view={v} roomLogRequest={0} onChat={(c, text, as) => outbox.submit(c, text, as)} onCreateThread={() => {}} onToggle={() => {}} channels={CHANNELS} quiet />
    </ChatOutboxContext.Provider>
  );
  const utils = render(ui(view));
  return { ...utils, outbox, sent, show: (v: PlayerView) => utils.rerender(ui(v)) };
}

const panel = (name: string) => screen.getByRole("tabpanel", { name, hidden: true });
const box = (name: string) => within(panel(name)).getByLabelText("Chat message") as HTMLTextAreaElement;
const refuse = (outbox: ChatOutbox, channel: ChannelId, error = "cant_post") => act(() => void outbox.ack(outbox.items(channel).at(-1)?.id ?? "", error));

async function openMenuItem(user: ReturnType<typeof userEvent.setup>, scope: HTMLElement, item: string) {
  // The menu mounts on first press (lazyPopup.ts) and opens on that same press.
  await act(async () => fireEvent.click(within(scope).getByRole("button", { name: "Message options" })));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

describe("unsent chat rows (#588)", () => {
  it("shows the sending icon only after a moment, then Not sent with the reason, never in the composer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { outbox } = setup();
    fireEvent.click(screen.getByRole("tab", { name: /^Global chat/ }));
    fireEvent.change(box("Global chat"), { target: { value: "hello crew" } });
    fireEvent.keyDown(box("Global chat"), { key: "Enter" });
    expect(box("Global chat").value).toBe("");
    const row = () => panel("Global chat").querySelector(".entry-outbox") as HTMLElement;
    expect(row().textContent).toContain("hello crew");
    const icon = () => within(row()).queryByRole("img", { name: "Sending…" });
    expect(icon()).toBeNull();
    act(() => void vi.advanceTimersByTime(SENDING_AFTER_MS));
    expect(icon()?.closest(".entry-name")).not.toBeNull();
    refuse(outbox, "global");
    expect(icon()).toBeNull();
    expect(row().classList.contains("entry-failed")).toBe(true);
    expect(row().textContent).toContain("Not sent.");
    expect(row().textContent).toContain("You can't post there.");
    expect(box("Global chat").value).toBe("");
  });

  it("Retry resends with the failed message's reqId", async () => {
    const user = userEvent.setup();
    const { outbox, sent } = setup();
    await user.click(screen.getByRole("tab", { name: /^Global chat/ }));
    await user.type(box("Global chat"), "again{Enter}");
    refuse(outbox, "global");
    await openMenuItem(user, panel("Global chat").querySelector(".entry-failed") as HTMLElement, "Retry");
    expect(sent.map((m) => m.reqId)).toEqual([sent[0]?.reqId, sent[0]?.reqId]);
    expect(outbox.items("global")[0]?.status).toBe("pending");
  });

  it("Edit restores the text and Radio Piracy Post as after newer text, and removes the row", async () => {
    const user = userEvent.setup();
    const target = BASE_VIEW.players[0]!;
    const { outbox, sent } = setup({ ...BASE_VIEW, radioHack: { target: target.id, channels: ["global"] } });
    await user.click(screen.getByRole("tab", { name: /^Global chat/ }));
    const postAs = () => within(panel("Global chat")).getByRole("group", { name: "Post as" });
    const [me, them] = within(postAs()).getAllByRole("button") as [HTMLElement, HTMLElement];
    await user.click(them);
    await user.type(box("Global chat"), "spoofed{Enter}");
    expect(sent[0]).toMatchObject({ text: "spoofed", as: target.id });
    refuse(outbox, "global");
    // Typed since, as yourself.
    await user.click(me);
    await user.type(box("Global chat"), "newer");
    await openMenuItem(user, panel("Global chat").querySelector(".entry-failed") as HTMLElement, "Edit");
    expect(box("Global chat").value).toBe("newer\nspoofed");
    expect(them.getAttribute("aria-pressed")).toBe("true");
    expect(panel("Global chat").querySelector(".entry-outbox")).toBeNull();
    expect(outbox.items("global")).toEqual([]);
  });

  it("swaps the Room tab's draft as you change rooms, without remounting the box", () => {
    const state = sampleState();
    const here = BASE_VIEW.you.room;
    const other = "front_corridor" === here ? "bridge" : "front_corridor";
    const { show } = setup();
    const first = box("Room log");
    fireEvent.change(first, { target: { value: "for this room" } });
    show(sampleView(moveTo(state, other)));
    expect(box("Room log")).toBe(first);
    expect(first.value).toBe("");
    fireEvent.change(first, { target: { value: "for the other" } });
    show(BASE_VIEW);
    expect(first.value).toBe("for this room");
  });

  it("shows failed room chat in an empty room and in Personal", () => {
    const view = { ...BASE_VIEW, log: [], chat: BASE_VIEW.chat.filter((m) => m.channel !== roomChannel(BASE_VIEW.you.room)) };
    const { outbox } = setup(view);
    const channel = roomChannel(view.you.room);
    fireEvent.change(box("Room log"), { target: { value: "anyone?" } });
    fireEvent.keyDown(box("Room log"), { key: "Enter" });
    refuse(outbox, channel);
    expect(within(panel("Room log")).queryByText("No events yet.")).toBeNull();
    expect(panel("Room log").querySelector(".entry-failed")?.textContent).toContain("anyone?");
    act(() => setRoomLogMode("mine"));
    expect(panel("Room log").querySelector(".entry-failed")?.textContent).toContain("anyone?");
  });
});
