// Reliable form submissions (#589): the server's answer reaches the form, one resend across a reconnect with the same
// `reqId`, a lost answer's `reqId` reused by an identical resubmit, and the stand-in transport answering at once.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameClientMessage } from "@mush2/shared";
import { addAckListener, type GameTransport } from "../src/gameTransport.ts";
import { sendTransport } from "../src/gameTransportContext.tsx";
import { ACK_WAIT_MS, RESEND_DEADLINE_MS, requestReliably, type SubmitOutcome } from "../src/reliableSubmit.ts";

afterEach(() => vi.useRealTimers());

/** A transport whose socket opens and closes on demand, recording what went out and acking on demand. */
function fakeTransport() {
  const sent: (GameClientMessage & { reqId?: string })[] = [];
  const listeners = new Set<() => void>();
  const acks = new Map<string, Set<(error: string | undefined) => void>>();
  let open = true;
  let fresh = 0;
  const transport: GameTransport = {
    send: () => open,
    request(msg, reqId = `fresh-${fresh++}`) {
      if (!open) return false;
      sent.push({ ...msg, reqId });
      return true;
    },
    isOpen: () => open,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onAck: (reqId, fn) => addAckListener(acks, reqId, fn),
  };
  const setOpen = (next: boolean) => {
    open = next;
    for (const fn of [...listeners]) fn();
  };
  const ack = (reqId: string, error?: string) => {
    for (const fn of [...(acks.get(reqId) ?? [])]) fn(error);
  };
  return { transport, sent, setOpen, ack };
}

const announce: GameClientMessage = { type: "announce", text: "Meeting at the bridge", source: "itrackie" };

/** Whether `p` has settled yet, and with what. */
function watch(p: Promise<SubmitOutcome>) {
  const state: { outcome?: SubmitOutcome } = {};
  void p.then((o) => (state.outcome = o));
  return state;
}

describe("requestReliably (#589)", () => {
  it("resolves with the ack, or the refusal it carries", async () => {
    const { transport, sent, ack } = fakeTransport();
    const ok = requestReliably(transport, announce);
    ack(sent[0]!.reqId!);
    expect(await ok).toEqual({ ok: true });
    const refused = requestReliably(transport, announce);
    ack(sent[1]!.reqId!, "cant_announce");
    expect(await refused).toEqual({ ok: false, failure: { error: "cant_announce" } });
    // An answered message is never resent with its old id.
    expect(sent[1]!.reqId).not.toBe(sent[0]!.reqId);
  });

  it("resends once, with the same reqId, when the socket comes back before the deadline", async () => {
    vi.useFakeTimers();
    const { transport, sent, setOpen, ack } = fakeTransport();
    const p = watch(requestReliably(transport, announce));
    setOpen(false);
    setOpen(true);
    expect(sent.map((m) => m.reqId)).toEqual([sent[0]!.reqId, sent[0]!.reqId]);
    setOpen(false);
    setOpen(true);
    expect(sent).toHaveLength(2);
    ack(sent[0]!.reqId!);
    await vi.advanceTimersByTimeAsync(0);
    expect(p.outcome).toEqual({ ok: true });
  });

  it("sends a message that couldn't go out when the socket opens, and fails offline or on timeout at the deadline", async () => {
    vi.useFakeTimers();
    const { transport, sent, setOpen } = fakeTransport();
    setOpen(false);
    const offline = watch(requestReliably(transport, announce));
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(RESEND_DEADLINE_MS);
    expect(offline.outcome).toEqual({ ok: false, failure: { lost: "offline" } });

    const slow = watch(requestReliably(transport, { type: "shareProjects" }));
    setOpen(true);
    expect(sent).toEqual([expect.objectContaining({ type: "shareProjects" })]);
    await vi.advanceTimersByTimeAsync(RESEND_DEADLINE_MS);
    expect(slow.outcome).toEqual({ ok: false, failure: { lost: "timeout" } });
  });

  it("reuses an unanswered message's reqId for the same message, and mints a new one when it changed", async () => {
    vi.useFakeTimers();
    const { transport, sent, ack } = fakeTransport();
    const first = watch(requestReliably(transport, announce));
    await vi.advanceTimersByTimeAsync(RESEND_DEADLINE_MS);
    expect(first.outcome).toEqual({ ok: false, failure: { lost: "timeout" } });
    // Resubmitted unchanged: the server acks it again if the first landed, never applying it twice.
    void requestReliably(transport, announce);
    expect(sent[1]!.reqId).toBe(sent[0]!.reqId);
    ack(sent[1]!.reqId!);
    await vi.advanceTimersByTimeAsync(0);
    // Changed: a new submission.
    void requestReliably(transport, { ...announce, text: "Meeting in the kitchen" });
    expect(sent[2]!.reqId).not.toBe(sent[0]!.reqId);
    // Acked: forgotten, so the same text later is a new announcement.
    void requestReliably(transport, announce);
    expect(sent[3]!.reqId).not.toBe(sent[0]!.reqId);
  });

  it("without reuse: mints a fresh reqId after a lost answer (non-idempotent toggles), still resending once per attempt", async () => {
    vi.useFakeTimers();
    const { transport, sent, setOpen } = fakeTransport();
    const toggle: GameClientMessage = { type: "toggleCheckbox", channel: "global", seq: 0, line: 0 };
    const first = watch(requestReliably(transport, toggle, { reuse: false }));
    setOpen(false);
    setOpen(true);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.reqId).toBe(sent[0]!.reqId);
    await vi.advanceTimersByTimeAsync(RESEND_DEADLINE_MS);
    expect(first.outcome).toEqual({ ok: false, failure: { lost: "timeout" } });
    // A second click after a lost ack must get a new reqId so an intentional untick isn't deduplicated.
    void requestReliably(transport, toggle, { reuse: false });
    expect(sent[2]!.reqId).not.toBe(sent[0]!.reqId);
  });

  it("without resend: one attempt, failing at once when the socket isn't open or as it closes", async () => {
    vi.useFakeTimers();
    const { transport, sent, setOpen } = fakeTransport();
    const dropped = watch(requestReliably(transport, announce, { resend: false }));
    setOpen(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(dropped.outcome).toEqual({ ok: false, failure: { lost: "offline" } });
    setOpen(true);
    expect(sent).toHaveLength(1);
    setOpen(false);
    expect(await requestReliably(transport, { type: "shareProjects" }, { resend: false })).toEqual({ ok: false, failure: { lost: "offline" } });
    setOpen(true);
    const silent = watch(requestReliably(transport, { type: "shareProjects" }, { resend: false }));
    await vi.advanceTimersByTimeAsync(ACK_WAIT_MS);
    expect(silent.outcome).toEqual({ ok: false, failure: { lost: "timeout" } });
  });

  it("over a plain send (the design kit, `<GameView send={spy} />`), succeeds as soon as it went out", async () => {
    const send = vi.fn();
    expect(await requestReliably(sendTransport(send), announce)).toEqual({ ok: true });
    expect(send).toHaveBeenCalledWith({ ...announce, reqId: expect.any(String) });
  });
});
