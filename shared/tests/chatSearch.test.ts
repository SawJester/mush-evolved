// Chat search (#617, epic #596): player-written chat across every channel a seat reads now, stored pages included,
// with the access rules of a chat page, checked at the start and again on the state the answer is built from.
import { describe, expect, it } from "vitest";
import { CHAT_PAGE, type ChatSearchFilter, chatSearchFilter, createChannel, leaveChannel, pushChat, sendChat, takeChatOutbox, toggleCheckbox } from "../src/chat.ts";
import { CHAT_SEARCH_HITS, chatSearchResults, chatSearchScan, plainText, searchableChat, searchChatNow, searchFold } from "../src/chatSearch.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { type FullView, fullViewFor, seatStarts } from "../src/fullView.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { placeHack } from "../src/radioPiracy.ts";
import { replayChatAccess, replayChatPage as chatPageWith, replayChatSearch as searchWith } from "../src/replayView.ts";
import { swapMinds } from "../src/mind.ts";
import { createGame } from "../src/rules.ts";
import { GRAVEYARD_CHANNEL, MUSH_CHANNEL, type ChannelId, type ChatMessage, type GameState, type PlayerId } from "../src/types.ts";
import { clone, iTrackieOf, makeSeats, must, player } from "./support.ts";

const seats = makeSeats(4, "others");
/** Default config without the opening hunter wave, so global chat starts empty at seq 0. */
const CONFIG = { ...DEFAULT_CONFIG, hunters: { ...DEFAULT_CONFIG.hunters, openingWave: 0 } };

/** A game and a store that keeps every sealed page, as the server does after each input. */
function game() {
  const store = new Map<string, ChatMessage[]>();
  let state = createGame(seats, CONFIG, 1);
  const keep = () => {
    for (const { channel, page, messages } of takeChatOutbox(state).sealed) store.set(`chat:${channel}:${page}`, messages);
  };
  const say = (by: PlayerId, channel: ChannelId, text: string) => {
    state = must(sendChat(state, by, channel, text));
    keep();
  };
  return {
    store,
    say,
    get state() {
      return state;
    },
    set state(s: GameState) {
      state = s;
      keep();
    },
    search: (by: PlayerId, query: string, s: GameState = state) => searchChatNow(s, by, { query }, (key) => store.get(key)),
    /** A search by author: `query` may be empty. */
    byAuthor: (by: PlayerId, author: PlayerId, query = "", s: GameState = state) => searchChatNow(s, by, { query, author }, (key) => store.get(key)),
  };
}
const texts = (r: { hits: { text: string }[] }) => r.hits.map((h) => h.text);

describe("chat search matching", () => {
  it("strips Markdown line syntax and escapes, keeping the words", () => {
    expect(plainText("> quoted\n# Title\n- [x] done\n1. first\n***\n\\*not em\\*")).toBe("quoted\nTitle\ndone\nfirst\n\n*not em*");
  });

  it("folds case, accents, ligatures, emphasis and whitespace", () => {
    expect(searchFold("Œuvre  ÉTÉ\næther **bold** _it_ `code` ~~gone~~")).toBe("oeuvre ete aether bold it code gone");
    expect(searchFold("ñandú")).toBe("nandu");
  });

  it("finds a message whatever its case, accents or Markdown", () => {
    const g = game();
    g.say("p0", "global", "Le **Mush** est à l'_infirmerie_");
    g.say("p0", "global", "rien");
    expect(texts(g.search("p1", "mush est a"))).toEqual(["Le **Mush** est à l'_infirmerie_"]);
    expect(texts(g.search("p1", "L'INFIRMERIE"))).toHaveLength(1);
    expect(texts(g.search("p1", "zzz"))).toEqual([]);
  });

  it("only takes queries of 2 to 100 characters, trimmed, or an empty one with an author", () => {
    expect(chatSearchFilter(" ab ")).toEqual({ query: "ab" });
    expect(chatSearchFilter("a")).toBeNull();
    expect(chatSearchFilter("")).toBeNull();
    expect(chatSearchFilter("a".repeat(101))).toBeNull();
    expect(chatSearchFilter(42)).toBeNull();
    expect(chatSearchFilter("  ", "p1")).toEqual({ query: "", author: "p1" });
    expect(chatSearchFilter("a", "p1")).toBeNull();
    expect(chatSearchFilter("a".repeat(101), "p1")).toBeNull();
    expect(chatSearchFilter("ab", "")).toBeNull();
    expect(chatSearchFilter("ab", 7)).toBeNull();
    expect(chatSearchFilter("ab", "x".repeat(65))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "chatSearch", query: "  hello " }))).toEqual({ type: "chatSearch", query: "hello" });
    expect(parseGameMessage(JSON.stringify({ type: "chatSearch", query: " x " }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "chatSearch", query: "", author: "p3" }))).toEqual({ type: "chatSearch", query: "", author: "p3" });
    expect(parseGameMessage(JSON.stringify({ type: "chatSearch", query: "", author: ["p3"] }))).toBeNull();
  });

  it("never matches a system message, and a query of only markers finds nothing", () => {
    const g = game();
    g.say("p0", "global", "joined the crew");
    const s = clone(g.state);
    pushChat(s, "global", { from: null, isBot: false, text: "", system: { key: "joined", params: {} } });
    expect(texts(g.search("p1", "joined", s))).toEqual(["joined the crew"]);
    expect(g.search("p1", "**").hits).toEqual([]);
  });
});

describe("chat search results", () => {
  it("cover every page of the game, newest first across channels, without ids", () => {
    const g = game();
    g.say("p0", "global", "needle first");
    for (let i = 0; i < 3 * CHAT_PAGE; i++) g.say("p0", "global", `filler ${i}`);
    g.say("p0", "botany", "needle botany");
    g.say("p0", "global", "needle last");
    expect(g.store.has("chat:global:0")).toBe(true);
    expect(g.state.chat.some((m) => m.text === "needle first")).toBe(false);
    const r = g.search("p1", "needle");
    expect(texts(r)).toEqual(["needle last", "needle botany", "needle first"]);
    expect(r.more).toBe(false);
    for (const h of r.hits) expect(h).not.toHaveProperty("id");
  });

  it("keep the newest 50, say there were more, and stop reading a channel once it has enough", () => {
    const g = game();
    for (let i = 0; i < 4 * CHAT_PAGE; i++) g.say("p0", "global", `hit ${i}`);
    const r = g.search("p1", "hit");
    expect(r.hits).toHaveLength(CHAT_SEARCH_HITS);
    expect(r.hits[0]!.text).toBe(`hit ${4 * CHAT_PAGE - 1}`);
    expect(r.more).toBe(true);
    // The two held pages give 100 hits: no stored page is read.
    const scan = chatSearchScan(g.state, player(g.state, "p1"), { query: "hit" });
    expect(scan.next().done).toBe(true);
  });

  it("read a page that seals mid-search from the copy taken at the start: none lost, none twice", () => {
    const g = game();
    for (let i = 0; i < 2 * CHAT_PAGE; i++) g.say("p0", "global", i === 0 ? "needle oldest" : `filler ${i}`);
    g.say("p0", "global", "needle a");
    g.say("p0", "botany", "x");
    for (let i = 0; i < 2 * CHAT_PAGE; i++) g.say("p0", "botany", `b ${i}`);
    const before = g.state;
    const scan = chatSearchScan(before, player(before, "p1"), { query: "needle" });
    const keys = scan.next();
    expect(keys.done).toBe(false);
    // Meanwhile global's page 2, held when the scan began, leaves the state as page 4 begins.
    for (let i = 0; i < 2 * CHAT_PAGE; i++) g.say("p0", "global", `more ${i}`);
    expect(g.state.chat.some((m) => m.text === "needle a")).toBe(false);
    let step = scan.next(new Map((keys.value as string[]).map((k) => [k, g.store.get(k)])));
    while (!step.done) step = scan.next(new Map(step.value.map((k) => [k, g.store.get(k)])));
    expect(texts(chatSearchResults(g.state, "p1", step.value))).toEqual(["needle a", "needle oldest"]);
  });
});

describe("chat search by author (#619)", () => {
  it("finds everything an author said with no text, or only what they said that matches", () => {
    const g = game();
    g.say("p0", "global", "hello from zero");
    g.say("p1", "global", "hello from one");
    g.say("p0", "botany", "plants");
    expect(texts(g.byAuthor("p2", "p0"))).toEqual(["plants", "hello from zero"]);
    expect(texts(g.byAuthor("p2", "p0", "hello"))).toEqual(["hello from zero"]);
    expect(texts(g.byAuthor("p2", "p1", "plants"))).toEqual([]);
    // Your own messages too.
    expect(texts(g.byAuthor("p0", "p0", "hello"))).toEqual(["hello from zero"]);
  });

  it("only narrows: never a system message, and a query of only markers still finds nothing", () => {
    const g = game();
    g.say("p0", "global", "words");
    const s = clone(g.state);
    pushChat(s, "global", { from: "p0", isBot: false, text: "", system: { key: "joined", params: {} } });
    expect(texts(g.byAuthor("p1", "p0", "", s))).toEqual(["words"]);
    expect(g.byAuthor("p1", "p0", "**").hits).toEqual([]);
  });

  it("gets no hits for an unknown author, the same as one who said nothing", () => {
    const g = game();
    g.say("p0", "global", "words");
    expect(g.byAuthor("p1", "nobody")).toEqual({ hits: [], more: false });
    expect(g.byAuthor("p1", "p3")).toEqual({ hits: [], more: false });
  });

  it("never finds an author's words in a channel you can't read, or a whisper you didn't hear", () => {
    const g = game();
    g.state = must(createChannel(g.state, "p0", "", ["p1"]));
    const channel = g.state.channels.at(-1)!.id;
    g.say("p0", channel, "secret plan");
    g.say("p0", "global", "word one");
    g.say("p0", "global", "word two");
    expect(texts(g.byAuthor("p1", "p0"))).toEqual(["word two", "word one", "secret plan"]);
    expect(texts(g.byAuthor("p2", "p0"))).toEqual(["word two", "word one"]);
    const deaf = clone(g.state);
    player(deaf, "p2").unheard = { global: [[1, 2]] };
    expect(texts(g.byAuthor("p2", "p0", "", deaf))).toEqual(["word one"]);
  });

  it("matches the body that posted, not the mind playing it, across a Transfer", () => {
    const g = game();
    g.say("p0", "global", "mind A in body p0");
    g.say("p1", "global", "mind B in body p1");
    const s = clone(g.state);
    swapMinds(s, player(s, "p0"), player(s, "p1"));
    g.state = s;
    g.say("p1", "global", "mind A in body p1");
    g.say("p0", "global", "mind B in body p0");
    expect(texts(g.byAuthor("p2", "p0"))).toEqual(["mind B in body p0", "mind A in body p0"]);
    expect(texts(g.byAuthor("p2", "p1"))).toEqual(["mind A in body p1", "mind B in body p1"]);
  });
});

describe("chat search never leaks", () => {
  it("skips a private channel you aren't in or have left, and one deleted mid-search", () => {
    const g = game();
    g.state = must(createChannel(g.state, "p0", "", ["p1"]));
    const channel = g.state.channels.at(-1)!.id;
    g.say("p0", channel, "secret plan");
    expect(texts(g.search("p1", "secret"))).toEqual(["secret plan"]);
    expect(texts(g.search("p2", "secret"))).toEqual([]);
    const scan = chatSearchScan(g.state, player(g.state, "p1"), { query: "secret" });
    const step = scan.next();
    g.state = must(leaveChannel(g.state, "p1", channel));
    expect(texts(g.search("p1", "secret"))).toEqual([]);
    // Every member gone: the channel is deleted, and a search begun before that finds nothing either.
    g.state = must(leaveChannel(g.state, "p0", channel));
    expect(step.done).toBe(true);
    expect(texts(chatSearchResults(g.state, "p1", step.value as ChatMessage[]))).toEqual([]);
    expect(texts(chatSearchResults(g.state, "p0", step.value as ChatMessage[]))).toEqual([]);
  });

  it("checks the body playing the seat at the end: a Transfer mid-search drops what the new body can't read", () => {
    const g = game();
    g.state = must(createChannel(g.state, "p0", "", ["p1"]));
    const channel = g.state.channels.at(-1)!.id;
    g.say("p0", channel, "secret plan");
    const step = chatSearchScan(g.state, player(g.state, "p1"), { query: "secret" }).next();
    expect(texts(chatSearchResults(g.state, "p1", step.value as ChatMessage[]))).toEqual(["secret plan"]);
    // The seat now plays p2, who isn't in the channel.
    expect(texts(chatSearchResults(g.state, "p2", step.value as ChatMessage[]))).toEqual([]);
  });

  it("skips whispers you didn't hear", () => {
    const g = game();
    g.say("p0", "global", "word one");
    g.say("p0", "global", "word two");
    const deaf = clone(g.state);
    player(deaf, "p1").unheard = { global: [[1, 2]] };
    expect(texts(g.search("p1", "word", deaf))).toEqual(["word one"]);
  });

  it("keeps the Mush channel from humans and the Graveyard from the living", () => {
    const g = game();
    const mush = g.state.players.find((p) => p.role === "mush")!;
    const human = g.state.players.find((p) => p.role !== "mush" && !p.modifiers.includes("immunity"))!;
    g.say(mush.id, MUSH_CHANNEL, "spores tonight");
    expect(texts(g.search(mush.id, "spores"))).toEqual(["spores tonight"]);
    expect(texts(g.search(human.id, "spores"))).toEqual([]);

    const s = clone(g.state);
    player(s, human.id).alive = false;
    s.chatSeq[GRAVEYARD_CHANNEL] = 0;
    pushChat(s, GRAVEYARD_CHANNEL, { from: human.id, isBot: false, text: "ghost words" });
    expect(texts(g.search(human.id, "ghost", s))).toEqual(["ghost words"]);
    const living = s.players.find((p) => p.alive && p.id !== mush.id)!;
    expect(texts(g.search(living.id, "ghost", s))).toEqual([]);
  });

  it("skips every channel but the room's without an iTrackie", () => {
    const g = game();
    g.say("p0", "global", "word global");
    const bare = clone(g.state);
    bare.items = bare.items.filter((i) => !(i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p2"));
    expect(texts(g.search("p2", "word", bare))).toEqual([]);
  });
});

describe("replay chat search and paging (#606)", () => {
  // By seat and mode, as the replay page asks: fold the file and work out the frame's access, then search or page.
  const replayChatSearch = (full: FullView, chat: ChatMessage[], filter: ChatSearchFilter, seat: PlayerId, allSeeing: boolean) =>
    searchWith(full, searchableChat(chat), filter, replayChatAccess(full, seat, allSeeing));
  const replayChatPage = (full: FullView, chat: ChatMessage[], channel: ChannelId, page: number, seat: PlayerId, allSeeing: boolean) =>
    chatPageWith(full, chat, channel, page, replayChatAccess(full, seat, allSeeing));
  /** Collects every message ever posted in `g` (sealed pages + state tail), as `chat.json.gz` holds them. */
  const allChat = (g: ReturnType<typeof game>): ChatMessage[] => {
    const byId = new Map<number, ChatMessage>();
    for (const msgs of g.store.values()) for (const m of msgs) byId.set(m.id, m);
    for (const m of g.state.chat) byId.set(m.id, m);
    return [...byId.values()].sort((a, b) => a.id - b.id);
  };

  it("finds nothing posted after the step shown, in following or all-seeing", () => {
    const g = game();
    g.say("p0", "global", "alpha early");
    const earlyFrame = fullViewFor(g.state, seatStarts(g.state));
    g.say("p0", "global", "alpha later");
    const lateFrame = fullViewFor(g.state, seatStarts(g.state));
    const chat = allChat(g);

    expect(texts(replayChatSearch(earlyFrame, chat, { query: "alpha" }, "p1", false))).toEqual(["alpha early"]);
    expect(texts(replayChatSearch(earlyFrame, chat, { query: "alpha" }, "p1", true))).toEqual(["alpha early"]);
    expect(texts(replayChatSearch(lateFrame, chat, { query: "alpha" }, "p1", false))).toEqual(["alpha later", "alpha early"]);
  });

  it("hides a private channel the followed player isn't in, and shows it in all-seeing", () => {
    const g = game();
    g.state = must(createChannel(g.state, "p0", "", ["p1"]));
    const channel = g.state.channels.at(-1)!.id;
    g.say("p0", channel, "secret code");
    const frame = fullViewFor(g.state, seatStarts(g.state));
    const chat = allChat(g);

    expect(texts(replayChatSearch(frame, chat, { query: "secret" }, "p1", false))).toEqual(["secret code"]);
    expect(texts(replayChatSearch(frame, chat, { query: "secret" }, "p2", false))).toEqual([]);
    expect(texts(replayChatSearch(frame, chat, { query: "secret" }, "p2", true))).toEqual(["secret code"]);
  });

  it("hides unheard messages when following, and shows them in all-seeing", () => {
    const g = game();
    g.say("p0", "global", "whisper one");
    g.say("p0", "global", "whisper two");
    const s = clone(g.state);
    player(s, "p1").unheard = { global: [[1, 2]] };
    const frame = fullViewFor(s, seatStarts(s));
    const chat = allChat(g);

    expect(texts(replayChatSearch(frame, chat, { query: "whisper" }, "p1", false))).toEqual(["whisper one"]);
    expect(texts(replayChatSearch(frame, chat, { query: "whisper" }, "p1", true))).toEqual(["whisper two", "whisper one"]);
  });

  it("respects the Radio Piracy start point when following", () => {
    const g = game();
    const mush = g.state.players.find((p) => p.role === "mush")!;
    const humans = g.state.players.filter((p) => p.role !== "mush");
    const [target, other] = humans;
    g.state = must(createChannel(g.state, target!.id, "", [other!.id]));
    const channel = g.state.channels.at(-1)!.id;
    g.say(target!.id, channel, "piracy before hack");
    const s = clone(g.state);
    const hacker = player(s, mush.id);
    if (!hacker.skills.includes("radio_piracy")) hacker.skills.push("radio_piracy");
    placeHack(s, hacker, iTrackieOf(s, target!.id));
    g.state = s;
    g.say(target!.id, channel, "piracy after hack");
    const frame = fullViewFor(g.state, seatStarts(g.state));
    const chat = allChat(g);

    expect(texts(replayChatSearch(frame, chat, { query: "piracy" }, mush.id, false))).toEqual(["piracy after hack"]);
    expect(texts(replayChatSearch(frame, chat, { query: "piracy" }, mush.id, true))).toEqual(["piracy after hack", "piracy before hack"]);
  });

  it("follows the seat's new body after a Transfer before the step", () => {
    const g = game();
    g.state = must(createChannel(g.state, "p0", "", ["p1"]));
    const oldChan = g.state.channels.at(-1)!.id;
    g.say("p0", oldChan, "transfer old body");
    g.state = must(createChannel(g.state, "p2", "", ["p3"]));
    const newChan = g.state.channels.at(-1)!.id;
    g.say("p2", newChan, "transfer new body");

    // Seat p1 swaps minds into body p2: seat p1 now reads newChan, not oldChan.
    const s = clone(g.state);
    swapMinds(s, player(s, "p1"), player(s, "p2"));
    const frame = fullViewFor(s, seatStarts(s));
    const chat = allChat(g);

    expect(texts(replayChatSearch(frame, chat, { query: "transfer" }, "p1", false))).toEqual(["transfer new body"]);
    expect(texts(replayChatSearch(frame, chat, { query: "transfer" }, "p2", false))).toEqual(["transfer old body"]);
  });

  it("applies the frame's checklist ticks and pages older sealed messages", () => {
    const g = game();
    g.say("p0", "global", "- [ ] check oxygen");
    for (let i = 0; i < 2 * CHAT_PAGE; i++) g.say("p0", "global", `filler ${i}`);
    const beforeTick = fullViewFor(g.state, seatStarts(g.state));
    g.state = must(toggleCheckbox(g.state, "p0", "global", 0, 0));
    const afterTick = fullViewFor(g.state, seatStarts(g.state));
    const chat = allChat(g);

    expect(g.state.chat.some((m) => m.seq === 0)).toBe(false);
    expect(texts(replayChatSearch(beforeTick, chat, { query: "check oxygen" }, "p1", false))).toEqual(["- [ ] check oxygen"]);
    expect(texts(replayChatSearch(afterTick, chat, { query: "check oxygen" }, "p1", false))).toEqual(["- [x] check oxygen"]);

    const page0Before = replayChatPage(beforeTick, chat, "global", 0, "p1", false);
    const page0After = replayChatPage(afterTick, chat, "global", 0, "p1", false);
    expect(page0Before).toHaveLength(CHAT_PAGE);
    expect(page0Before[0]!.text).toBe("- [ ] check oxygen");
    expect(page0After[0]!.text).toBe("- [x] check oxygen");
    // Respects the step cutoff: at seq 0 alone, page 0 has only 1 message.
    const g2 = game();
    g2.say("p0", "global", "first");
    const firstFrame = fullViewFor(g2.state, seatStarts(g2.state));
    g2.say("p0", "global", "second");
    expect(replayChatPage(firstFrame, allChat(g2), "global", 0, "p1", false).map((m) => m.text)).toEqual(["first"]);
  });
});
