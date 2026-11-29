import { describe, expect, it } from "vitest";
import { chatChannels, isRoomChannel, readChannels, roomChannel, roomChannelId, roomFromChannel, sendChat } from "../src/chat.ts";
import { chatReadFor, mergeChatRead } from "../src/chatRead.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { deface } from "../src/log.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { activeHack, placeHack, readableFrom, spoofChat } from "../src/radioPiracy.ts";
import { chatPageSource, chatPageView, createGame, viewFor } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, must, nextCycle, player, testConfig } from "./support.ts";

const LAB = "LABORATORY";
const REFECTORY = "REFECTORY";

function ship(startInventory: string[] = []): GameState {
  const s = createGame(makeSeats(3), testConfig({ startInventory }), 1, { p0: "mush" });
  player(s, "p0").room = LAB;
  player(s, "p1").room = LAB;
  player(s, "p2").room = REFECTORY;
  return s;
}

describe("room chat", () => {
  it("works without an iTrackie for living players in their current room only", () => {
    const s = ship([]);
    const labCh = roomChannel(LAB);
    const refCh = roomChannel(REFECTORY);

    expect(isRoomChannel(labCh)).toBe(true);
    expect(roomFromChannel(labCh)).toBe(LAB);
    expect(chatChannels(s, player(s, "p1"))).toEqual([labCh]);
    expect(readChannels(s, player(s, "p1"))).toEqual([labCh]);

    const posted = must(sendChat(s, "p1", labCh, "hello lab"));
    expect(viewFor(posted, "p0").chat.map((m) => m.text)).toEqual(["hello lab"]);
    expect(viewFor(posted, "p1").chat.map((m) => m.text)).toEqual(["hello lab"]);
    // p2 is in another room: neither sees the message nor its count, and cannot post there.
    expect(viewFor(posted, "p2").chat).toEqual([]);
    expect(viewFor(posted, "p2").chatCounts[labCh]).toBeUndefined();
    expect(sendChat(posted, "p2", labCh, "from afar")).toEqual({ ok: false, error: "cant_post" });

    // p2 can post in their own room without an iTrackie; p1 does not see it.
    const refPosted = must(sendChat(posted, "p2", refCh, "hello refectory"));
    expect(viewFor(refPosted, "p2").chat.map((m) => m.text)).toEqual(["hello refectory"]);
    expect(viewFor(refPosted, "p1").chat.map((m) => m.text)).toEqual(["hello lab"]);
  });

  it("shows all prior room chat upon entering a room, even past the room log window", () => {
    let s = ship([]);
    const labCh = roomChannel(LAB);
    s = must(sendChat(s, "p1", labCh, "early message"));
    for (let i = 0; i < s.config.logWindow.cycles + 3; i++) s = nextCycle(s);
    // p2 enters the lab many cycles later and sees the full room chat history.
    player(s, "p2").room = LAB;
    expect(viewFor(s, "p2").chat.filter((m) => m.channel === labCh).map((m) => m.text)).toEqual(["early message"]);
  });

  it("hides room chat from dead players and blocks posting", () => {
    let s = ship([ITRACKIE_ITEM]);
    const labCh = roomChannel(LAB);
    s = must(sendChat(s, "p1", labCh, "spoken aloud"));
    player(s, "p0").alive = false;

    expect(readChannels(s, player(s, "p0"))).not.toContain(labCh);
    expect(chatChannels(s, player(s, "p0"))).not.toContain(labCh);
    expect(viewFor(s, "p0").chat.filter((m) => m.channel === labCh)).toEqual([]);
    expect(sendChat(s, "p0", labCh, "ghost")).toEqual({ ok: false, error: "cant_post" });
  });

  it("is immune to Defacer clearing the room log", () => {
    let s = ship([]);
    const labCh = roomChannel(LAB);
    s = must(sendChat(s, "p1", labCh, "still here"));
    deface(s, LAB);

    expect(viewFor(s, "p1").chat.filter((m) => m.channel === labCh).map((m) => m.text)).toEqual(["still here"]);
  });

  it("is immune to Radio Piracy (cannot be tapped or spoofed)", () => {
    let s = ship([ITRACKIE_ITEM]);
    player(s, "p0").mushSkills.push("radio_piracy");
    placeHack(s, player(s, "p0"), "p2");
    const refCh = roomChannel(REFECTORY);

    const hack = activeHack(s, player(s, "p0"));
    expect(hack).not.toBeNull();
    expect(hack!.channels).not.toContain(refCh);
    expect(readableFrom(s, player(s, "p0")).has(refCh)).toBe(false);
    expect(spoofChat(s, "p0", refCh, "fake verbal")).toEqual({ ok: false, error: "cant_post" });

    s = must(sendChat(s, "p2", refCh, "private room talk"));
    expect(viewFor(s, "p0").chat.filter((m) => m.channel === refCh)).toEqual([]);
  });

  it("respects speech and hearing modifiers (Torn Tongue, Missing Teeth, Deaf, Comatose)", () => {
    let s = ship([]);
    const labCh = roomChannel(LAB);

    // Torn Tongue blocks speaking.
    player(s, "p1").modifiers.push("torn_tongue_injury");
    expect(sendChat(s, "p1", labCh, "cannot speak")).toEqual({ ok: false, error: "cant_speak" });
    player(s, "p1").modifiers = player(s, "p1").modifiers.filter((m) => m !== "torn_tongue_injury");

    // Deaf listener misses another player's room chat.
    player(s, "p0").modifiers.push("damaged_ears_injury");
    s = must(sendChat(s, "p1", labCh, "quietly"));
    expect(viewFor(s, "p0").chat.filter((m) => m.channel === labCh)).toEqual([]);
    expect(viewFor(s, "p1").chat.filter((m) => m.channel === labCh).map((m) => m.text)).toEqual(["quietly"]);

    // Comatose player sees nothing and permanently misses messages spoken during coma.
    player(s, "p0").modifiers = player(s, "p0").modifiers.filter((m) => m !== "damaged_ears_injury");
    player(s, "p0").comaUntil = s.cycle + 2;
    s = must(sendChat(s, "p1", labCh, "during coma"));
    expect(viewFor(s, "p0").chat).toEqual([]);
    player(s, "p0").comaUntil = undefined;
    expect(viewFor(s, "p0").chat.filter((m) => m.channel === labCh).map((m) => m.text)).toEqual([]);
  });

  it("prevents probing other rooms via chatPage and chatRead", () => {
    let s = ship([]);
    const labCh = roomChannel(LAB);
    s = must(sendChat(s, "p1", labCh, "secret in lab"));

    expect(chatPageSource(s, "p2", labCh, 0)).toBeNull();
    expect(chatPageView(s, "p2", labCh, 0)).toBeNull();
    expect(chatPageSource(s, "p1", labCh, 0)).toBe("state");

    const merged = mergeChatRead(s, player(s, "p2"), {}, { [labCh]: 5 });
    expect(merged.raised).toEqual({});
    expect(chatReadFor(s, player(s, "p2"), { [labCh]: 5 })).toEqual({});
  });

  it("parses valid room channels in protocol and rejects malformed ones", () => {
    expect(roomChannelId("room-LABORATORY")).toBe("room-LABORATORY");
    expect(roomChannelId("room-bad:colon")).toBeNull();
    expect(roomChannelId("room-")).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "chat", channel: "room-LABORATORY", text: "hi" }))).toEqual({
      type: "chat",
      channel: "room-LABORATORY",
      text: "hi",
    });
    expect(parseGameMessage(JSON.stringify({ type: "chat", channel: "room-bad:id", text: "hi" }))).toBeNull();
  });
});
