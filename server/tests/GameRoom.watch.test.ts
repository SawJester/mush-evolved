// A dead Mush watching a living Mush teammate (#514): the room side, headless.
import { CAMERA_EQUIPMENT, cameraEquipmentId, CHAT_PAGE, GRAVEYARD_CHANNEL, roomChannel, swapMinds, type GameServerMessage, type GameState } from "@mush2/shared";
import { describe, expect, it, vi } from "vitest";
import { ChatReads } from "../src/chatReads.ts";
import { FakeServer, FakeStorage } from "../src/testing/fakes.ts";
import { asRoom, connected, gameOf, lastView, newRoom, send, type Conn, type Room } from "./gameRoomHarness.ts";

vi.mock("partyserver", () => ({ Server: FakeServer }));

/** p0 and p1 Mush, p2 human; p0 dead. Saved, so a restart sees it. */
async function ship(storage = new FakeStorage()) {
  const { room } = await newRoom(3, storage);
  const game = gameOf(room);
  for (const p of game.players) p.role = p.id === "p0" || p.id === "p1" ? "mush" : "human";
  game.players.find((p) => p.id === "p0")!.alive = false;
  await internals(room).persist();
  return { room, storage, game };
}

const internals = (room: Room) =>
  room as unknown as {
    persist(): Promise<void>;
    broadcastViews(room?: string): void;
    sidecars: { freeSeat(seat: string): string[] };
  };
const player = (game: GameState, id: string) => game.players.find((p) => p.id === id)!;
const errors = (c: Conn) => c.messages<GameServerMessage>().flatMap((m) => (m.type === "error" ? [m.message] : []));

describe("watching a teammate (#514)", () => {
  it("sends a dead Mush their teammate's view, saved by mind, and stops on null", async () => {
    const { room, storage } = await ship();
    const dead = await connected(room, "tok0");
    expect(lastView(dead).watchable).toEqual(["p1"]);
    await send(room, dead, { type: "watch", target: "p1" });
    expect(lastView(dead).you.id).toBe("p1");
    expect(lastView(dead).spectating).toEqual({ level: "teammate", viewer: "p0", targets: ["p1"] });
    expect(lastView(dead).actions).toEqual([]);
    expect(storage.data.get("watch:p0")).toBe("p1");
    await send(room, dead, { type: "watch", target: null });
    expect(lastView(dead).you.id).toBe("p0");
    expect(lastView(dead).spectating).toBeUndefined();
    expect(storage.data.has("watch:p0")).toBe(false);
  });

  it("refuses a human target, a living watcher, and an unknown body", async () => {
    const { room } = await ship();
    const dead = await connected(room, "tok0");
    const living = await connected(room, "tok1");
    await send(room, dead, { type: "watch", target: "p2" });
    await send(room, dead, { type: "watch", target: "nobody" });
    await send(room, living, { type: "watch", target: "p0" });
    expect(errors(dead)).toEqual(["cant_watch", "cant_watch"]);
    expect(errors(living)).toEqual(["cant_watch"]);
    expect(lastView(dead).you.id).toBe("p0");
  });

  it("keeps watching across a restart and on another device", async () => {
    const { room, storage } = await ship();
    await send(room, await connected(room, "tok0"), { type: "watch", target: "p1" });
    const revived = asRoom(storage);
    await revived.onStart();
    const again = await connected(revived, "tok0", "second");
    expect(lastView(again).you.id).toBe("p1");
  });

  it("follows the teammate's mind across a Transfer", async () => {
    const { room, game } = await ship();
    const dead = await connected(room, "tok0");
    await send(room, dead, { type: "watch", target: "p1" });
    swapMinds(game, player(game, "p1"), player(game, "p2"));
    internals(room).broadcastViews();
    expect(lastView(dead).you.id).toBe("p2");
  });

  it("stops when the teammate dies, even on a broadcast only to the teammate's room", async () => {
    const { room, game, storage } = await ship();
    player(game, "p0").room = "BRIDGE";
    player(game, "p1").room = "LABORATORY";
    const dead = await connected(room, "tok0");
    await send(room, dead, { type: "watch", target: "p1" });
    player(game, "p1").alive = false;
    internals(room).broadcastViews("LABORATORY");
    expect(lastView(dead).you.id).toBe("p0");
    expect(lastView(dead).spectating).toBeUndefined();
    await Promise.resolve();
    expect(storage.data.has("watch:p0")).toBe(false);
  });

  it("hears the teammate's room when only that room is told", async () => {
    const { room, game } = await ship();
    player(game, "p0").room = "BRIDGE";
    player(game, "p1").room = "LABORATORY";
    const dead = await connected(room, "tok0");
    await send(room, dead, { type: "watch", target: "p1" });
    const before = dead.messages<GameServerMessage>().filter((m) => m.type === "view" || m.type === "viewDiff").length;
    // Mutate a view-visible field in LABORATORY so the broadcast isn't skipped as a no-op (#338).
    player(game, "p1").ap -= 1;
    internals(room).broadcastViews("LABORATORY");
    expect(dead.messages<GameServerMessage>().filter((m) => m.type === "view" || m.type === "viewDiff").length).toBe(before + 1);
  });

  it("still posts in the graveyard while watching, and the post shows beside the teammate's chat", async () => {
    const { room } = await ship();
    const dead = await connected(room, "tok0");
    await send(room, dead, { type: "watch", target: "p1" });
    await send(room, dead, { type: "chat", channel: GRAVEYARD_CHANNEL, text: "hello from below" });
    const v = lastView(dead);
    expect(v.you.id).toBe("p1");
    expect(v.chat.some((m) => m.channel === GRAVEYARD_CHANNEL && m.text === "hello from below")).toBe(true);
  });

  it("reads graveyard pages as the watcher, and the teammate's channels as the teammate", async () => {
    const { room } = await ship();
    const dead = await connected(room, "tok0");
    await send(room, dead, { type: "chat", channel: GRAVEYARD_CHANNEL, text: "grave note" });
    await send(room, dead, { type: "watch", target: "p1" });
    await send(room, dead, { type: "chatPage", channel: GRAVEYARD_CHANNEL, page: 0 });
    const page = dead.messages<GameServerMessage>().filter((m) => m.type === "chatPage").at(-1);
    expect(page && page.type === "chatPage" && page.messages.map((m) => m.text)).toEqual(["grave note"]);
  });

  it("shows nothing of the room the teammate watches through a camera: no view, page, search or export (#713)", async () => {
    const { room, game } = await ship();
    const [away, home] = ["REFECTORY", "LABORATORY"];
    player(game, "p0").room = "BRIDGE";
    player(game, "p1").room = home!;
    player(game, "p2").room = away!;
    player(game, "p1").skills = ["watchman"];
    for (const r of [home!, away!]) (game.equipment[r] ??= []).push({ id: cameraEquipmentId(r), type: CAMERA_EQUIPMENT });
    const [dead, mate, other] = [await connected(room, "tok0"), await connected(room, "tok1"), await connected(room, "tok2")];
    await send(room, mate, { type: "action", action: { type: "watch", room: away! } });
    expect(lastView(mate).watching?.room).toBe(away);
    await send(room, other, { type: "chat", channel: roomChannel(away!), text: "overheard needle" });
    expect(lastView(mate).chat.some((m) => m.text === "overheard needle")).toBe(true);
    await send(room, dead, { type: "watch", target: "p1" });
    const channel = roomChannel(away!);
    await send(room, dead, { type: "chatPage", channel, page: 0 });
    await send(room, dead, { type: "chatSearch", query: "needle" });
    await send(room, dead, { type: "chatExport", channel });
    expect(lastView(dead).you.id).toBe("p1");
    expect(lastView(dead).watching).toBeNull();
    expect(JSON.stringify(dead.messages())).not.toContain("overheard");
    // The Watchman's own page works, and their post there reaches the room signed by the camera.
    await send(room, mate, { type: "chatPage", channel, page: 0 });
    expect(JSON.stringify(mate.messages<GameServerMessage>().filter((m) => m.type === "chatPage"))).toContain("overheard");
    await send(room, mate, { type: "chat", channel, text: "I see you" });
    expect(lastView(other).chat.find((m) => m.text === "I see you")).toMatchObject({ from: null, viaCamera: true });
  });

  it("leaves out the teammate's channels when the watch ends during a search's last read (#835)", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const { room, storage } = await ship();
      const mate = await connected(room, "tok1");
      await send(room, mate, { type: "createChannel", name: "crew", members: ["p2"] });
      const channel = lastView(mate).privateChannels[0]!.id;
      for (const text of ["needle", ...Array.from({ length: 3 * CHAT_PAGE }, (_, i) => `x ${i}`)]) {
        vi.setSystemTime(Date.now() + 2_001);
        await send(room, mate, { type: "chat", channel, text });
      }
      /** p0 searches while watching p1; `after[n]` is whom they watch once the nth storage read has begun. */
      const search = async (after: (string | undefined)[]) => {
        let watched: string | undefined = "p1";
        let reads = 0;
        const sent: GameServerMessage[] = [];
        const get = (keys: never) => {
          if (reads < after.length) watched = after[reads];
          reads++;
          return storage.get(keys);
        };
        const reader = new ChatReads({
          roomId: () => "room",
          game: () => gameOf(room),
          body: (seat) => seat,
          watchedBody: () => watched,
          allow: () => true,
          send: (_, msg) => void sent.push(msg),
          connections: () => [],
          storage: () => ({ get }) as never,
        });
        await reader.sendChatSearch(mate as never, "p0", "p0", { query: "needle" });
        expect(reads).toBeGreaterThanOrEqual(Math.max(1, after.length));
        return sent.at(-1);
      };
      expect(await search([])).toMatchObject({ hits: [{ text: "needle" }] });
      expect(await search(["p2"])).toMatchObject({ hits: [{ text: "needle" }] });
      // Another teammate during the first scan (two reads here), then nobody during the scan that change caused.
      expect(await search(["p2", "p2", undefined])).toMatchObject({ hits: [], more: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it("frees the watch with the seat", async () => {
    const { room } = await ship();
    expect(internals(room).sidecars.freeSeat("p0")).toContain("watch:p0");
  });
});
