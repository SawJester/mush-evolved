import { describe, expect, it } from "vitest";
import {
  chatPageKey,
  createGame,
  cycleToDayCycle,
  DEFAULT_CONFIG,
  MUSH_CHANNEL,
  REPORT_CONTEXT_MIN_BEFORE,
  REPORT_CONTEXT_WINDOW_MS,
  reportContextScan,
  roomChannel,
  sendChat,
  stampEntries,
  takeChatOutbox,
  type ChatMessage,
  type GameState,
  type PlayerId,
} from "../src/index.ts";
import { makeSeats, must } from "./support.ts";

const CONFIG = { ...DEFAULT_CONFIG, hunters: { ...DEFAULT_CONFIG.hunters, openingWave: 0 }, mushCount: 1 };

function runScan(
  state: GameState,
  bodyId: PlayerId,
  channel: string,
  seq: number,
  stored: ReadonlyMap<string, readonly ChatMessage[]> = new Map(),
) {
  const body = state.players.find((p) => p.id === bodyId)!;
  const gen = reportContextScan(state, body, channel, seq);
  let step = gen.next();
  while (!step.done) {
    const reply = new Map<string, readonly ChatMessage[] | undefined>();
    for (const k of step.value) reply.set(k, stored.get(k));
    step = gen.next(reply);
  }
  return step.value;
}

function makeGame() {
  const stored = new Map<string, ChatMessage[]>();
  let state = createGame(makeSeats(4, "others"), CONFIG, 1);
  const say = (by: PlayerId, channel: string, text: string, at: number) => {
    const next = must(sendChat(state, by, channel, text));
    stampEntries(next, at);
    for (const { channel: ch, page, messages } of takeChatOutbox(next).sealed) {
      stored.set(chatPageKey(ch, page), messages);
    }
    state = next;
  };
  return {
    stored,
    say,
    get state() {
      return state;
    },
  };
}

describe("day/cycle conversion", () => {
  it("converts 1-based cycle into (day, cycleOfDay)", () => {
    expect(cycleToDayCycle(1, 8)).toEqual({ day: 1, cycleOfDay: 1 });
    expect(cycleToDayCycle(8, 8)).toEqual({ day: 1, cycleOfDay: 8 });
    expect(cycleToDayCycle(9, 8)).toEqual({ day: 2, cycleOfDay: 1 });
  });
});

describe("reportContextScan", () => {
  it("copies +-10m cross-channel context and at least 10 prior messages in the same channel", () => {
    const g = makeGame();
    const human = g.state.players.find((p) => p.role === "human")!;
    const other = g.state.players.find((p) => p.id !== human.id)!;
    const mush = g.state.players.find((p) => p.role === "mush")!;
    const roomCh = roomChannel(human.room);
    const t0 = 1_700_000_000_000;

    // 12 old global messages (> 1 hour before the cited message)
    for (let i = 0; i < 12; i++) {
      g.say(other.id, "global", `old-${i}`, t0 + i * 1000);
    }

    // A message in the Mush channel at the exact same time as the cited message (unreadable by human!)
    const citedAt = t0 + 3_600_000;
    g.say(mush.id, MUSH_CHANNEL, "secret mush plan", citedAt - 1000);

    // A room message 15 min before (outside window) and one 5 min before (inside window)
    g.say(human.id, roomCh, "room-too-old", citedAt - REPORT_CONTEXT_WINDOW_MS - 60_000);
    g.say(human.id, roomCh, "room-in-window", citedAt - 60_000);

    // The cited message in global chat
    const citedSeq = g.state.chatSeq["global"] ?? 0;
    g.say(other.id, "global", "bad message", citedAt);

    // One message 5 min after (inside window) and one 15 min after (outside window)
    g.say(human.id, "global", "reply-in-window", citedAt + 60_000);
    g.say(human.id, "global", "reply-too-late", citedAt + REPORT_CONTEXT_WINDOW_MS + 60_000);

    const result = runScan(g.state, human.id, "global", citedSeq, g.stored);
    expect(result).not.toBeNull();
    expect(result!.cited.text).toBe("bad message");

    const texts = result!.context.map((m) => m.text);
    // Only the 10 newest old messages (old-2..old-11), not old-0 or old-1
    expect(texts).not.toContain("old-0");
    expect(texts).not.toContain("old-1");
    expect(texts).toContain("old-2");
    expect(texts).toContain("old-11");
    expect(texts.filter((t) => t.startsWith("old-"))).toHaveLength(REPORT_CONTEXT_MIN_BEFORE);

    // Cross-channel: room-in-window included, room-too-old excluded, secret mush plan NEVER included
    expect(texts).toContain("room-in-window");
    expect(texts).not.toContain("room-too-old");
    expect(texts).not.toContain("secret mush plan");

    // Cited and reply-in-window included, reply-too-late excluded
    expect(texts).toContain("bad message");
    expect(texts).toContain("reply-in-window");
    expect(texts).not.toContain("reply-too-late");
    expect(result!.context.filter((m) => m.cited)).toHaveLength(1);
    expect(result!.context.find((m) => m.cited)!.id).toBe(result!.cited.id);
  });

  it("refuses unreadable channels and system messages", () => {
    const g = makeGame();
    const human = g.state.players.find((p) => p.role === "human")!;
    const mush = g.state.players.find((p) => p.role === "mush")!;
    const mushSeq = g.state.chatSeq[MUSH_CHANNEL] ?? 0;
    g.say(mush.id, MUSH_CHANNEL, "mush only", 1000);

    // Human cannot report a Mush channel message
    expect(runScan(g.state, human.id, MUSH_CHANNEL, mushSeq, g.stored)).toBeNull();

    // System message cannot be reported
    const sysMsg = g.state.chat.find((m) => m.system);
    if (sysMsg) {
      expect(runScan(g.state, human.id, sysMsg.channel, sysMsg.seq, g.stored)).toBeNull();
    }
  });

  it("reads sealed stored pages when needed", () => {
    const g = makeGame();
    const human = g.state.players.find((p) => p.role === "human")!;
    const other = g.state.players.find((p) => p.id !== human.id)!;
    const t0 = 1_700_000_000_000;

    // Post enough messages to seal page 0 (page size is 50)
    for (let i = 0; i < 110; i++) {
      g.say(other.id, "global", `msg-${i}`, t0 + i * 60_000);
    }

    // Report message seq 20 (which is on stored page 0!)
    const targetSeq = 20;
    const result = runScan(g.state, human.id, "global", targetSeq, g.stored);
    expect(result).not.toBeNull();
    expect(result!.cited.seq).toBe(targetSeq);
    // Should include at least 10 prior messages from stored page 0 (seqs 10..19)
    const priorSeqs = result!.context.filter((m) => m.channel === "global" && m.seq < targetSeq).map((m) => m.seq);
    expect(priorSeqs.length).toBeGreaterThanOrEqual(REPORT_CONTEXT_MIN_BEFORE);
    expect(priorSeqs).toContain(10);
    expect(priorSeqs).toContain(19);
  });

  it("skips unrelated newer stored pages when reporting an old message", () => {
    const g = makeGame();
    const human = g.state.players.find((p) => p.role === "human")!;
    const other = g.state.players.find((p) => p.id !== human.id)!;
    const t0 = 1_700_000_000_000;

    // 260 messages => 5 sealed pages (0..4) plus held page 5, 1 minute apart
    for (let i = 0; i < 260; i++) {
      g.say(other.id, "global", `msg-${i}`, t0 + i * 60_000);
    }

    const body = g.state.players.find((p) => p.id === human.id)!;
    const fetchedKeys: string[] = [];
    const gen = reportContextScan(g.state, body, "global", 20);
    let step = gen.next();
    while (!step.done) {
      const reply = new Map<string, readonly ChatMessage[] | undefined>();
      for (const k of step.value) {
        fetchedKeys.push(k);
        reply.set(k, g.stored.get(k));
      }
      step = gen.next(reply);
    }

    expect(step.value).not.toBeNull();
    expect(step.value!.cited.seq).toBe(20);
    // Page 0 has seqs 0..49 (t0..t0+49m), cited is seq 20 (t0+20m, windowEnd=t0+30m).
    // Forward check stops at page 1 (oldestAt=t0+50m > t0+30m), so pages 2, 3, 4 are never fetched!
    expect(fetchedKeys).toContain(chatPageKey("global", 0));
    expect(fetchedKeys).not.toContain(chatPageKey("global", 2));
    expect(fetchedKeys).not.toContain(chatPageKey("global", 3));
    expect(fetchedKeys).not.toContain(chatPageKey("global", 4));
  });
});
