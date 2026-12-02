import { describe, expect, it } from "vitest";
import { FEATURE_CHANNELS, type ChannelId } from "@mush2/shared";
import { featuresByActivity, lastActivity, readAllInFeature, threadsByActivity } from "../src/hud/chatTabs.ts";

const msg = (channel: string, cycle: number, at?: number) => ({ channel: channel as ChannelId, cycle, ...(at === undefined ? {} : { at }) });

describe("lastActivity", () => {
  it("keeps each channel's newest message, by cycle then time", () => {
    const last = lastActivity([msg("th-1", 3, 100), msg("th-1", 5, 50), msg("th-1", 5, 40), msg("th-2", 2)]);
    expect(last.get("th-1" as ChannelId)).toEqual({ cycle: 5, at: 50 });
    expect(last.get("th-2" as ChannelId)).toEqual({ cycle: 2, at: 0 });
  });
});

describe("threadsByActivity", () => {
  const thread = (id: string, cycle: number) => ({ id: id as `th-${string}`, cycle });

  it("puts the most recently posted-in thread first", () => {
    const threads = [thread("th-a", 1), thread("th-b", 2), thread("th-c", 3)];
    const last = lastActivity([msg("th-a", 9), msg("th-b", 4), msg("th-c", 4, 10)]);
    expect(threadsByActivity(threads, last).map((th) => th.id)).toEqual(["th-a", "th-c", "th-b"]);
  });

  it("ranks a thread with no messages by the cycle it was started in, and ties to the newer thread", () => {
    const threads = [thread("th-a", 2), thread("th-b", 5), thread("th-c", 5)];
    const last = lastActivity([msg("th-a", 3)]);
    expect(threadsByActivity(threads, last).map((th) => th.id)).toEqual(["th-c", "th-b", "th-a"]);
  });
});

describe("featuresByActivity", () => {
  it("keeps the default order with no messages", () => {
    expect(featuresByActivity(new Map())).toEqual([...FEATURE_CHANNELS]);
  });

  it("puts active features first, counting their shared entries", () => {
    const order = featuresByActivity(lastActivity([msg("botany", 2), msg("sp-1", 7), msg("research", 4)]));
    expect(order.slice(0, 3)).toEqual(["astrophysics", "research", "botany"]);
    expect(order.slice(3)).toEqual(FEATURE_CHANNELS.filter((f) => !["astrophysics", "research", "botany"].includes(f)));
  });
});

describe("readAllInFeature", () => {
  const view = { readChannels: ["botany", "astrophysics", "sp-1", "sp-2", "research"] as ChannelId[], chatCounts: { botany: 3, astrophysics: 2, "sp-1": 4, "sp-2": 1, research: 6 } };

  it("marks only the open feature and its shared entries", () => {
    expect(readAllInFeature(view, "astrophysics", null)).toEqual({ astrophysics: 2, "sp-1": 4, "sp-2": 1 });
  });

  it("marks only the picked shared entry", () => {
    expect(readAllInFeature(view, "astrophysics", "sp-2" as ChannelId)).toEqual({ "sp-2": 1 });
  });
});
