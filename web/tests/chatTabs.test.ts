import { describe, expect, it } from "vitest";
import { FEATURE_CHANNELS, type ChannelId } from "@mush2/shared";
import { lastActivity, readAllInFeature, threadsTabRows } from "../src/hud/chatTabs.ts";

const msg = (channel: string, cycle: number, at?: number) => ({ channel: channel as ChannelId, cycle, ...(at === undefined ? {} : { at }) });

describe("lastActivity", () => {
  it("keeps each channel's newest message, by cycle then time", () => {
    const last = lastActivity([msg("th-1", 3, 100), msg("th-1", 5, 50), msg("th-1", 5, 40), msg("th-2", 2)]);
    expect(last.get("th-1" as ChannelId)).toEqual({ cycle: 5, at: 50 });
    expect(last.get("th-2" as ChannelId)).toEqual({ cycle: 2, at: 0 });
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

describe("threadsTabRows", () => {
  const thread = (id: `th-${string}`, cycle: number) => ({ id, cycle });
  const key = (r: ReturnType<typeof threadsTabRows>[number]) => (r.kind === "thread" ? r.thread.id : r.feature);

  it("interleaves threads and features by activity, unposted features last in their usual order", () => {
    const threads = [thread("th-a", 1), thread("th-b", 4)];
    const rows = threadsTabRows(threads, lastActivity([msg("botany", 3), msg("sp-1", 6), msg("th-a", 5)])).map(key);
    expect(rows.slice(0, 4)).toEqual(["astrophysics", "th-a", "th-b", "botany"]);
    expect(rows.slice(4)).toEqual(FEATURE_CHANNELS.filter((f) => f !== "astrophysics" && f !== "botany"));
  });

  it("puts a thread before a feature at the same moment, and newer threads first", () => {
    const rows = threadsTabRows([thread("th-a", 2), thread("th-b", 2)], lastActivity([msg("research", 2)])).map(key);
    expect(rows.slice(0, 3)).toEqual(["th-b", "th-a", "research"]);
  });
});
