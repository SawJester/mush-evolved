// @vitest-environment jsdom
//
// Action acks (#590): tactical intents sent once and never again after a reconnect, one coalesced warning for however
// many were lost together, the free-text action dialogs keeping their draft until a success ack, and pop-up
// dismissals never warning.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AckedClientMessage, Action, Announcement, PlayerView } from "@mush2/shared";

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

const toasts = vi.hoisted(() => ({ showError: vi.fn() }));
vi.mock("../src/Toasts.tsx", async (original) => ({ ...(await original<object>()), showError: toasts.showError }));

import { loadGameLocale } from "../src/i18n/index.ts";
await loadGameLocale();
import { createActionSends } from "../src/actionSends.ts";
import { addAckListener, type GameTransport } from "../src/gameTransport.ts";
import { GameTransportProvider } from "../src/gameTransportContext.tsx";
import { Acknowledgements } from "../src/hud/Acknowledgements.tsx";
import { TellJokeDialog, type TellJoke } from "../src/hud/TellJokeDialog.tsx";
import { WritePostItDialog, type WritePostIt } from "../src/hud/WritePostItDialog.tsx";
import { ACK_WAIT_MS, requestReliably } from "../src/reliableSubmit.ts";
import { sampleState, sampleView } from "../src/designKit/sampleView.ts";

beforeEach(() => {
  vi.useFakeTimers();
  toasts.showError.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** A transport whose socket opens and closes on demand, recording what went out, and acking on demand. */
function fakeTransport() {
  const sent: (AckedClientMessage & { reqId?: string })[] = [];
  const listeners = new Set<() => void>();
  const ackListeners = new Map<string, Set<(error: string | undefined) => void>>();
  let open = true;
  let next = 0;
  const transport: GameTransport = {
    send: () => open,
    request(msg, reqId = `r${++next}`) {
      if (!open) return false;
      sent.push({ ...msg, reqId });
      return true;
    },
    isOpen: () => open,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onAck: (reqId, fn) => addAckListener(ackListeners, reqId, fn),
  };
  const setOpen = (value: boolean) => {
    open = value;
    for (const fn of [...listeners]) fn();
  };
  const ack = (reqId: string | undefined, error?: string) => {
    for (const fn of [...(ackListeners.get(reqId!) ?? [])]) fn(error);
  };
  return { transport, sent, setOpen, ack };
}

/** Lets settled promises run their callbacks. */
const flush = () => act(async () => {});

describe("tactical sends (#590)", () => {
  function setup() {
    const fake = fakeTransport();
    const refused = vi.fn<(code: string) => void>();
    const uncertain = vi.fn<() => void>();
    const sends = createActionSends(fake.transport, { refused, uncertain });
    return { ...fake, sends, refused, uncertain };
  }
  const search: AckedClientMessage = { type: "action", action: { type: "search" } as Action };

  it("clears a pending send on its success ack, with no notice", async () => {
    const { sends, sent, ack, refused, uncertain } = setup();
    const outcome = sends.send(search);
    expect(sent[0]?.reqId).toBeTruthy();
    ack(sent[0]!.reqId);
    await expect(outcome).resolves.toEqual({ ok: true });
    vi.advanceTimersByTime(ACK_WAIT_MS * 2);
    await flush();
    expect(refused).not.toHaveBeenCalled();
    expect(uncertain).not.toHaveBeenCalled();
  });

  it("shows a refusal's reason, not the uncertain warning", async () => {
    const { sends, sent, ack, refused, uncertain } = setup();
    const outcome = sends.send(search);
    ack(sent[0]!.reqId, "not_enough_ap");
    await outcome;
    expect(refused).toHaveBeenCalledExactlyOnceWith("not_enough_ap");
    expect(uncertain).not.toHaveBeenCalled();
  });

  it("warns once for several sends lost to one close, and never sends them again", async () => {
    const { sends, sent, setOpen, uncertain } = setup();
    const outcomes = [sends.send(search), sends.send({ type: "kube", op: "heal" } as AckedClientMessage), sends.send({ type: "clearQueue" })];
    act(() => setOpen(false));
    await Promise.all(outcomes);
    expect(uncertain).toHaveBeenCalledOnce();
    act(() => setOpen(true));
    vi.advanceTimersByTime(ACK_WAIT_MS * 2);
    await flush();
    expect(sent).toHaveLength(3);
    expect(uncertain).toHaveBeenCalledOnce();
  });

  it("warns once for several sends that time out one after another", async () => {
    const { sends, sent, uncertain } = setup();
    const outcomes = [sends.send(search)];
    vi.advanceTimersByTime(1000);
    outcomes.push(sends.send(search));
    vi.advanceTimersByTime(1000);
    outcomes.push(sends.send(search));
    vi.advanceTimersByTime(ACK_WAIT_MS);
    await Promise.all(outcomes);
    expect(uncertain).toHaveBeenCalledOnce();
    // Each press is its own request: the same action twice is two ids, so a second press is never swallowed.
    expect(new Set(sent.map((m) => m.reqId)).size).toBe(3);
  });

  it("warns again for a later loss once the first batch is over", async () => {
    const { sends, setOpen, uncertain } = setup();
    const first = sends.send(search);
    act(() => setOpen(false));
    await first;
    act(() => setOpen(true));
    const second = sends.send(search);
    act(() => setOpen(false));
    await second;
    expect(uncertain).toHaveBeenCalledTimes(2);
  });
});

describe("free-text action dialogs (#590)", () => {
  const joke: TellJoke = { type: "tell_joke", target: "p1", text: "" };
  const postIt: WritePostIt = { type: "write_post_it", item: "i1", text: "" };

  /** A dialog sending as GameView does for a form action: one attempt, waiting for the ack. */
  function renderDialog(kind: "joke" | "postIt") {
    const fake = fakeTransport();
    const onClose = vi.fn();
    const onAction = (action: Action) => requestReliably(fake.transport, { type: "action", action }, { resend: false });
    render(
      kind === "joke" ? (
        <TellJokeDialog offer={joke} listenerName="Jin Su" onClose={onClose} onAction={onAction} />
      ) : (
        <WritePostItDialog offer={postIt} onClose={onClose} onAction={onAction} />
      ),
    );
    const field = screen.getByRole("textbox") as HTMLTextAreaElement;
    const submit = screen.getByRole("button", { name: kind === "joke" ? "Tell it" : "Write it" });
    fireEvent.change(field, { target: { value: "Why did the spore cross the hull?" } });
    return { ...fake, onClose, field, submit };
  }

  for (const kind of ["joke", "postIt"] as const) {
    it(`${kind}: keeps the draft and shows the reason on a moderation or rate-limit refusal`, async () => {
      const { sent, ack, onClose, field, submit } = renderDialog(kind);
      for (const code of [kind === "joke" ? "joke_invalid" : "post_it_invalid", "too_many_messages"]) {
        fireEvent.click(submit);
        ack(sent.at(-1)!.reqId, code);
        await flush();
        expect(onClose).not.toHaveBeenCalled();
        expect(field.value).toBe("Why did the spore cross the hull?");
        expect(screen.getByRole("alert").textContent).toContain("Not sent.");
      }
    });

    it(`${kind}: keeps the draft on a timeout or a drop, and never resends after reconnecting`, async () => {
      const { sent, setOpen, onClose, field, submit } = renderDialog(kind);
      fireEvent.click(submit);
      expect(sent).toHaveLength(1);
      act(() => vi.advanceTimersByTime(ACK_WAIT_MS));
      await flush();
      expect(screen.getByRole("alert").textContent).toContain("didn't answer");
      fireEvent.click(submit);
      act(() => setOpen(false));
      await flush();
      expect(screen.getByRole("alert").textContent).toContain("connection dropped");
      act(() => setOpen(true));
      act(() => vi.advanceTimersByTime(ACK_WAIT_MS * 2));
      await flush();
      expect(sent).toHaveLength(2);
      expect(onClose).not.toHaveBeenCalled();
      expect(field.value).toBe("Why did the spore cross the hull?");
    });

    it(`${kind}: closes and clears only on a success ack`, async () => {
      const { sent, ack, onClose, field, submit } = renderDialog(kind);
      fireEvent.click(submit);
      expect((submit as HTMLButtonElement).disabled).toBe(true);
      expect(onClose).not.toHaveBeenCalled();
      ack(sent[0]!.reqId);
      await flush();
      expect(onClose).toHaveBeenCalledOnce();
      expect(field.value).toBe("");
    });

    it(`${kind}: closing mid-send clears the draft, and a failure that comes later is a notice`, async () => {
      const { sent, ack, onClose, field, submit } = renderDialog(kind);
      const cancel = () => fireEvent.click(screen.getByText("Cancel", { selector: "button" }));
      // Landed after closing: nothing to say, and nothing left to post again.
      fireEvent.click(submit);
      cancel();
      expect(onClose).toHaveBeenCalledOnce();
      expect(field.value).toBe("");
      ack(sent[0]!.reqId);
      await flush();
      expect(toasts.showError).not.toHaveBeenCalled();
      // Refused after closing: the reason as a notice, since the dialog is gone.
      fireEvent.change(field, { target: { value: "Another one" } });
      fireEvent.click(submit);
      cancel();
      expect(field.value).toBe("");
      ack(sent[1]!.reqId, "too_many_messages");
      await flush();
      expect(toasts.showError).toHaveBeenCalledOnce();
      expect(toasts.showError.mock.calls[0]![0]).toContain("Not sent.");
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it(`${kind}: closing after a refusal clears the draft`, async () => {
      const { sent, ack, field, submit } = renderDialog(kind);
      fireEvent.click(submit);
      ack(sent[0]!.reqId, "too_many_messages");
      await flush();
      expect(field.value).toBe("Why did the spore cross the hull?");
      fireEvent.click(screen.getByText("Cancel", { selector: "button" }));
      expect(field.value).toBe("");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(toasts.showError).not.toHaveBeenCalled();
    });
  }
});

describe("pop-up dismissals never warn (#590)", () => {
  const announcement: Announcement = { id: 1, text: "All hands", by: "p1", character: "jinsu", cycle: 1 };

  it("dismissing the announcement or the body-taken notice with no ack, then dropping, shows no notice", async () => {
    const fake = fakeTransport();
    const base = sampleView(sampleState());
    const views: PlayerView[] = [
      { ...base, announcement, you: { ...base.you, announcementSeen: undefined } },
      { ...base, you: { ...base.you, bodyTakenBy: "p1" } },
    ];
    for (const view of views) {
      render(
        <GameTransportProvider value={fake.transport}>
          <Acknowledgements view={view} />
        </GameTransportProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: /^(OK|I understand)$/ }));
      cleanup();
    }
    expect(fake.sent.map((m) => m.type)).toEqual(["seeAnnouncement", "acknowledgeTransfer"]);
    act(() => vi.advanceTimersByTime(ACK_WAIT_MS * 2));
    act(() => fake.setOpen(false));
    await flush();
    expect(toasts.showError).not.toHaveBeenCalled();
  });
});
