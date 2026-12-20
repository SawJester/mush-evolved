// Room log read state (#513, logRead.ts): per-scope high-water counts (`r:<room>`, `"ship"`, `"private"`),
// raised only, clamped to readable scopes, reset when the body changes.
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { logPrivate, logPublic, startLogSeen, withLogActor, withNinjaActor } from "../src/log.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { isLogScope, logLineKey, logReadFor, logScope, mergeLogRead, parseLogKey, parseLogRead, type LogRead } from "../src/logRead.ts";
import { makeSeats } from "./support.ts";

function setup() {
  const state = createGame(makeSeats(3), DEFAULT_CONFIG, 1);
  const body = state.players[0]!;
  body.room = "BRIDGE";
  state.logSeq = { ship: 5, BRIDGE: 8, LABORATORY: 12 };
  body.privateLogSeq = 3;
  return { state, body };
}

describe("logScope / logLineKey / parseLogKey", () => {
  it("maps public room, ship-wide, and private lines to non-colliding scopes", () => {
    expect(logScope({ room: "BRIDGE", visibleTo: "all" })).toBe("r:BRIDGE");
    expect(logScope({ room: undefined, visibleTo: "all" })).toBe("ship");
    expect(logScope({ room: "BRIDGE", visibleTo: ["p0"] })).toBe("private");
    expect(logLineKey({ room: "BRIDGE", visibleTo: "all", seq: 4 })).toBe("r:BRIDGE:4");
    expect(parseLogKey("r:BRIDGE:4")).toEqual({ scope: "r:BRIDGE", seq: 4 });
    expect(parseLogKey("ship:0")).toEqual({ scope: "ship", seq: 0 });
    expect(parseLogKey("private:2")).toEqual({ scope: "private", seq: 2 });
    expect(parseLogKey("bad")).toBeNull();
    expect(parseLogKey("r::1")).toBeNull();
    expect(isLogScope("r:BRIDGE")).toBe(true);
    expect(isLogScope("r:")).toBe(false);
    expect(isLogScope("other")).toBe(false);
  });
});

describe("logReadFor", () => {
  it("starts a seat with no record (or an old-shape record) with empty counts", () => {
    const { state, body } = setup();
    expect(logReadFor(undefined, state, body)).toEqual({ body: body.id, read: {} });
    expect(logReadFor({ body: body.id } as unknown as LogRead, state, body)).toEqual({ body: body.id, read: {} });
  });

  it("starts over when the record counted for another body (a Transfer)", () => {
    const { state, body } = setup();
    expect(logReadFor({ body: "p3", read: { "r:BRIDGE": 4, ship: 2 } }, state, body)).toEqual({ body: body.id, read: {} });
  });

  it("clamps readable scopes and preserves other rooms' stored counts without touching unseen logSeq", () => {
    const { state, body } = setup();
    const stored: LogRead = { body: body.id, read: { "r:BRIDGE": 50, ship: 3, private: 99, "r:LABORATORY": 7 } };
    expect(logReadFor(stored, state, body)).toEqual({
      body: body.id,
      read: { "r:BRIDGE": 8, ship: 3, private: 3, "r:LABORATORY": 7 },
    });
  });
});

describe("mergeLogRead", () => {
  it("raises readable scopes clamped to their counters, and ignores other rooms so clients cannot probe them", () => {
    const { state, body } = setup();
    const record: LogRead = { body: body.id, read: { "r:BRIDGE": 2, ship: 1 } };
    const { record: next, raised } = mergeLogRead(state, body, record, {
      "r:BRIDGE": 99,
      ship: 4,
      private: 10,
      "r:LABORATORY": 999,
    });
    expect(raised).toEqual({ "r:BRIDGE": 8, ship: 4, private: 3 });
    expect(next).toEqual({ body: body.id, read: { "r:BRIDGE": 8, ship: 4, private: 3 } });
  });

  it("never lowers counts and returns empty raised when nothing increased", () => {
    const { state, body } = setup();
    const record: LogRead = { body: body.id, read: { "r:BRIDGE": 5, ship: 5 } };
    const { record: next, raised } = mergeLogRead(state, body, record, { "r:BRIDGE": 3, ship: 5, "r:LABORATORY": 1 });
    expect(raised).toEqual({});
    expect(next).toEqual(record);
  });

  it("ignores all scopes while comatose, and non-ship scopes when dead (cannot probe logSeq)", () => {
    const { state, body } = setup();
    const record: LogRead = { body: body.id, read: {} };
    // Comatose: cannot probe room, ship, or private.
    body.statusCycles.coma = 2;
    expect(mergeLogRead(state, body, record, { "r:BRIDGE": 999, ship: 999, private: 999 }).raised).toEqual({});
    // Dead (not comatose): can only read ship, never room or private.
    delete body.statusCycles.coma;
    body.alive = false;
    expect(mergeLogRead(state, body, record, { "r:BRIDGE": 999, ship: 999, private: 999 }).raised).toEqual({ ship: 5 });
  });
});

describe("parseLogRead", () => {
  it("accepts valid scopes and safe non-negative counts, rejecting invalid keys or values", () => {
    expect(parseLogRead({ "r:BRIDGE": 3, ship: 0, private: 2 })).toEqual({ "r:BRIDGE": 3, ship: 0, private: 2 });
    expect(parseLogRead({ bad: 1 })).toBeNull();
    expect(parseLogRead({ "r:BRIDGE": -1 })).toBeNull();
    expect(parseLogRead({ "r:BRIDGE": 1.5 })).toBeNull();
    expect(parseLogRead(null)).toBeNull();
    expect(parseLogRead([])).toBeNull();
  });
});

describe("viewFor log read fields (hidden-information checks)", () => {
  it("strips logSeq, privateLogSeq, actor, and privateSeq, sets own only for the actor, and keeps public seq gap-free", () => {
    const { state } = setup();
    const [p0, p1] = [state.players[0]!, state.players[1]!];
    p0.room = p1.room = "BRIDGE";
    state.logSeq = { ship: 1 };
    p0.privateLogSeq = 0;
    p1.privateLogSeq = 0;

    withLogActor(p0.id, () => logPublic(state, "BRIDGE", "firstPublic", { name: p0.character }));
    withLogActor(p0.id, () => logPrivate(state, p0.id, "secretThought"));
    withLogActor(p0.id, () => withNinjaActor(p0.id, () => logPublic(state, "BRIDGE", "ninjaMove", { name: p0.character })));

    const v0 = viewFor(state, p0.id);
    const v1 = viewFor(state, p1.id);

    for (const v of [v0, v1]) {
      expect("logSeq" in v).toBe(false);
      expect("privateLogSeq" in v.you).toBe(false);
      for (const entry of v.log) {
        expect("actor" in entry).toBe(false);
        expect("privateSeq" in entry).toBe(false);
      }
    }

    // Public room seq has no gap from p0's private line.
    const bridgeFor1 = v1.log.filter((e) => e.room === "BRIDGE");
    expect(bridgeFor1.map((e) => [e.key, e.seq, e.own])).toEqual([
      ["firstPublic", 0, undefined],
      ["ninjaMove", 1, undefined],
    ]);

    // p0 sees own: true on its own lines (including its Ninja-masked line), and private seq 0.
    const bridgeFor0 = v0.log.filter((e) => e.room === "BRIDGE");
    expect(bridgeFor0.map((e) => [e.key, e.seq, e.own])).toEqual([
      ["firstPublic", 0, true],
      ["secretThought", 0, true],
      ["ninjaMove", 1, true],
    ]);
  });

  it("clears actor and renumbers privateSeq across all of state.log on Transfer (no Ninja own leak or Tracker seq collision)", () => {
    const { state } = setup();
    const p0 = state.players[0]!;
    p0.room = "BRIDGE";
    state.cycle = 1;
    p0.privateLogSeq = 50; // simulates 50 pruned private lines from earlier cycles
    withLogActor(p0.id, () => logPrivate(state, p0.id, "oldPrivate"));
    // Advance past the default logWindow (still within Tracker's window) and write a Ninja line + a recent private line.
    state.cycle = state.config.logWindow.cycles + 1;
    withLogActor(p0.id, () => withNinjaActor(p0.id, () => logPublic(state, "BRIDGE", "ninjaMove", { name: p0.character })));
    withLogActor(p0.id, () => logPrivate(state, p0.id, "newPrivate"));

    // Transfer into p0's body calls startLogSeen.
    startLogSeen(state, p0);

    // Ninja line must NOT show own: true for the new mind.
    const afterTransfer = viewFor(state, p0.id);
    const ninja = afterTransfer.log.find((e) => e.key === "ninjaMove");
    expect(ninja?.own).toBeUndefined();

    // Even if the new mind later learns Tracker, oldPrivate + newPrivate have unique renumbered seqs (0, 1) with no leak of 50.
    p0.skills.push("hunt");
    withLogActor(p0.id, () => logPrivate(state, p0.id, "afterTracker"));
    const withTracker = viewFor(state, p0.id).log.filter((e) => e.visibleTo !== "all");
    expect(withTracker.map((e) => [e.key, e.seq, e.own])).toEqual([
      ["oldPrivate", 0, undefined],
      ["newPrivate", 1, undefined],
      ["afterTracker", 2, true],
    ]);
  });

  it("preserves monotonic privateSeq on pre-coma private lines when startLogSeen runs during coma", () => {
    const { state } = setup();
    const p0 = state.players[0]!;
    p0.room = "BRIDGE";
    p0.privateLogSeq = 10;
    logPrivate(state, p0.id, "beforeComa1");
    logPrivate(state, p0.id, "beforeComa2");
    // Enter coma, then Transfer into p0's body (`startLogSeen` runs while comatose).
    p0.statusCycles.coma = 2;
    startLogSeen(state, p0);
    // Wake up and write a new private line: pre-coma lines must have unique monotonic seqs (0, 1) and new line gets 2.
    delete p0.statusCycles.coma;
    logPrivate(state, p0.id, "afterComa");
    const priv = viewFor(state, p0.id).log.filter((e) => e.visibleTo !== "all");
    expect(priv.map((e) => [e.key, e.seq])).toEqual([
      ["beforeComa1", 0],
      ["beforeComa2", 1],
      ["afterComa", 2],
    ]);
  });
});
