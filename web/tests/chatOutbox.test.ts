// The chat outbox (#588): delivery of chat from Send until acked, across refusals, timeouts and reconnects.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { roomChannel, type GameClientMessage } from "@mush2/shared";
import { createChatOutbox, DELIVERED_MS, ITRACKIE_DEADLINE_MS, ROOM_ACK_MS } from "../src/chatOutbox.ts";

type Sent = GameClientMessage & { reqId?: string };

function setup() {
  const sent: Sent[] = [];
  let open = true;
  const transport = {
    isOpen: () => open,
    request: (msg: GameClientMessage, reqId?: string) => {
      if (!open) return false;
      sent.push({ ...msg, ...(reqId !== undefined && { reqId }) });
      return true;
    },
  };
  const outbox = createChatOutbox(transport);
  const setOpen = (next: boolean) => {
    open = next;
    outbox.connectionChanged();
  };
  return { outbox, sent, setOpen };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("chat outbox", () => {
  it("sends with a reqId and holds the message until its ack", () => {
    const { outbox, sent } = setup();
    outbox.submit("global", "hello", "p2");
    expect(sent).toEqual([{ type: "chat", channel: "global", text: "hello", as: "p2", reqId: expect.any(String) }]);
    const [item] = outbox.items("global");
    expect(item).toMatchObject({ text: "hello", as: "p2", status: "pending", id: sent[0]?.reqId });
    expect(outbox.ack(item?.id ?? "")).toBe(true);
    outbox.viewArrived();
    expect(outbox.items("global")).toEqual([]);
  });

  it("keeps an acked message until the next view, so it never vanishes for a frame before its view shows it", () => {
    const { outbox, sent, setOpen } = setup();
    outbox.submit(roomChannel("bridge"), "psst");
    outbox.ack(sent[0]?.reqId ?? "");
    const kept = outbox.items(roomChannel("bridge"));
    expect(kept).toMatchObject([{ text: "psst", status: "pending" }]);
    // Delivered: a disconnect no longer fails it.
    setOpen(false);
    vi.advanceTimersByTime(DELIVERED_MS - 1);
    expect(outbox.items(roomChannel("bridge"))).toBe(kept);
    outbox.viewArrived();
    expect(outbox.items(roomChannel("bridge"))).toEqual([]);
  });

  it("removes an acked message anyway when no view follows its ack", () => {
    const { outbox, sent } = setup();
    outbox.submit("global", "hi");
    outbox.ack(sent[0]?.reqId ?? "");
    vi.advanceTimersByTime(DELIVERED_MS - 1);
    expect(outbox.items("global")).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(outbox.items("global")).toEqual([]);
  });

  it("ignores acks that aren't its own", () => {
    const { outbox } = setup();
    expect(outbox.ack("someone-elses")).toBe(false);
  });

  it("fails on a refusal and never retries it by itself", () => {
    const { outbox, sent, setOpen } = setup();
    outbox.submit("global", "too much");
    const id = sent[0]?.reqId ?? "";
    outbox.ack(id, "too_many_messages");
    expect(outbox.items("global")).toMatchObject([{ status: "failed", failure: { error: "too_many_messages" } }]);
    setOpen(false);
    setOpen(true);
    vi.advanceTimersByTime(ITRACKIE_DEADLINE_MS * 2);
    expect(sent).toHaveLength(1);
    expect(outbox.items("global")).toMatchObject([{ status: "failed", failure: { error: "too_many_messages" } }]);
  });

  it("resends iTrackie chat with the same reqId across reconnects, then fails 15 s after Send", () => {
    const { outbox, sent, setOpen } = setup();
    outbox.submit("global", "hi");
    const id = sent[0]?.reqId;
    setOpen(false);
    expect(outbox.items("global")[0]?.status).toBe("pending");
    setOpen(true);
    expect(sent.map((m) => m.reqId)).toEqual([id, id]);
    vi.advanceTimersByTime(ITRACKIE_DEADLINE_MS - 1);
    setOpen(false);
    setOpen(true);
    expect(sent.map((m) => m.reqId)).toEqual([id, id, id]);
    vi.advanceTimersByTime(1);
    expect(outbox.items("global")).toMatchObject([{ status: "failed", failure: { lost: "timeout" } }]);
    setOpen(false);
    setOpen(true);
    expect(sent).toHaveLength(3);
  });

  it("sends iTrackie chat submitted while closed when the socket opens", () => {
    const { outbox, sent, setOpen } = setup();
    setOpen(false);
    outbox.submit("global", "later");
    expect(sent).toEqual([]);
    setOpen(true);
    expect(sent).toMatchObject([{ text: "later" }]);
  });

  it("resends pending messages in the order sent", () => {
    const { outbox, sent, setOpen } = setup();
    outbox.submit("global", "one");
    outbox.submit("mush", "two");
    outbox.submit("global", "three");
    sent.length = 0;
    setOpen(false);
    setOpen(true);
    expect(sent.map((m) => (m.type === "chat" ? m.text : ""))).toEqual(["one", "two", "three"]);
  });

  it("fails verbal room chat on disconnect and never resends it", () => {
    const { outbox, sent, setOpen } = setup();
    outbox.submit(roomChannel("bridge"), "psst");
    setOpen(false);
    expect(outbox.items(roomChannel("bridge"))).toMatchObject([{ status: "failed", failure: { lost: "offline" } }]);
    setOpen(true);
    expect(sent).toHaveLength(1);
  });

  it("fails verbal room chat at once when the socket is closed", () => {
    const { outbox, sent, setOpen } = setup();
    setOpen(false);
    outbox.submit(roomChannel("bridge"), "psst");
    expect(sent).toEqual([]);
    expect(outbox.items(roomChannel("bridge"))).toMatchObject([{ status: "failed", failure: { lost: "offline" } }]);
  });

  it("fails verbal room chat whose ack doesn't come in 5 s", () => {
    const { outbox } = setup();
    outbox.submit(roomChannel("bridge"), "psst");
    vi.advanceTimersByTime(ROOM_ACK_MS - 1);
    expect(outbox.items(roomChannel("bridge"))[0]?.status).toBe("pending");
    vi.advanceTimersByTime(1);
    expect(outbox.items(roomChannel("bridge"))).toMatchObject([{ status: "failed", failure: { lost: "timeout" } }]);
  });

  it("removes a failed message whose ack comes late: it landed after all", () => {
    const { outbox, sent } = setup();
    outbox.submit(roomChannel("bridge"), "psst");
    vi.advanceTimersByTime(ROOM_ACK_MS);
    outbox.ack(sent[0]?.reqId ?? "");
    // No "Not sent" while it waits for the view that shows it.
    expect(outbox.items(roomChannel("bridge"))).toMatchObject([{ status: "pending", failure: undefined }]);
    outbox.viewArrived();
    expect(outbox.items(roomChannel("bridge"))).toEqual([]);
  });

  it("Retry resends with the failed message's reqId", () => {
    const { outbox, sent } = setup();
    outbox.submit("global", "again");
    const id = sent[0]?.reqId ?? "";
    outbox.ack(id, "cant_post");
    outbox.retry(id);
    expect(sent.map((m) => m.reqId)).toEqual([id, id]);
    expect(outbox.items("global")).toMatchObject([{ id, status: "pending" }]);
    expect(outbox.items("global")[0]?.failure).toBeUndefined();
  });

  it("Edit takes a failed message out and returns it, Radio Piracy target included", () => {
    const { outbox, sent } = setup();
    outbox.submit("global", "spoof", "p2");
    const id = sent[0]?.reqId ?? "";
    expect(outbox.edit(id)).toBeUndefined(); // pending: nothing to edit yet
    outbox.ack(id, "cant_post");
    expect(outbox.edit(id)).toMatchObject({ text: "spoof", as: "p2", channel: "global" });
    expect(outbox.items("global")).toEqual([]);
  });

  it("tells only the changed channel, keeping each list's identity until it changes", () => {
    const { outbox } = setup();
    const global = vi.fn();
    const mush = vi.fn();
    outbox.subscribe("global", global);
    outbox.subscribe("mush", mush);
    outbox.submit("global", "hi");
    expect(global).toHaveBeenCalledTimes(1);
    expect(mush).not.toHaveBeenCalled();
    expect(outbox.items("global")).toBe(outbox.items("global"));
    expect(outbox.items("mush")).toBe(outbox.items("botany"));
  });
});
