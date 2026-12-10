import { describe, expect, it } from "vitest";
import { FEATURE_CHANNELS, GRAVEYARD_CHANNEL, MUSH_CHANNEL, roomChannel, type ChannelId, type SharedPlanetId } from "@mush2/shared";
import { hasAnyUnreadMention, lastActivity, mentionsByFeature, mentionsByTab, readAllInFeature, threadsTabRows, type ThreadsTabRow } from "../src/hud/chatTabs.ts";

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
  const planet = (id: `sp-${string}`, stale = false) => ({ id: id as SharedPlanetId, stale });
  const key = (r: ThreadsTabRow<{ id: string }, { id: string }>) => r.kind === "thread" ? r.thread.id : r.kind === "planet" ? r.planet.id : r.feature;

  it("interleaves threads, features and planets by activity, unposted features last in their usual order", () => {
    const threads = [thread("th-a", 1), thread("th-b", 4)];
    const rows = threadsTabRows(threads, lastActivity([msg("botany", 3), msg("sp-1", 6), msg("th-a", 5)]), [planet("sp-1"), planet("sp-2")]).map(key);
    expect(rows.slice(0, 4)).toEqual(["sp-1", "th-a", "th-b", "botany"]);
    expect(rows.slice(4)).toEqual([...FEATURE_CHANNELS.filter((f) => f !== "astrophysics" && f !== "botany"), "sp-2"]);
  });

  it("lists each planet still applicable as its own row, never Astrophysics itself (#675)", () => {
    const rows = threadsTabRows([], lastActivity([msg("sp-1", 2), msg("sp-2", 3)]), [planet("sp-1"), planet("sp-2", true)]).map(key);
    expect(rows).toContain("sp-1");
    expect(rows).not.toContain("sp-2");
    expect(rows).not.toContain("astrophysics");
  });

  it("puts a thread before a feature at the same moment, and newer threads first", () => {
    const rows = threadsTabRows([thread("th-a", 2), thread("th-b", 2)], lastActivity([msg("research", 2)])).map(key);
    expect(rows.slice(0, 3)).toEqual(["th-b", "th-a", "research"]);
  });
});

describe("mention alerts by tab and feature (#637)", () => {
  const room = roomChannel("BRIDGE");
  const view = {
    readChannels: [room, "global", "th-1", "botany", "sp-1", "sr-1", "pc-1", MUSH_CHANNEL, GRAVEYARD_CHANNEL] as ChannelId[],
    chatUnheard: { global: [[0, 1]] as const },
    you: {
      mentions: {
        [room]: [1],
        global: [0, 3],
        "sp-1": [2],
        "sr-1": [0],
        "pc-1": [4],
        [MUSH_CHANNEL]: [0],
        [GRAVEYARD_CHANNEL]: [1],
      },
    },
  };

  it("flags every tab and feature holding an unread mention", () => {
    const snap = { read: {}, local: {} };
    expect(mentionsByTab(view, snap)).toEqual({
      room: true,
      announcements: false,
      global: true,
      threads: true,
      private: true,
      mush: true,
      graveyard: true,
    });
    expect(mentionsByFeature(view, snap)).toEqual({ astrophysics: true, expeditions: true });
    expect(hasAnyUnreadMention(view, snap)).toBe(true);
  });

  it("clears a channel when its mentions are read locally or unheard, leaving older unread mentions active", () => {
    // Global has seq 0 (unheard) and seq 3 (read locally) -> cleared.
    const snap = {
      read: { [room]: 2, "sp-1": 3, "sr-1": 1, "pc-1": 5, [MUSH_CHANNEL]: 1, [GRAVEYARD_CHANNEL]: 2 },
      local: { global: [3] },
    };
    expect(mentionsByTab(view, snap)).toEqual({
      room: false,
      announcements: false,
      global: false,
      threads: false,
      private: false,
      mush: false,
      graveyard: false,
    });
    expect(mentionsByFeature(view, snap)).toEqual({});
    expect(hasAnyUnreadMention(view, snap)).toBe(false);
  });
});
