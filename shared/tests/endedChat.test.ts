import { describe, expect, it } from "vitest";
import { chatChannels, createChannel, roomChannel, sendChat } from "../src/chat.ts";
import { chatPageSource, createGame, viewFor } from "../src/rules.ts";
import { ANNOUNCEMENTS_CHANNEL, GRAVEYARD_CHANNEL, MUSH_CHANNEL, type GameState } from "../src/types.ts";
import { clone, giveITrackies, makeSeats, must, player, testConfig } from "./support.ts";

// Once the game has ended, chat is read-only: the living read what they could post to with an iTrackie, carried or not,
// and the dead keep what they read while dead (owner, 2026-12-19).

function ship(): GameState {
  const s = createGame(makeSeats(4), testConfig(), 42);
  for (const p of s.players) {
    p.room = "REFECTORY";
    p.role = "human";
  }
  player(s, "p0").role = "mush";
  player(s, "p3").room = "BRIDGE";
  s.phase = "playing";
  return s;
}

function ended(s: GameState): GameState {
  const out = clone(s);
  out.phase = "ended";
  return out;
}

describe("chat once the game has ended", () => {
  it("lets the living read global chat, the threads and Announcements without an iTrackie, and post nowhere", () => {
    // testConfig hands out no iTrackie, so global chat is closed while playing.
    const s = ship();
    expect(viewFor(s, "p1").readChannels).not.toContain("global");
    const e = ended(s);
    const view = viewFor(e, "p1");
    expect(view.readChannels).toEqual(expect.arrayContaining(["global", ANNOUNCEMENTS_CHANNEL, roomChannel("REFECTORY")]));
    expect(view.chatChannels).toEqual([]);
    expect(chatChannels(e, player(e, "p1"))).toEqual([]);
    expect(sendChat(e, "p1", "global", "hello").ok).toBe(false);
  });

  it("gives the Mush channel to a Mush only, and each private channel to its members only", () => {
    let s = giveITrackies(ship());
    s = must(createChannel(s, "p1", "secret"));
    const pc = s.channels[0]!.id;
    s = must(sendChat(s, "p1", pc, "between us"));
    const e = ended(s);
    expect(viewFor(e, "p0").readChannels).toContain(MUSH_CHANNEL);
    expect(viewFor(e, "p1").readChannels).not.toContain(MUSH_CHANNEL);
    expect(viewFor(e, "p1").readChannels).toContain(pc);
    expect(viewFor(e, "p2").readChannels).not.toContain(pc);
    expect(viewFor(e, "p2").chat.some((m) => m.text === "between us")).toBe(false);
    expect(chatPageSource(e, "p2", pc, 0)).toBeNull();
  });

  it("gives the living their own room's chat, not another room's", () => {
    let s = ship();
    s = must(sendChat(s, "p3", roomChannel("BRIDGE"), "on the bridge"));
    const e = ended(s);
    expect(viewFor(e, "p3").readChannels).toContain(roomChannel("BRIDGE"));
    expect(viewFor(e, "p1").readChannels).not.toContain(roomChannel("BRIDGE"));
    expect(viewFor(e, "p1").chat.some((m) => m.text === "on the bridge")).toBe(false);
  });

  it("lets the dead keep the graveyard and global chat, and keeps a dead human out of the Mush channel", () => {
    const s = ship();
    player(s, "p2").alive = false;
    const e = ended(s);
    const view = viewFor(e, "p2");
    expect(view.readChannels).toEqual(expect.arrayContaining([GRAVEYARD_CHANNEL, "global", ANNOUNCEMENTS_CHANNEL]));
    expect(view.readChannels).not.toContain(MUSH_CHANNEL);
    expect(view.chatChannels).toEqual([]);
  });
});
