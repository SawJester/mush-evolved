// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ChannelId, ChatLine } from "@mush2/shared";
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
});
