// The room log's read state on the client (#513): per-scope high-water counts and single-line reads.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameClientMessage, LogLine, LogReadMap, PlayerId, RoomId } from "@mush2/shared";
import { SEND_EVERY_MS } from "../src/chatRead.ts";
import {
  advance,
  createLogReadStore,
  hasUnreadDanger,
  logReadKey,
  shownInMode,
  unreadByChip,
  unreadKeys,
  type LogLocalReads,
  type LogReadState,
  type LogViewPart,
} from "../src/logRead.ts";

/** A public line; pass `room: undefined` for ship-wide. */
const line = (
  seq: number,
  key: string,
  opts: { room?: RoomId | undefined; level?: LogLine["level"]; own?: true; visibleTo?: LogLine["visibleTo"] } = {},
): LogLine => {
  const room = "room" in opts ? opts.room : ("BRIDGE" as RoomId);
  return {
    seq,
    cycle: 1,
    key,
    visibleTo: opts.visibleTo ?? "all",
    ...(room !== undefined ? { room } : {}),
    ...(opts.level ? { level: opts.level } : {}),
    ...(opts.own ? { own: opts.own } : {}),
  };
};

function view(lines: LogLine[], { room = "BRIDGE", id = "p0", alive = true }: { room?: string; id?: string; alive?: boolean } = {}): LogViewPart {
  return { log: lines, you: { id: id as PlayerId, room: room as RoomId, alive } };
}

const state = (read: LogReadMap | null, local: LogLocalReads = {}, body = "p0"): LogReadState => ({ body: body as PlayerId, read, local });

describe("room log read state, pure parts (#513)", () => {
  it("counts only unread non-own lines shown in the current room", () => {
    const v = view([
      line(0, "a"),
      line(1, "b", { own: true }),
      line(0, "c", { room: "LAB" }),
      line(0, "d", { room: undefined }),
      line(2, "e"),
      line(3, "f"),
    ]);
    expect(unreadKeys(v, state({ "r:BRIDGE": 1 }, { "r:BRIDGE": [2] }))).toEqual(["ship:0", "r:BRIDGE:3"]);
    expect(unreadKeys(v, state(null))).toEqual([]);
    expect(unreadKeys(view(v.log, { alive: false }), state({}))).toEqual(["r:BRIDGE:0", "ship:0", "r:BRIDGE:2", "r:BRIDGE:3"]);
    expect(unreadKeys(v, state({}, {}, "p1"))).toEqual([]);
  });

  it("reports unread danger only for unread non-own danger lines shown in the current room", () => {
    const v = view([
      line(0, "a", { level: "warning" }),
      line(0, "b", { room: "LAB", level: "danger" }),
      line(1, "c", { level: "danger" }),
      line(0, "d", { room: undefined, level: "danger" }),
    ]);
    expect(hasUnreadDanger(v, state({}))).toBe(true);
    expect(hasUnreadDanger(v, state({}, { "r:BRIDGE": [1], ship: [0] }))).toBe(false);
    expect(hasUnreadDanger(v, state({ "r:BRIDGE": 2 }))).toBe(true);
    expect(hasUnreadDanger(view([line(0, "a", { level: "warning" }), line(0, "b", { room: "LAB", level: "danger" })]), state({}))).toBe(false);
    expect(hasUnreadDanger(view([line(0, "a", { level: "danger", own: true })]), state({}))).toBe(false);
    expect(hasUnreadDanger(v, state(null))).toBe(false);
    expect(hasUnreadDanger(view(v.log, { alive: false }), state({}))).toBe(true);
  });

  it("advances each scope past read, own, and missing lines, stopping at the oldest unread line", () => {
    // seq 0..1 missing (pruned/coma), 2 read locally, 3 own, 4 unread, 5 read locally.
    const v = view([line(2, "a"), line(3, "b", { own: true }), line(4, "c"), line(5, "d")]);
    expect(advance(v, state({}, { "r:BRIDGE": [2, 5] }))).toEqual(state({ "r:BRIDGE": 4 }, { "r:BRIDGE": [5] }));
    // Reading 4 advances past both 4 and 5, dropping local reads.
    expect(advance(v, state({ "r:BRIDGE": 4 }, { "r:BRIDGE": [4, 5] }))).toEqual(state({ "r:BRIDGE": 6 }, {}));
  });

  it("does not advance private scope past an unread private line in another room", () => {
    const v = view([line(0, "a", { room: "LAB", visibleTo: ["p0"] }), line(1, "b", { room: "BRIDGE", visibleTo: ["p0"] })]);
    expect(advance(v, state({}, { private: [1] }))).toEqual(state({}, { private: [1] }));
  });
});

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const KEY = logReadKey("room1", "secret-token");

function setup(storage: ReturnType<typeof memoryStorage> | undefined = memoryStorage()) {
  const sent: GameClientMessage[] = [];
  // Whether the socket is open: while it isn't, a send doesn't go out (#609).
  const link = { open: true };
  const send = (m: GameClientMessage) => {
    if (!link.open) return false;
    sent.push(m);
    return true;
  };
  const store = createLogReadStore({ key: KEY, send, storage });
  return { store, sent, storage, link };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000_000_000);
});
afterEach(() => vi.useRealTimers());

describe("room log read store (#513)", () => {
  it("keeps lines arriving while online unread until marked read, while auto-reading own lines", () => {
    const { store, sent } = setup();
    const v1 = view([line(0, "a")]);
    store.onView(v1);
    store.fromServer({});
    expect(unreadKeys(v1, store.state())).toEqual(["r:BRIDGE:0"]);
    // A new line from someone else arrives while connected -> still unread!
    const v2 = view([line(0, "a"), line(1, "b"), line(2, "ownMove", { own: true })]);
    store.onView(v2);
    expect(unreadKeys(v2, store.state())).toEqual(["r:BRIDGE:0", "r:BRIDGE:1"]);
    // Mark 0 and 1 read -> advances past 0, 1, and own line 2 to 3.
    store.markRead("r:BRIDGE:0");
    store.markRead("r:BRIDGE:1");
    expect(unreadKeys(v2, store.state())).toEqual([]);
    vi.advanceTimersByTime(SEND_EVERY_MS);
    expect(sent).toEqual([{ type: "logRead", read: { "r:BRIDGE": 3 } }]);
  });

  it("remembers what was read in a room when leaving and returning, while new events while away are unread", () => {
    const { store } = setup();
    const bridge1 = view([line(0, "a"), line(1, "b")]);
    store.onView(bridge1);
    store.fromServer({});
    store.markAll("both");
    expect(store.state().read).toEqual({ "r:BRIDGE": 2 });
    // Leave Bridge for Lab.
    const lab = view([line(0, "entered", { room: "LAB", own: true })], { room: "LAB" });
    store.onView(lab);
    expect(unreadKeys(lab, store.state())).toEqual([]);
    // Frieda spikes under a camera in Bridge (seq 2) while away; we re-enter Bridge (seq 3, own).
    const bridge2 = view([line(0, "a"), line(1, "b"), line(2, "friedaSpiked", { level: "danger" }), line(3, "entered", { own: true })]);
    store.onView(bridge2);
    expect(unreadKeys(bridge2, store.state())).toEqual(["r:BRIDGE:2"]);
    expect(hasUnreadDanger(bridge2, store.state())).toBe(true);
  });

  it("reloads persisted read counts from storage and merges higher counts from server", () => {
    const storage = memoryStorage();
    const a = setup(storage);
    const v = view([line(0, "a"), line(1, "b"), line(2, "c")]);
    a.store.onView(v);
    a.store.fromServer({});
    a.store.markRead("r:BRIDGE:0");
    // Reload in a fresh store on the same storage.
    const b = setup(storage);
    b.store.onView(v);
    b.store.fromServer({ "r:BRIDGE": 2 });
    expect(unreadKeys(v, b.store.state())).toEqual(["r:BRIDGE:2"]);
  });

  it("re-sends reads that were flushed while offline once reconnect brings the server's lower map", () => {
    const { store, sent } = setup();
    const v = view([line(0, "a"), line(1, "b")]);
    store.onView(v);
    store.fromServer({});
    store.markRead("r:BRIDGE:0");
    // Flushed while offline (message dropped on the wire).
    store.flush();
    expect(sent).toEqual([{ type: "logRead", read: { "r:BRIDGE": 1 } }]);
    sent.length = 0;
    // Reconnect: server still reports empty map `{}`. Store must schedule a resend of `r:BRIDGE: 1`.
    store.fromServer({});
    vi.advanceTimersByTime(SEND_EVERY_MS);
    expect(sent).toEqual([{ type: "logRead", read: { "r:BRIDGE": 1 } }]);
  });

  it("leaves the server's counts as they were when a send doesn't go out, and sends on reconnect (#609)", () => {
    const { store, sent, link } = setup();
    const v = view([line(0, "a"), line(1, "b")]);
    store.onView(v);
    store.fromServer({});
    link.open = false;
    store.markRead("r:BRIDGE:0");
    store.flush();
    expect(sent).toEqual([]);
    link.open = true;
    store.flush();
    expect(sent).toEqual([{ type: "logRead", read: { "r:BRIDGE": 1 } }]);
    store.flush();
    expect(sent).toHaveLength(1);
  });

  it("resets read state when the body changes (Transfer)", () => {
    const { store } = setup();
    store.onView(view([line(0, "a")]));
    store.fromServer({ "r:BRIDGE": 1 });
    const otherBody = view([line(0, "a")], { id: "p1" });
    store.onView(otherBody);
    expect(store.state().body).toBe("p1");
    expect(unreadKeys(otherBody, store.state())).toEqual(["r:BRIDGE:0"]);
  });
});

describe("room log modes (#578)", () => {
  const mine = (seq: number, key: string, room: RoomId | undefined = "BRIDGE" as RoomId, level?: LogLine["level"]) =>
    line(seq, key, { room, visibleTo: ["p0" as PlayerId], ...(level ? { level } : {}) });
  // On the Bridge: a room line, a ship-wide line, a private line here, and an unread private line from the Lab.
  const lines = () => [line(0, "room"), line(0, "ship", { room: undefined }), mine(0, "lab", "LAB" as RoomId, "danger"), mine(1, "here")];
  const keysIn = (mode: "room" | "mine" | "both") => lines().filter((l) => shownInMode(l, "BRIDGE" as RoomId, mode)).map((l) => l.key);

  it("filters by mode", () => {
    expect(keysIn("room")).toEqual(["room", "ship"]);
    expect(keysIn("both")).toEqual(["room", "ship", "here"]);
    expect(keysIn("mine")).toEqual(["lab", "here"]);
  });

  it("counts private lines from every room in the badge, danger and the Mine chip", () => {
    const v = view(lines());
    expect(unreadKeys(v, state({}))).toEqual(["r:BRIDGE:0", "ship:0", "private:0", "private:1"]);
    expect(unreadByChip(v, state({}))).toEqual({ room: 2, mine: 2, mineHere: 1, roomDanger: false, mineDanger: true, mineHereDanger: false });
    expect(hasUnreadDanger(v, state({}))).toBe(true);
  });

  it.each([
    ["room", { "r:BRIDGE": 1, ship: 1 }, ["private:0", "private:1"]],
    ["mine", { private: 2 }, ["r:BRIDGE:0", "ship:0"]],
    ["both", { "r:BRIDGE": 1, ship: 1, private: 2 }, []],
  ] as const)("marks what %s covers", (mode, read, left) => {
    const { store } = setup();
    const v = view(lines());
    store.onView(v);
    store.fromServer({});
    store.markAll(mode);
    expect(store.state().read).toEqual(read);
    expect(unreadKeys(v, store.state())).toEqual(left);
  });

  it.each(["mine", "both"] as const)("keeps private lines read after a reload with empty storage (%s)", (mode) => {
    const first = setup();
    const v = view(lines());
    first.store.onView(v);
    first.store.fromServer({});
    first.store.markAll(mode);
    first.store.flush();
    const sent = first.sent.at(-1);
    expect(sent).toMatchObject({ type: "logRead", read: { private: 2 } });
    // A new tab or device: nothing in storage, only what the server got.
    const fresh = setup(memoryStorage());
    fresh.store.onView(v);
    fresh.store.fromServer(sent?.type === "logRead" ? sent.read : {});
    expect(unreadByChip(v, fresh.store.state()).mine).toBe(0);
  });
});

describe("watching another room through its camera (#713)", () => {
  const lines = [line(0, "here"), line(0, "there", { room: "REFECTORY" as RoomId, level: "danger" }), line(0, "elsewhere", { room: "LABORATORY" as RoomId })];
  const on: LogViewPart = { ...view(lines), watching: { room: "REFECTORY" as RoomId } };
  const state: LogReadState = { body: "p0" as PlayerId, read: {}, local: {} };

  it("counts both rooms' lines while watching, and yours alone after", () => {
    expect(unreadKeys(on, state)).toEqual(["r:BRIDGE:0", "r:REFECTORY:0"]);
    expect(hasUnreadDanger(on, state)).toBe(true);
    expect(unreadKeys(view(lines), state)).toEqual(["r:BRIDGE:0"]);
    expect(hasUnreadDanger(view(lines), state)).toBe(false);
  });

  it("marks one room's lines read without the other's, and sends both rooms' counts", () => {
    const sent: LogReadMap[] = [];
    const store = createLogReadStore({ key: "k", storage: undefined, send: (m) => (m.type === "logRead" && sent.push(m.read), true) });
    store.onView(on);
    store.fromServer({});
    store.markAll("room", "REFECTORY" as RoomId);
    expect(unreadKeys(on, store.state())).toEqual(["r:BRIDGE:0"]);
    store.markAll("room");
    store.flush();
    expect(Object.assign({}, ...sent)).toEqual({ "r:REFECTORY": 1, "r:BRIDGE": 1 });
  });
});
