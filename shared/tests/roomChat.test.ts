import { describe, expect, it } from "vitest";
import { CHAT_PAGE, chatChannels, chatPageKey, isRoomChannel, readChannels, roomChannel, roomChannelId, roomFromChannel, sendChat, takeChatOutbox } from "../src/chat.ts";
import { chatReadFor, mergeChatRead } from "../src/chatRead.ts";
import { searchChatNow } from "../src/chatSearch.ts";
import { killPlayer } from "../src/death.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { deface, logPrivate, logPublic } from "../src/log.ts";
import { logReadFor, mergeLogRead } from "../src/logRead.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { activeHack, placeHack, readableFrom, spoofChat } from "../src/radioPiracy.ts";
import { chatPageSource, chatPageView, createGame, viewFor } from "../src/rules.ts";
import type { ChatMessage, GameState } from "../src/types.ts";
import { iTrackieOf, makeSeats, must, nextCycle, player, testConfig } from "./support.ts";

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

  it("hides room chat from legacy dead players without a cutoff and blocks posting", () => {
    let s = ship([ITRACKIE_ITEM]);
    const labCh = roomChannel(LAB);
    s = must(sendChat(s, "p1", labCh, "spoken aloud"));
    player(s, "p0").alive = false;

    expect(readChannels(s, player(s, "p0"))).not.toContain(labCh);
    expect(chatChannels(s, player(s, "p0"))).not.toContain(labCh);
    expect(viewFor(s, "p0").chat.filter((m) => m.channel === labCh)).toEqual([]);
    expect(sendChat(s, "p0", labCh, "ghost")).toEqual({ ok: false, error: "cant_post" });
  });

  it("freezes the death room's chat, log, and own private lines at death (#605)", () => {
    let s = ship([ITRACKIE_ITEM]);
    const labCh = roomChannel(LAB);
    const refCh = roomChannel(REFECTORY);

    // Pre-death events: private line in another room, public line & chat in LAB, public line & chat in REFECTORY.
    player(s, "p0").room = REFECTORY;
    logPrivate(s, "p0", "privateElsewhere");
    logPublic(s, REFECTORY, "refPublicBefore");
    s = must(sendChat(s, "p2", refCh, "ref chat before"));
    player(s, "p0").room = LAB;
    logPublic(s, LAB, "labPublicBefore");
    logPrivate(s, "p0", "privateInLab");
    s = must(sendChat(s, "p1", labCh, "before death"));

    // Kill p0 in LAB.
    killPlayer(s, player(s, "p0"), "injury");

    // Post-death events in LAB and REFECTORY (plus a private line to p1).
    logPublic(s, LAB, "labPublicAfter");
    logPrivate(s, "p1", "p1PrivateAfter");
    s = must(sendChat(s, "p1", labCh, "after death"));
    s = must(sendChat(s, "p2", refCh, "ref chat after"));
    logPublic(s, undefined, "shipWideAfter");

    const v = viewFor(s, "p0");
    // Read-only access to the death room's channel, never another room.
    expect(v.you.room).toBe(LAB);
    expect(v.readChannels).toContain(labCh);
    expect(v.readChannels).not.toContain(refCh);
    expect(v.chatChannels).not.toContain(labCh);
    expect(sendChat(s, "p0", labCh, "ghost")).toEqual({ ok: false, error: "cant_post" });

    // Death room chat frozen at death: sees before, never after, count frozen at 1.
    expect(v.chat.filter((m) => m.channel === labCh).map((m) => m.text)).toEqual(["before death"]);
    expect(v.chat.filter((m) => m.channel === refCh)).toEqual([]);
    expect(v.chatCounts[labCh]).toBe(1);
    expect(v.chatCounts[refCh]).toBeUndefined();

    // Log: sees death room lines up to death (including `died`), own private lines from any room, and ship-wide after;
    // never post-death room lines or other rooms' public lines.
    const keys = v.log.map((e) => e.key);
    expect(keys).toContain("labPublicBefore");
    expect(keys).toContain("died");
    expect(keys).toContain("privateElsewhere");
    expect(keys).toContain("privateInLab");
    expect(keys).toContain("shipWideAfter");
    expect(keys).not.toContain("labPublicAfter");
    expect(keys).not.toContain("refPublicBefore");
    expect(keys).not.toContain("p1PrivateAfter");

    // chatRead, logRead, and chatSearch all respect the death cutoff (no probing post-death counts).
    expect(mergeChatRead(s, player(s, "p0"), {}, { [labCh]: 99 }).raised).toEqual({ [labCh]: 1 });
    expect(chatReadFor(s, player(s, "p0"), { [labCh]: 99 })).toEqual({ [labCh]: 1 });
    const labLogCap = mergeLogRead(s, player(s, "p0"), { body: "p0", read: {} }, { [`r:${LAB}`]: 99 }).raised[`r:${LAB}`]!;
    expect(labLogCap).toBeLessThan(s.logSeq[LAB]!);
    expect(logReadFor({ body: "p0", read: { [`r:${LAB}`]: 99 } }, s, player(s, "p0")).read[`r:${LAB}`]).toBe(labLogCap);
    expect(searchChatNow(s, "p0", { query: "before death" }, () => undefined).hits.map((h) => h.text)).toEqual(["before death"]);
    expect(searchChatNow(s, "p0", { query: "after death" }, () => undefined).hits).toEqual([]);
  });

  it("trims a death room's stored page sealed after death and refuses pages past the cutoff (#605)", () => {
    let s = ship([ITRACKIE_ITEM]);
    const labCh = roomChannel(LAB);
    const stored = new Map<string, ChatMessage[]>();
    const flush = (st: GameState) => {
      for (const p of takeChatOutbox(st).sealed) stored.set(chatPageKey(p.channel, p.page), p.messages);
    };

    // 3 messages before death on page 0.
    for (let i = 0; i < 3; i++) {
      s = must(sendChat(s, "p1", labCh, `pre-${i}`));
      flush(s);
    }
    killPlayer(s, player(s, "p0"), "injury");

    // Post enough messages after death to seal page 0 AND evict it from `state.chat` (into page 2).
    for (let i = 0; i < CHAT_PAGE * 2 + 5; i++) {
      s = must(sendChat(s, "p1", labCh, `post-${i}`));
      flush(s);
    }

    // Page 0 is now in storage, not state; page 1 and 2 are past the cutoff and refused.
    expect(chatPageSource(s, "p0", labCh, 0)).toBe("stored");
    expect(chatPageSource(s, "p0", labCh, 1)).toBeNull();
    expect(chatPageSource(s, "p0", labCh, 2)).toBeNull();

    // Reading page 0 from storage trims out the 47 post-death messages on that same sealed page.
    const page0 = chatPageView(s, "p0", labCh, 0, stored.get(chatPageKey(labCh, 0)));
    expect(page0?.map((m) => m.text)).toEqual(["pre-0", "pre-1", "pre-2"]);

    // Search also reads the evicted page from storage and never returns post-death hits.
    expect(searchChatNow(s, "p0", { query: "pre-" }, (k) => stored.get(k)).hits.map((h) => h.text).sort()).toEqual(["pre-0", "pre-1", "pre-2"]);
    expect(searchChatNow(s, "p0", { query: "post-" }, (k) => stored.get(k)).hits).toEqual([]);
  });

  it("keeps deafness and coma gaps hidden after death and clamps chatUnheard at the cutoff (#605)", () => {
    let s = ship([ITRACKIE_ITEM]);
    const labCh = roomChannel(LAB);

    // p0 hears msg 0, is deaf for msg 1, then comatose for a log line and msg 2.
    s = must(sendChat(s, "p1", labCh, "heard-0"));
    player(s, "p0").modifiers.push("damaged_ears_injury");
    s = must(sendChat(s, "p1", labCh, "deaf-1"));
    player(s, "p0").statusCycles.coma = 2;
    logPublic(s, LAB, "missedDuringComa");
    s = must(sendChat(s, "p1", labCh, "coma-2"));
    delete player(s, "p0").statusCycles.coma;
    s = must(sendChat(s, "p1", labCh, "deaf-3"));

    killPlayer(s, player(s, "p0"), "injury");
    // p0 still has damaged_ears_injury, so post-death messages append to `p0.unheard[labCh]`,
    // which must be clamped at the death cutoff in `viewFor`.
    s = must(sendChat(s, "p1", labCh, "post-death-4"));
    s = must(sendChat(s, "p1", labCh, "post-death-5"));

    const v = viewFor(s, "p0");
    expect(v.chat.filter((m) => m.channel === labCh).map((m) => m.text)).toEqual(["heard-0"]);
    expect(v.log.map((e) => e.key)).not.toContain("missedDuringComa");
    expect(v.chatUnheard?.[labCh]).toEqual([[1, 4]]);
  });

  it("ages out the death room's log with the cycle window while keeping room chat forever (#605)", () => {
    let s = ship([ITRACKIE_ITEM]);
    const labCh = roomChannel(LAB);
    s.oxygen = 100;
    player(s, "p1").cheats.push("infiniteHp");
    player(s, "p2").cheats.push("infiniteHp");
    logPublic(s, LAB, "earlyLabEvent");
    logPrivate(s, "p0", "earlyPrivate");
    s = must(sendChat(s, "p1", labCh, "timeless chat"));
    killPlayer(s, player(s, "p0"), "injury");

    // Advance past the normal room window (8) but within the private window (16).
    for (let i = 0; i < s.config.logWindow.cycles; i++) s = nextCycle(s);
    let v = viewFor(s, "p0");
    expect(v.log.map((e) => e.key)).not.toContain("earlyLabEvent");
    expect(v.log.map((e) => e.key)).toContain("earlyPrivate");
    expect(v.chat.filter((m) => m.channel === labCh).map((m) => m.text)).toEqual(["timeless chat"]);

    // Advance past the private window too: private log ages out, room chat remains.
    for (let i = 0; i < s.config.logWindow.tracker; i++) s = nextCycle(s);
    v = viewFor(s, "p0");
    expect(v.log.map((e) => e.key)).not.toContain("earlyPrivate");
    expect(v.chat.filter((m) => m.channel === labCh).map((m) => m.text)).toEqual(["timeless chat"]);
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
    placeHack(s, player(s, "p0"), iTrackieOf(s, "p2"));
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
    player(s, "p0").statusCycles.coma = 2;
    s = must(sendChat(s, "p1", labCh, "during coma"));
    expect(viewFor(s, "p0").chat).toEqual([]);
    delete player(s, "p0").statusCycles.coma;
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
