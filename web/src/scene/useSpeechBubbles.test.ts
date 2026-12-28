// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { roomChannel, type ChannelId, type ChatLine } from "@mush2/shared";
import { useSpeechBubbles } from "./useSpeechBubbles.ts";

const line = (channel: ChannelId, seq: number, from = "p1"): ChatLine => ({ seq, cycle: 0, channel, from, isBot: false, text: `m${seq}` });
const WITH: readonly ChannelId[] = ["global", "room:bridge" as ChannelId];
const WITHOUT: readonly ChannelId[] = ["room:bridge" as ChannelId];

describe("useSpeechBubbles", () => {
  it("pops a message that arrives live", () => {
    const { result, rerender } = renderHook(({ chat, readable }) => useSpeechBubbles(chat, readable), {
      initialProps: { chat: [line("global", 0)], readable: WITH },
    });
    expect(result.current.size).toBe(0);
    rerender({ chat: [line("global", 0), line("global", 1)], readable: WITH });
    expect(result.current.get("p1")?.map((b) => b.text)).toEqual(["m1"]);
  });

  it("doesn't pop global history when an iTrackie is picked up again", () => {
    const { result, rerender } = renderHook(({ chat, readable }) => useSpeechBubbles(chat, readable), {
      initialProps: { chat: [line("global", 0)], readable: WITH },
    });
    // Dropped: global leaves the view; messages are posted meanwhile.
    rerender({ chat: [], readable: WITHOUT });
    // Picked up: the view brings global back with what was posted meanwhile.
    rerender({ chat: [line("global", 0), line("global", 1), line("global", 2)], readable: WITH });
    expect(result.current.size).toBe(0);
    // A message after that is live again.
    rerender({ chat: [line("global", 0), line("global", 1), line("global", 2), line("global", 3)], readable: WITH });
    expect(result.current.get("p1")?.map((b) => b.text)).toEqual(["m3"]);
  });

  describe("in a replay", () => {
    const at = (...seqs: number[]) => seqs.map((seq) => ({ ...line(roomChannel("BRIDGE"), seq), at: seq * 10 }));
    const READS = [roomChannel("BRIDGE")];
    type Props = { chat: ChatLine[]; snap: boolean; landedAt?: number };
    const hook = (chat: ChatLine[]) => renderHook((p: Props) => useSpeechBubbles(p.chat, READS, true, p.snap, p.landedAt), { initialProps: { chat, snap: true } as Props });
    const texts = (r: { current: ReturnType<typeof useSpeechBubbles> }) => r.current.get("p1")?.map((b) => b.text);

    it("clears on a jump, pops none of what it passed, and pops a stretch again, for its full time, when played again", () => {
      vi.useFakeTimers();
      try {
        const { result, rerender } = hook(at(0));
        rerender({ chat: at(0, 1), snap: false });
        expect(texts(result)).toEqual(["m1"]);
        act(() => void vi.advanceTimersByTime(3000));
        rerender({ chat: at(0), snap: true });
        expect(result.current.size).toBe(0);
        rerender({ chat: at(0, 1), snap: false });
        act(() => void vi.advanceTimersByTime(3000));
        expect(texts(result)).toEqual(["m1"]);
        rerender({ chat: at(0, 1, 2, 3), snap: true });
        expect(result.current.size).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("pops only what the next stop wrote when steps were passed over", () => {
      const { result, rerender } = hook(at(0));
      rerender({ chat: at(0, 1), snap: false });
      rerender({ chat: at(0, 1, 2, 3), snap: true, landedAt: 30 });
      expect(texts(result)).toEqual(["m1", "m3"]);
    });
  });
});
