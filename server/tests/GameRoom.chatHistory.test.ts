// GameRoom chat search (#617) and export (#701), read back from storage.
import {
  CHAT_PAGE,
  chatPageKey,
  type ChannelId,
  type GameServerMessage,
  type RecordedInput,
} from "@mush2/shared";
import { describe, expect, it, vi } from "vitest";
import { FakeServer } from "../src/testing/fakes.ts";
import {
  GameRoom,
  type Conn,
  newRoom,
  connect,
  send,
  lastView,
} from "./gameRoomHarness.ts";

// Mocked before the harness imports GameRoom, so the room extends the fake server.
vi.mock("partyserver", () => ({ Server: FakeServer }));

describe("GameRoom persistence", () => {
  describe("chatSearch (#617)", () => {
    type Search = Extract<GameServerMessage, { type: "chatSearch" }>;
    /** c0 and c1 share a private channel; c2 isn't in it. c0 posts `texts` there, past the chat rate limit. */
    async function searchRoom(texts: string[]) {
      const { room, storage } = await newRoom(3);
      const [c0, c1, c2] = ["tok0", "tok1", "tok2"].map((t) => connect(room, t)) as [Conn, Conn, Conn];
      await send(room, c0, { type: "createChannel", name: "crew", members: [lastView(c1).you.id] });
      const channel = lastView(c0).privateChannels[0]!.id;
      const say = async (text: string) => {
        vi.setSystemTime(Date.now() + 2_001);
        await send(room, c0, { type: "chat", channel, text });
      };
      for (const text of texts) await say(text);
      return { room, storage, c0, c1, c2, channel, say };
    }
    /** Holds every multi-key storage read until `release`, so the test can act while a search waits on storage. */
    function holdReads(storage: { get: (keys: never) => Promise<unknown> }) {
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const real = storage.get.bind(storage);
      const get = vi.spyOn(storage, "get").mockImplementation((async (keys: string | string[]) => {
        if (Array.isArray(keys)) await gate;
        return real(keys as never);
      }) as never);
      return { get, release };
    }
    const settle = async () => {
      for (let i = 0; i < 20; i++) await Promise.resolve();
    };
    const filler = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `${tag} ${i}`);

    it("finds stored and held messages newest first, without ids, for members only; not recorded; rate-limited", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        const { room, storage, c1, c2 } = await searchRoom(["needle old", ...filler(2 * CHAT_PAGE, "x"), "needle new"]);
        await send(room, c1, { type: "chatSearch", query: "NEEDLE" });
        const answer = c1.messages<GameServerMessage>().at(-1) as Search;
        expect(answer).toMatchObject({ type: "chatSearch", query: "NEEDLE", more: false });
        expect(answer.hits.map((h) => h.text)).toEqual(["needle new", "needle old"]);
        for (const h of answer.hits) expect(h).not.toHaveProperty("id");
        // Not a member: the same answer as nothing found, no error.
        await send(room, c2, { type: "chatSearch", query: "needle" });
        expect(c2.messages<GameServerMessage>().at(-1)).toEqual({ type: "chatSearch", query: "needle", hits: [], more: false });
        const record = [...(await storage.list({ prefix: "input:" })).values()] as RecordedInput[];
        expect(record.some((r) => (r.input.type as string) === "chatSearch")).toBe(false);
        // One search per 10 s per seat; a bad query doesn't parse.
        await send(room, c1, { type: "chatSearch", query: "needle" });
        expect(c1.messages<GameServerMessage>().at(-1)).toEqual({ type: "error", message: "too_many_searches" });
        vi.setSystemTime(Date.now() + 10_001);
        await send(room, c1, { type: "chatSearch", query: "n" });
        expect(c1.messages<GameServerMessage>().at(-1)).toEqual({ type: "error", message: "malformed_message" });
      } finally {
        vi.useRealTimers();
      }
    });

    it("filters by the body that posted, echoing the whole filter, with or without text (#619)", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        const { room, c0, c1 } = await searchRoom(["needle old", ...filler(2 * CHAT_PAGE, "x"), "needle new"]);
        const author = lastView(c0).you.id;
        await send(room, c1, { type: "chatSearch", query: "", author });
        const all = c1.messages<GameServerMessage>().at(-1) as Search;
        expect(all).toMatchObject({ type: "chatSearch", query: "", author, more: true });
        expect(all.hits[0]!.text).toBe("needle new");
        vi.setSystemTime(Date.now() + 10_001);
        await send(room, c1, { type: "chatSearch", query: "needle", author });
        expect((c1.messages<GameServerMessage>().at(-1) as Search).hits.map((h) => h.text)).toEqual(["needle new", "needle old"]);
        // Someone who said none of it, and an id nobody has: no hits, no error.
        for (const other of [lastView(c1).you.id, "nobody"]) {
          vi.setSystemTime(Date.now() + 10_001);
          await send(room, c1, { type: "chatSearch", query: "needle", author: other });
          expect(c1.messages<GameServerMessage>().at(-1)).toEqual({ type: "chatSearch", query: "needle", author: other, hits: [], more: false });
        }
      } finally {
        vi.useRealTimers();
      }
    });

    it("loses no hit and doubles none when a page seals while storage is read", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        // Seq 0 is c1's join line, so "needle a" (seq 100) opens page 2, which is held in the state.
        const { room, storage, c1, say } = await searchRoom(["needle old", ...filler(2 * CHAT_PAGE - 2, "x"), "needle a"]);
        const { get, release } = holdReads(storage);
        const pending = send(room, c1, { type: "chatSearch", query: "needle" });
        await settle();
        expect(get).toHaveBeenCalled();
        // Page 2 leaves the state (stored) as page 4 begins.
        for (const text of filler(2 * CHAT_PAGE, "y")) await say(text);
        release();
        await pending;
        const answer = c1.messages<GameServerMessage>().at(-1) as Search;
        expect(answer.hits.map((h) => h.text)).toEqual(["needle a", "needle old"]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("drops the hits of a channel deleted while storage is read", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        const { room, storage, c0, c1, channel } = await searchRoom(["needle old", ...filler(2 * CHAT_PAGE, "x"), "needle new"]);
        const { release } = holdReads(storage);
        const pending = send(room, c1, { type: "chatSearch", query: "needle" });
        await settle();
        await send(room, c1, { type: "leaveChannel", channel });
        await send(room, c0, { type: "leaveChannel", channel });
        expect(storage.data.has(chatPageKey(channel, 0))).toBe(false);
        release();
        await pending;
        expect(c1.messages<GameServerMessage>().at(-1)).toEqual({ type: "chatSearch", query: "needle", hits: [], more: false });
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("chatExport (#701)", () => {
    type Export = Extract<GameServerMessage, { type: "chatExport" }>;
    /** c0 and c1 share a private channel; c2 isn't in it. c0 posts `n` lines there, past the chat rate limit. */
    async function exportRoom(n: number) {
      const { room, storage } = await newRoom(3);
      const [c0, c1, c2] = ["tok0", "tok1", "tok2"].map((t) => connect(room, t)) as [Conn, Conn, Conn];
      await send(room, c0, { type: "createChannel", name: "crew", members: [lastView(c1).you.id] });
      const channel = lastView(c0).privateChannels[0]!.id;
      const say = async (text: string) => {
        vi.setSystemTime(Date.now() + 2_001);
        await send(room, c0, { type: "chat", channel, text });
      };
      for (let i = 0; i < n; i++) await say(`line ${i}`);
      return { room, storage, c0, c1, c2, channel, say };
    }
    const last = (c: Conn) => c.messages<GameServerMessage>().at(-1)!;

    it("sends the whole channel in one answer, oldest first, without ids, for members only; not recorded; rate-limited apart", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        // Seq 0 is c1's join line.
        const { room, storage, c1, c2, channel } = await exportRoom(3 * CHAT_PAGE);
        expect(storage.data.has(chatPageKey(channel, 1))).toBe(true);
        await send(room, c1, { type: "chatExport", channel });
        const answer = last(c1) as Export;
        expect(answer.type).toBe("chatExport");
        expect(answer.messages.map((m) => m.seq)).toEqual(Array.from({ length: 3 * CHAT_PAGE + 1 }, (_, i) => i));
        expect(answer.messages.at(-1)!.text).toBe(`line ${3 * CHAT_PAGE - 1}`);
        for (const m of answer.messages) expect(m).not.toHaveProperty("id");
        // One per 30 s per seat, and it never stops paging or searching.
        await send(room, c1, { type: "chatExport", channel });
        expect(last(c1)).toEqual({ type: "error", message: "too_many_exports" });
        await send(room, c1, { type: "chatPage", channel, page: 0 });
        expect(last(c1).type).toBe("chatPage");
        await send(room, c1, { type: "chatSearch", query: "line" });
        expect(last(c1).type).toBe("chatSearch");
        // Not a member, an unknown channel, the Mush channel to a human: one error, and storage is never read.
        const get = vi.spyOn(storage, "get");
        const refused = { type: "error", message: "chat_export_unavailable" };
        for (const on of [channel, "pc-999", "mush"]) {
          vi.setSystemTime(Date.now() + 30_001);
          await send(room, c2, { type: "chatExport", channel: on as ChannelId });
          expect(last(c2)).toEqual(refused);
        }
        expect(get).not.toHaveBeenCalled();
        const record = [...(await storage.list({ prefix: "input:" })).values()] as RecordedInput[];
        expect(record.some((r) => (r.input.type as string) === "chatExport")).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("loses no message and doubles none when pages seal while storage is read", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        // With the join line, 2 * CHAT_PAGE + 1 messages: page 0 stored, page 2 open with one message.
        const { room, storage, c1, channel, say } = await exportRoom(2 * CHAT_PAGE);
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        const real = storage.get.bind(storage);
        const get = vi.spyOn(storage, "get").mockImplementation((async (keys: string | string[]) => {
          if (Array.isArray(keys)) await gate;
          return real(keys as never);
        }) as never);
        const pending = send(room, c1, { type: "chatExport", channel });
        for (let i = 0; i < 20; i++) await Promise.resolve();
        expect(get).toHaveBeenCalled();
        // Pages 1 to 3 leave the state as page 5 begins.
        for (let i = 0; i < 3 * CHAT_PAGE; i++) await say(`more ${i}`);
        release();
        await pending;
        const answer = last(c1) as Export;
        expect(answer.messages.map((m) => m.seq)).toEqual(Array.from({ length: 5 * CHAT_PAGE + 1 }, (_, i) => i));
      } finally {
        vi.useRealTimers();
      }
    });

    it("refuses when the channel is gone by the time storage has been read", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        const { room, storage, c0, c1, channel } = await exportRoom(2 * CHAT_PAGE);
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        const real = storage.get.bind(storage);
        vi.spyOn(storage, "get").mockImplementation((async (keys: string | string[]) => {
          if (Array.isArray(keys)) await gate;
          return real(keys as never);
        }) as never);
        const pending = send(room, c1, { type: "chatExport", channel });
        for (let i = 0; i < 20; i++) await Promise.resolve();
        await send(room, c1, { type: "leaveChannel", channel });
        await send(room, c0, { type: "leaveChannel", channel });
        release();
        await pending;
        expect(last(c1)).toEqual({ type: "error", message: "chat_export_unavailable" });
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
