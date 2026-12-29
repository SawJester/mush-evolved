import { describe, expect, it } from "vitest";
import { postAnnouncement } from "../src/announcement.ts";
import { characterUsername } from "../src/characters.ts";
import { CHAT_PAGE, createChannel, leaveChannel, neronAnnounce, roomChannel, sendChat } from "../src/chat.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { everyoneChannel, MAX_MENTIONS, mentionPieces, mentionsEveryone, mentionsIn, mentionsUsername, playerUsernames } from "../src/mentions.ts";
import { swapMinds } from "../src/mind.ts";
import { normalizeGame } from "../src/normalizeState.ts";
import { placeHack, resetHacksOn, spoofChat } from "../src/radioPiracy.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { ANNOUNCEMENTS_CHANNEL, GRAVEYARD_CHANNEL, MUSH_CHANNEL, type GameState, type PlayerId, type PrivateChannelId } from "../src/types.ts";
import { iTrackieOf, makeSeats, must, player, testConfig } from "./support.ts";

/** Four players in the Bridge, p0 is Mush and p1-p3 are human; everyone holds an iTrackie. */
function ship(): GameState {
  const s = createGame(makeSeats(4), testConfig({ startInventory: [ITRACKIE_ITEM] }), 1);
  for (const p of s.players) {
    p.room = "BRIDGE";
    p.role = p.id === "p0" ? "mush" : "human";
    p.alpha = p.id === "p0";
  }
  return s;
}

/** Only the cycle number moves, so no cycle event posts anything. */
function nextCycleOf(s: GameState): GameState {
  return { ...s, cycle: s.cycle + 1 };
}

const tag = (state: GameState, id: PlayerId) => `@${characterUsername(player(state, id).character)}`;

describe("mentionsIn parser", () => {
  const users = new Map<string, PlayerId>([
    ["prinaldo", "p0"],
    ["grinaldo", "p1"],
    ["isoulton", "p2"],
  ]);

  it("matches comms usernames case-insensitively and deduplicates", () => {
    expect(mentionsIn("hey @prinaldo and @PRINALDO and @GrInAlDo!", users)).toEqual(["p0", "p1"]);
    expect(mentionsIn("@prinaldo", users)).toEqual(["p0"]);
  });

  it("enforces word boundaries before and after the username", () => {
    expect(mentionsIn("@prinaldox @prinaldo1 @prinaldo_ @prinaldoé", users)).toEqual([]);
    expect(mentionsIn("a@prinaldo 1@prinaldo _@prinaldo foo@prinaldo.com", users)).toEqual([]);
    expect(mentionsIn("(@prinaldo), **@grinaldo**: @isoulton?", users)).toEqual(["p0", "p1", "p2"]);
    // Adjacent @username@username: second is preceded by a letter, so only the first counts.
    expect(mentionsIn("@prinaldo@grinaldo", users)).toEqual(["p0"]);
  });

  it("skips inline code spans and fenced code blocks", () => {
    expect(mentionsIn("`@prinaldo`", users)).toEqual([]);
    expect(mentionsIn("``@prinaldo`` and ``foo `@grinaldo` bar``", users)).toEqual([]);
    expect(mentionsIn("`multi\n@prinaldo` @isoulton", users)).toEqual(["p2"]);
    // Unclosed backtick is literal text, not a code span.
    expect(mentionsIn("`@prinaldo", users)).toEqual(["p0"]);
    // Fenced code blocks (backticks and tildes).
    expect(mentionsIn("```\n@prinaldo\n```\n@grinaldo", users)).toEqual(["p1"]);
    expect(mentionsIn("~~~\n@prinaldo\n~~~\n@isoulton", users)).toEqual(["p2"]);
    // Single-line triple backticks stay inline code, not an unclosed fence.
    expect(mentionsIn("```@prinaldo```\n@grinaldo", users)).toEqual(["p1"]);
  });

  it("ignores usernames of characters not in the game and includes dead characters", () => {
    const s = ship();
    player(s, "p2").alive = false;
    const map = playerUsernames(s.players);
    // Paola/etc. may or may not be in the first 4; pick one definitely not in s.players.
    const absent = ["terrence", "roland", "stephen", "raluca", "paola", "chao"].find((c) => !s.players.some((p) => p.character === c))!;
    const text = `@${characterUsername(absent)} ${tag(s, "p2")}`;
    expect(mentionsIn(text, map)).toEqual(["p2"]);
  });

  it("mentionsUsername matches a single username case-insensitively and skips code", () => {
    expect(mentionsUsername("hey @PRINALDO!", "prinaldo")).toBe(true);
    expect(mentionsUsername("`@prinaldo`", "prinaldo")).toBe(false);
    expect(mentionsUsername("```\n@prinaldo\n```", "prinaldo")).toBe(false);
    expect(mentionsUsername("@prinaldox", "prinaldo")).toBe(false);
    expect(mentionsUsername("hello prinaldo", "prinaldo")).toBe(false);
    expect(mentionsUsername("hey @prinaldo", "")).toBe(false);
  });

  it("mentionPieces splits text into plain text and @username tokens", () => {
    const known = (u: string) => u === "prinaldo" || u === "isoulton";
    expect(mentionPieces("hi @Prinaldo and @nobody and @ISOULTON!", known)).toEqual([
      { text: "hi " },
      { mention: "prinaldo", raw: "@Prinaldo" },
      { text: " and @nobody and " },
      { mention: "isoulton", raw: "@ISOULTON" },
      { text: "!" },
    ]);
    expect(mentionPieces("foo@prinaldo bar", known)).toEqual([{ text: "foo@prinaldo bar" }]);
    expect(mentionPieces("no mentions here", known)).toEqual([{ text: "no mentions here" }]);
  });
});

describe("chat mentions recording and view", () => {
  it("records mentions for readable listeners, skips self-mentions, and never mutates prior state", () => {
    const s0 = ship();
    const s1 = must(sendChat(s0, "p0", "global", `hello ${tag(s0, "p0")} ${tag(s0, "p1")}`));
    expect(s0.players.every((p) => p.chatMentions === undefined)).toBe(true);
    expect(viewFor(s1, "p0").you.mentions).toEqual({});
    expect(viewFor(s1, "p1").you.mentions).toEqual({ global: [0] });
    expect(viewFor(s1, "p2").you.mentions).toEqual({});
  });

  it("never records mentions from system messages", () => {
    let s = ship();
    neronAnnounce(s, "fireReported", { name: tag(s, "p1"), room: "BRIDGE" });
    expect(viewFor(s, "p1").you.mentions).toEqual({});
  });

  it("caps mentions at MAX_MENTIONS (20) per channel, dropping oldest first", () => {
    expect(MAX_MENTIONS).toBe(20);
    let s = ship();
    const atP1 = tag(s, "p1");
    for (let i = 0; i < 25; i++) s = must(sendChat(s, "p0", "global", `${atP1} msg ${i}`));
    expect(viewFor(s, "p1").you.mentions.global).toEqual(Array.from({ length: 20 }, (_, i) => i + 5));
  });

  it("keeps mentions after their message page is sealed to storage", () => {
    let s = ship();
    s = must(sendChat(s, "p0", "global", `ping ${tag(s, "p1")}`));
    // Push enough messages to seal page 0 and evict it from state.chat (more than 2 full pages).
    for (let i = 0; i < CHAT_PAGE * 2 + 1; i++) s = must(sendChat(s, "p0", "global", `filler ${i}`));
    expect(s.chat.some((m) => m.channel === "global" && m.seq === 0)).toBe(false);
    expect(viewFor(s, "p1").you.mentions.global).toEqual([0]);
  });

  it("alerts dead characters only in channels they can still read", () => {
    let s = ship();
    player(s, "p2").alive = false;
    s = must(sendChat(s, "p0", "global", `rip ${tag(s, "p2")}`));
    s = must(sendChat(s, "p0", roomChannel("BRIDGE"), `room ${tag(s, "p2")}`));
    expect(viewFor(s, "p2").you.mentions).toEqual({ global: [0] });
  });

  it("records mentions in general announcements, even for deaf players", () => {
    let s = ship();
    s.items.push({ id: `item-${s.nextItemId++}`, type: "megaphone", at: { kind: "player", id: "p0" } });
    player(s, "p1").modifiers.push("damaged_ears_injury");
    s = must(postAnnouncement(s, "p0", `attention ${tag(s, "p1")}`, "megaphone"));
    expect(viewFor(s, "p1").you.mentions.announcements).toEqual([0]);
  });

  it("drops a deleted private channel's mentions from state", () => {
    let s = ship();
    s = must(createChannel(s, "p0", "secret", ["p1"]));
    const ch = s.channels[0]!.id;
    s = must(sendChat(s, "p0", ch, `hi ${tag(s, "p1")}`));
    expect(viewFor(s, "p1").you.mentions[ch]).toEqual([1]);
    s = must(leaveChannel(s, "p1", ch));
    // Left channel no longer appears in p1's view.
    expect(viewFor(s, "p1").you.mentions[ch]).toBeUndefined();
    // Last member leaves -> channel deleted -> pruned from p1's state too.
    s = must(leaveChannel(s, "p0", ch));
    expect(player(s, "p1").chatMentions?.[ch]).toBeUndefined();
    expect(player(s, "p1").chatMentions).toBeUndefined();
  });

  it("round-trips through normalizeGame without sharing references", () => {
    let s = ship();
    s = must(sendChat(s, "p0", "global", `hi ${tag(s, "p1")}`));
    const normalized = normalizeGame(s, {});
    expect(player(normalized, "p1").chatMentions).toEqual({ global: [0] });
    player(normalized, "p1").chatMentions!.global!.push(999);
    expect(player(s, "p1").chatMentions).toEqual({ global: [0] });
  });
});

describe("chat mentions hidden-information and leak checks", () => {
  it("never alerts or leaks mentions from a private channel the target is not in", () => {
    let s = ship();
    s = must(createChannel(s, "p0", "cabals", ["p1"]));
    const ch = s.channels[0]!.id;
    s = must(sendChat(s, "p0", ch, `watch ${tag(s, "p2")}`));
    expect(player(s, "p2").chatMentions).toBeUndefined();
    expect(viewFor(s, "p2").you.mentions).toEqual({});
  });

  it("never alerts a human mentioned in the Mush channel", () => {
    let s = ship();
    s = must(sendChat(s, "p0", MUSH_CHANNEL, `infect ${tag(s, "p1")}`));
    expect(player(s, "p1").chatMentions).toBeUndefined();
    expect(viewFor(s, "p1").you.mentions).toEqual({});
  });

  it("never alerts someone who could not hear the message (other room, deaf, or comatose)", () => {
    let s = ship();
    player(s, "p1").room = "LABORATORY";
    player(s, "p2").modifiers.push("damaged_ears_injury");
    player(s, "p3").statusCycles.coma = 2;
    const room = roomChannel("BRIDGE");
    s = must(sendChat(s, "p0", room, `hey ${tag(s, "p1")} ${tag(s, "p2")} ${tag(s, "p3")}`));
    // Even after curing deafness and waking from coma, none of them got the mention.
    player(s, "p2").modifiers = player(s, "p2").modifiers.filter((m) => m !== "damaged_ears_injury");
    delete player(s, "p3").statusCycles.coma;
    expect(viewFor(s, "p1").you.mentions).toEqual({});
    expect(viewFor(s, "p2").you.mentions).toEqual({});
    expect(viewFor(s, "p3").you.mentions).toEqual({});
  });

  it("respects Radio Piracy start points, Post as, and hack termination", () => {
    let s = ship();
    player(s, "p0").mushSkills.push("radio_piracy");
    s = must(createChannel(s, "p1", "humans", ["p2"]));
    const ch: PrivateChannelId = s.channels[0]!.id;
    // Mention p0 BEFORE the hack is placed: p0 does not get it.
    s = must(sendChat(s, "p1", ch, `suspect ${tag(s, "p0")}`));
    expect(player(s, "p0").chatMentions).toBeUndefined();

    // Place hack on p1.
    placeHack(s, player(s, "p0"), iTrackieOf(s, "p1"));
    // Even if p0 somehow had an older mention below the hack's start seq, viewFor filters it out.
    player(s, "p0").chatMentions = { [ch]: [1] };
    expect(viewFor(s, "p0").you.mentions[ch]).toBeUndefined();

    // Mention p0 AFTER the hack: p0 receives it while the hack lasts.
    s = must(sendChat(s, "p1", ch, `still watching ${tag(s, "p0")}`));
    const afterSeq = s.chatSeq[ch]! - 1;
    expect(viewFor(s, "p0").you.mentions[ch]).toEqual([afterSeq]);

    // Post as (spoofChat): p0 posts as p1 mentioning p2 and p1. p2 is alerted; p1 is not (sender + unheard).
    s = must(spoofChat(s, "p0", ch, `check ${tag(s, "p2")} and ${tag(s, "p1")}`));
    const spoofSeq = s.chatSeq[ch]! - 1;
    expect(viewFor(s, "p2").you.mentions[ch]).toEqual([spoofSeq]);
    expect(viewFor(s, "p1").you.mentions[ch]).toBeUndefined();

    // Factory reset ends the hack -> tapped channel stops appearing in p0's mentions.
    resetHacksOn(s, iTrackieOf(s, "p1")!, player(s, "p1"));
    expect(viewFor(s, "p0").you.mentions[ch]).toBeUndefined();
  });

  it("hides mentions for a channel the player loses access to (iTrackie left in another room)", () => {
    let s = ship();
    s = must(sendChat(s, "p0", "global", `ping ${tag(s, "p1")}`));
    expect(viewFor(s, "p1").you.mentions.global).toEqual([0]);
    const trackie = s.items.find((i) => i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p1")!;
    trackie.at = { kind: "room", id: "LABORATORY" };
    expect(viewFor(s, "p1").you.mentions).toEqual({});
    trackie.at = { kind: "player", id: "p1" };
    expect(viewFor(s, "p1").you.mentions.global).toEqual([0]);
  });

  it("keeps mentions on the body across a Transfer and filters by the new mind's readable channels", () => {
    let s = ship();
    // Make p0 and p3 both Mush so p3 can mention p0 in the Mush channel and in global.
    player(s, "p3").role = "mush";
    s = must(sendChat(s, "p3", "global", `hey ${tag(s, "p0")}`));
    s = must(sendChat(s, "p3", MUSH_CHANNEL, `plan ${tag(s, "p0")}`));
    s = must(sendChat(s, "p0", "global", `hey ${tag(s, "p1")}`));

    expect(viewFor(s, "p0").you.mentions).toEqual({ global: [0], [MUSH_CHANNEL]: [0] });
    expect(viewFor(s, "p1").you.mentions).toEqual({ global: [1] });

    // Transfer: p0 (Mush) and p1 (human) swap minds.
    // Body p0 now holds the human mind; body p1 now holds the Mush mind.
    swapMinds(s, player(s, "p0"), player(s, "p1"));

    // The human mind now in body p0 sees p0's global mention, NOT p0's Mush-channel mention!
    expect(viewFor(s, "p0").you.mentions).toEqual({ global: [0] });
    // The Mush mind now in body p1 sees p1's global mention.
    expect(viewFor(s, "p1").you.mentions).toEqual({ global: [1] });
  });

  it("never leaks another player's mentions into any other seat's view", () => {
    let s = ship();
    s = must(sendChat(s, "p0", "global", `hi ${tag(s, "p1")}`));
    // Give p1 an unmistakable mention seq to double-check raw JSON.
    player(s, "p1").chatMentions = { global: [777123] };
    expect(JSON.stringify(viewFor(s, "p1"))).toContain("777123");
    for (const id of ["p0", "p2", "p3"] as const) {
      const json = JSON.stringify(viewFor(s, id));
      expect(json).not.toContain("777123");
      expect(json).not.toContain("chatMentions");
    }
  });
});

describe("@everyone (#639)", () => {
  it("is matched case-insensitively, outside code, in the channels it works in", () => {
    expect(mentionsEveryone("hi @Everyone!")).toBe(true);
    expect(mentionsEveryone("`@everyone`")).toBe(false);
    expect(mentionsEveryone("a@everyone @everyones")).toBe(false);
    for (const ch of ["global", MUSH_CHANNEL, "th-1", "pc-1", roomChannel("BRIDGE")] as const) expect(everyoneChannel(ch)).toBe(true);
    for (const ch of [GRAVEYARD_CHANNEL, ANNOUNCEMENTS_CHANNEL, "botany", "sp-1"] as const) expect(everyoneChannel(ch)).toBe(false);
  });

  it("alerts every living reader except the sender, never the dead", () => {
    let s = ship();
    player(s, "p3").alive = false;
    s = must(sendChat(s, "p1", "global", "@everyone meeting"));
    expect(viewFor(s, "p0").you.mentions).toEqual({ global: [0] });
    expect(viewFor(s, "p2").you.mentions).toEqual({ global: [0] });
    expect(viewFor(s, "p1").you.mentions).toEqual({});
    expect(player(s, "p3").chatMentions).toBeUndefined();
  });

  it("alerts only those who can read and hear it: the Mush channel, a private channel, room speech", () => {
    let s = ship();
    player(s, "p3").role = "mush";
    s = must(sendChat(s, "p0", MUSH_CHANNEL, "@everyone"));
    expect(player(s, "p3").chatMentions).toEqual({ [MUSH_CHANNEL]: [0] });
    expect(player(s, "p1").chatMentions).toBeUndefined();
    expect(player(s, "p2").chatMentions).toBeUndefined();
    player(s, "p3").role = "human";

    s = nextCycleOf(s);
    s = must(createChannel(s, "p1", "pair", ["p2"]));
    const ch = s.channels[0]!.id;
    s = must(sendChat(s, "p1", ch, "@everyone"));
    expect(player(s, "p2").chatMentions?.[ch]).toEqual([s.chatSeq[ch]! - 1]);
    expect(player(s, "p3").chatMentions?.[ch]).toBeUndefined();

    s = nextCycleOf(s);
    player(s, "p2").room = "LABORATORY";
    player(s, "p3").modifiers.push("damaged_ears_injury");
    const room = roomChannel("BRIDGE");
    s = must(sendChat(s, "p1", room, "@everyone"));
    expect(player(s, "p0").chatMentions?.[room]).toEqual([0]);
    expect(player(s, "p2").chatMentions?.[room]).toBeUndefined();
    expect(player(s, "p3").chatMentions?.[room]).toBeUndefined();
  });

  it("works once per cycle across every channel; the second is refused and changes nothing", () => {
    let s = ship();
    s = must(sendChat(s, "p1", "global", "@everyone one"));
    expect(player(s, "p1").everyoneCycle).toBe(s.cycle);
    expect(sendChat(s, "p1", roomChannel("BRIDGE"), "@EVERYONE two")).toEqual({ ok: false, error: "everyone_used" });
    // Not refused where it does nothing, in code, or for someone else.
    must(sendChat(s, "p1", "global", "`@everyone`"));
    must(sendChat(s, "p2", "global", "@everyone"));
    // Used up even when nobody else could read it.
    let alone = ship();
    for (const id of ["p0", "p2", "p3"] as const) player(alone, id).room = "LABORATORY";
    alone = must(sendChat(alone, "p1", roomChannel("BRIDGE"), "@everyone"));
    expect(player(alone, "p1").everyoneCycle).toBe(alone.cycle);
    s = nextCycleOf(s);
    s = must(sendChat(s, "p1", "global", "@everyone again"));
    expect(player(s, "p2").chatMentions?.global).toEqual([0, 1]);
  });

  it("is plain text from the dead: no alert and no limit used", () => {
    let s = ship();
    for (const id of ["p1", "p2"] as const) player(s, id).alive = false;
    s = must(sendChat(s, "p1", GRAVEYARD_CHANNEL, "@everyone"));
    s = must(sendChat(s, "p1", GRAVEYARD_CHANNEL, "@everyone"));
    expect(player(s, "p1").everyoneCycle).toBeUndefined();
    expect(player(s, "p2").chatMentions).toBeUndefined();
  });

  it("Post as uses the target body's limit and never mentions the hacker", () => {
    let s = ship();
    player(s, "p0").mushSkills.push("radio_piracy");
    placeHack(s, player(s, "p0"), iTrackieOf(s, "p1"));
    s = must(spoofChat(s, "p0", "global", "@everyone"));
    expect(player(s, "p1").everyoneCycle).toBe(s.cycle);
    expect(player(s, "p0").everyoneCycle).toBeUndefined();
    expect(player(s, "p0").chatMentions?.global ?? []).toEqual([]);
    expect(player(s, "p1").chatMentions).toBeUndefined();
    expect(player(s, "p2").chatMentions?.global).toEqual([0]);
    // The target's own is gone for the cycle, and so is the hacker's next post as them.
    expect(sendChat(s, "p1", "global", "@everyone")).toEqual({ ok: false, error: "everyone_used" });
    expect(spoofChat(s, "p0", "global", "@everyone")).toEqual({ ok: false, error: "everyone_used" });
    must(sendChat(s, "p0", "global", "@everyone"));
  });

  it("goes out only on the owner's own view", () => {
    let s = ship();
    s = must(sendChat(s, "p1", "global", "@everyone"));
    expect(viewFor(s, "p1").you.everyoneCycle).toBe(s.cycle);
    expect(JSON.stringify(viewFor(s, "p2").players)).not.toContain("everyoneCycle");
    expect(player(normalizeGame(s, {}), "p1").everyoneCycle).toBe(s.cycle);
  });
});
