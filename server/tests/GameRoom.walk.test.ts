// The server decides who holds a cell (#799): a walk to a roommate's is answered with `walkRefused`.
import { CAMERA_EQUIPMENT, cameraEquipmentId, type GameServerMessage, type RecordedInput } from "@mush2/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeServer, type FakeStorage } from "../src/testing/fakes.ts";
import { connect, gameOf, lastView, newRoom, send, type Conn } from "./gameRoomHarness.ts";

// Mocked before the harness imports GameRoom, so the room extends the fake server.
vi.mock("partyserver", () => ({ Server: FakeServer }));

const walk = (x: number, y: number, over: object = {}) => ({ type: "walk", x, y, sitting: false, ...over });
const refusals = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "walkRefused");
const errors = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "error");
const recorded = (storage: FakeStorage) => [...storage.data].filter(([k]) => k.startsWith("input:")).map(([, v]) => (v as RecordedInput).input);

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 19, 14) });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Two seats in one room. */
async function two() {
  const { room, storage } = await newRoom();
  const a = connect(room, "tok0"), b = connect(room, "tok1");
  const [ida, idb] = [lastView(a).you.id, lastView(b).you.id];
  const spotOf = (id: string) => gameOf(room).players.find((p) => p.id === id)!.spot;
  for (const p of gameOf(room).players) p.room = "LABORATORY";
  return { room, storage, a, b, ida, idb, spotOf };
}

describe("GameRoom walks (#799)", () => {
  it("of two people picking one cell at once, the first keeps it and only the second is refused", async () => {
    const { room, storage, a, b, ida, idb, spotOf } = await two();
    await Promise.all([send(room, a, walk(3, 4)), send(room, b, walk(3, 4))]);
    expect(spotOf(ida)).toEqual({ kind: "cell", x: 3, y: 4 });
    expect(spotOf(idb)).toBeUndefined();
    expect(refusals(a)).toEqual([]);
    expect(refusals(b)).toEqual([{ type: "walkRefused", x: 3, y: 4 }]);
    expect(errors(b)).toEqual([]);
    // Refused, it is no input: a replay never sees it.
    expect(recorded(storage).filter((i) => i.type === "walk")).toHaveLength(1);
    // Another cell is theirs.
    await send(room, b, walk(3, 5));
    expect(spotOf(idb)).toEqual({ kind: "cell", x: 3, y: 5 });
  });

  it("shows someone watching the room through its camera a walk in it, and nobody else elsewhere (#713)", async () => {
    const { room, a, b, ida, idb } = await two();
    const game = gameOf(room);
    const [walker, watcher] = [game.players.find((p) => p.id === ida)!, game.players.find((p) => p.id === idb)!];
    watcher.room = "REFECTORY";
    for (const r of ["LABORATORY", "REFECTORY"]) (game.equipment[r] ??= []).push({ id: cameraEquipmentId(r), type: CAMERA_EQUIPMENT });
    const updates = () => b.messages<GameServerMessage>().filter((m) => m.type === "view" || m.type === "viewDiff").length;
    const before = updates();
    await send(room, a, walk(3, 4));
    expect(updates()).toBe(before);
    // The game is a new object after each input.
    gameOf(room).players.find((p) => p.id === idb)!.skills = ["watchman"];
    await send(room, b, { type: "action", action: { type: "watch", room: "LABORATORY" } });
    await send(room, a, walk(3, 5));
    expect(lastView(b).players.find((p) => p.id === walker.id)?.spot).toEqual({ kind: "cell", x: 3, y: 5 });
  });

  it("lets people share when the client found no free cell, and doesn't record that it said so", async () => {
    const { room, storage, a, b, idb, spotOf } = await two();
    await send(room, a, walk(3, 4));
    await send(room, b, walk(3, 4, { crowded: true }));
    expect(spotOf(idb)).toEqual({ kind: "cell", x: 3, y: 4 });
    expect(refusals(b)).toEqual([]);
    const walks = recorded(storage).filter((i) => i.type === "walk");
    expect(walks).toHaveLength(2);
    for (const w of walks) expect(w).not.toHaveProperty("crowded");
  });
});
