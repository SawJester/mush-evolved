// Chat export (#701): one channel, everything the seat could read in it by paging back now, oldest first, with the
// access rules of a chat page, checked at the start and again on the state the answer is built from.
import { describe, expect, it } from "vitest";
import { CHAT_PAGE, chatPageKey, createChannel, leaveChannel, sendChat, takeChatOutbox, toggleCheckbox } from "../src/chat.ts";
import { chatExportHeld, chatExportPages, chatExportView, chatExportWanted, exportChatNow } from "../src/chatExport.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { chatPageView, createGame } from "../src/rules.ts";
import { MUSH_CHANNEL, type ChannelId, type ChatMessage, type GameState, type PlayerId } from "../src/types.ts";
import { clone, makeSeats, must, player } from "./support.ts";

const seats = makeSeats(4, "others");
/** Default config without the opening hunter wave, so global chat starts empty at seq 0. */
const CONFIG = { ...DEFAULT_CONFIG, hunters: { ...DEFAULT_CONFIG.hunters, openingWave: 0 } };

/** A game and a store that keeps every sealed page, as the server does after each input. */
function game() {
  const store = new Map<string, ChatMessage[]>();
  let state = createGame(seats, CONFIG, 1);
  const keep = () => {
    for (const { channel, page, messages } of takeChatOutbox(state).sealed) store.set(chatPageKey(channel, page), messages);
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
    exportFor: (by: PlayerId, channel: ChannelId, s: GameState = state) => exportChatNow(s, by, channel, (key) => store.get(key)),
  };
}
const texts = (lines: { text: string }[] | null) => lines?.map((m) => m.text) ?? null;

describe("chat export", () => {
  it("holds every page, stored and held, oldest first, as chat pages show it", () => {
    const g = game();
    for (let i = 0; i < 3 * CHAT_PAGE + 5; i++) g.say("p0", "global", `line ${i}`);
    expect(g.store.has(chatPageKey("global", 1))).toBe(true);
    const lines = g.exportFor("p1", "global")!;
    expect(lines.map((m) => m.seq)).toEqual(Array.from({ length: 3 * CHAT_PAGE + 5 }, (_, i) => i));
    for (const m of lines) expect(m).not.toHaveProperty("id");
    // Exactly what paging back shows, page by page.
    const paged = [0, 1, 2, 3].flatMap((p) => chatPageView(g.state, "p1", "global", p, g.store.get(chatPageKey("global", p)))!);
    expect(lines).toEqual(paged);
  });

  it("draws checklist ticks in", () => {
    const g = game();
    g.say("p0", "global", "- [ ] hull");
    for (let i = 0; i < 2 * CHAT_PAGE; i++) g.say("p0", "global", `x ${i}`);
    g.state = must(toggleCheckbox(g.state, "p0", "global", 0, 0));
    expect(g.exportFor("p1", "global")![0]!.text).toBe("- [x] hull");
  });

  it("refuses alike a channel you can't read, one never begun, and the Mush channel to a human", () => {
    const g = game();
    g.state = must(createChannel(g.state, "p0", "", ["p1"]));
    const channel = g.state.channels.at(-1)!.id;
    g.say("p0", channel, "secret plan");
    expect(texts(g.exportFor("p1", channel))).toContain("secret plan");
    expect(g.exportFor("p2", channel)).toBeNull();
    expect(g.exportFor("p1", "pc-999" as ChannelId)).toBeNull();
    const human = g.state.players.find((p) => p.role !== "mush")!;
    expect(g.exportFor(human.id, MUSH_CHANNEL)).toBeNull();
    // Global with nothing in it yet: the same refusal.
    expect(g.exportFor("p1", "global")).toBeNull();
    g.state = must(leaveChannel(g.state, "p1", channel));
    expect(g.exportFor("p1", channel)).toBeNull();
  });

  it("leaves out whispers you didn't hear", () => {
    const g = game();
    g.say("p0", "global", "word one");
    g.say("p0", "global", "word two");
    const deaf = clone(g.state);
    player(deaf, "p1").unheard = { global: [[1, 2]] };
    expect(texts(g.exportFor("p1", "global", deaf))).toEqual(["word one"]);
  });

  it("builds the answer for the body the seat plays at the end: a Transfer during the reads changes what is readable", () => {
    const g = game();
    g.state = must(createChannel(g.state, "p0", "", ["p1"]));
    const channel = g.state.channels.at(-1)!.id;
    g.say("p0", channel, "secret plan");
    expect(chatExportPages(g.state, "p1", channel)).not.toBeNull();
    const held = chatExportHeld(g.state, channel);
    expect(texts(chatExportView(g.state, "p1", channel, held))).toContain("secret plan");
    expect(chatExportView(g.state, "p2", channel, held)).toBeNull();
  });

  it("reads a page that seals during the reads: none lost, none twice", () => {
    const g = game();
    for (let i = 0; i < 2 * CHAT_PAGE + 1; i++) g.say("p0", "global", `a ${i}`);
    const before = g.state;
    expect(chatExportPages(before, "p1", "global")).toEqual([
      { page: 0, stored: true },
      { page: 1, stored: false },
      { page: 2, stored: false },
    ]);
    // Full held pages are copied; the open page (2, one message) isn't.
    const have: Map<number, readonly ChatMessage[]> = chatExportHeld(before, "global");
    expect([...have.keys()]).toEqual([1]);
    expect(chatExportWanted(before, "p1", "global", have)).toEqual([0]);
    have.set(0, g.store.get(chatPageKey("global", 0))!);
    // Meanwhile pages 1 to 3 leave the state as page 5 begins: 2 and 3 are wanted next round, 1 isn't.
    for (let i = 0; i < 3 * CHAT_PAGE; i++) g.say("p0", "global", `b ${i}`);
    expect(chatExportWanted(g.state, "p1", "global", have)).toEqual([2, 3]);
    for (const page of chatExportWanted(g.state, "p1", "global", have)) have.set(page, g.store.get(chatPageKey("global", page))!);
    expect(chatExportWanted(g.state, "p1", "global", have)).toEqual([]);
    const lines = chatExportView(g.state, "p1", "global", have)!;
    expect(lines.map((m) => m.seq)).toEqual(Array.from({ length: 5 * CHAT_PAGE + 1 }, (_, i) => i));
  });

  it("parses one channel id, or nothing", () => {
    expect(parseGameMessage(JSON.stringify({ type: "chatExport", channel: "global" }))).toEqual({ type: "chatExport", channel: "global" });
    expect(parseGameMessage(JSON.stringify({ type: "chatExport", channel: "nowhere" }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "chatExport" }))).toBeNull();
  });
});
