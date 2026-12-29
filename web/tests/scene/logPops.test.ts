// Which log lines pop up in the room view, and over what (#927).

import { SOMEONE, type LogLine, type PlayerView } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import en from "../../src/locales/en/game.json" with { type: "json" };
import { capPops, MAX_POPS, popSource, popStep, ROUTINE_AT_CYCLE, SKIPPED_LINES, type LogPop, type PopView } from "../../src/scene/logPops.ts";

const ROOM = "LABORATORY";
const view = {
  you: { id: "me", character: "chun", room: ROOM },
  players: [{ id: "p2", character: "paola" }, { id: "p3", character: "kuanti" }],
  hostiles: [{ id: "h1", kind: "intruder" }, { id: "h2", kind: "vermin" }, { id: "h3", kind: "vermin" }],
  roomItems: [
    { id: "d1", type: "support_drone", drone: { name: "Robbie", serial: 42, upgrades: [] } },
    { id: "d2", type: "support_drone", customName: "Bip", drone: { name: "Robbie", serial: 7, upgrades: [] } },
  ],
  roomEquipment: [{ id: "bed1", type: "BED" }, { id: "bed2", type: "BED" }, { id: "scan", type: "MYCOSCAN" }],
} as unknown as PopView;

const line = (key: string, over: Partial<LogLine> & { id?: number; actor?: string } = {}): LogLine => ({ seq: 0, cycle: 1, key, room: ROOM, visibleTo: "all", ...over }) as LogLine;
const mine = (key: string, over: Partial<LogLine> = {}) => line(key, { visibleTo: ["me"], kind: "private", ...over });
const at = (e: LogLine, observer = false) => {
  const s = popSource(e, view, observer);
  return s && `${s.kind}:${s.id}`;
};

describe("popSource", () => {
  it("is the character who acted, even when the line names someone else too", () => {
    expect(at(line("punched", { params: { name: "paola", target: "kuanti" } }))).toBe("person:p2");
    expect(at(line("sabotaged", { params: { name: "paola", equipment: "MYCOSCAN" } }))).toBe("person:p2");
    expect(at(mine("flirtedWithYou", { params: { name: "paola" } }))).toBe("person:p2");
    expect(at(line("cooked", { params: { name: "ian" } }))).toBeNull();
  });

  it("is the reader where the line names the other person", () => {
    for (const key of ["flirted", "bonded", "shareDid", "examinePlayer"]) expect(at(mine(key, { params: { name: "paola" } })), key).toBe("person:me");
  });

  it("is the reader of a private line that names no one, also when watched by all-seeing", () => {
    expect(at(mine("repairFailed", { params: { equipment: "MYCOSCAN" } }))).toBe("person:me");
    // Paola punched them, but the wound is theirs.
    expect(at(line("wounded", { visibleTo: ["p3"], kind: "private", actor: "p2" }))).toBe("person:p3");
    expect(at(line("wounded", { visibleTo: ["p3", "p2"], kind: "private" }))).toBeNull();
  });

  it("never says who is behind a masked line, unless the viewer's own data does", () => {
    const masked = { params: { name: SOMEONE, target: "paola" } };
    expect(at(line("punched", masked))).toBeNull();
    expect(at(line("punched", { ...masked, own: true }))).toBe("person:me");
    expect(at(line("punched", { ...masked, maskedActor: "kuanti" }))).toBe("person:p3");
    expect(at(line("delogged"))).toBeNull();
    expect(at(line("delogged", { maskedActor: "kuanti" }))).toBe("person:p3");
    // An own line in a view with no self.
    expect(at(line("punched", { ...masked, own: true }), true)).toBeNull();
  });

  it("finds hostiles and drones, but never picks between two", () => {
    expect(at(line("hostileBit", { params: { hostile: "vermin", hostileId: "h3", target: "paola" } }))).toBe("hostile:h3");
    expect(at(line("hostilePunched", { params: { hostile: "intruder", target: "paola" } }))).toBe("hostile:h1");
    expect(at(line("hostileBit", { params: { hostile: "vermin", target: "paola" } }))).toBeNull();
    expect(at(line("droneExtinguished", { params: { drone: "Robbie", serial: 42 } }))).toBe("drone:d1");
    expect(at(line("droneExtinguished", { params: { drone: "Bip" } }))).toBe("drone:d2");
    expect(at(line("droneExtinguished", { params: { drone: "Robbie", serial: 7 } }))).toBeNull();
  });

  it("is the equipment a line is about only when the room has one of it", () => {
    expect(at(line("mycoscanBuilt"))).toBe("equipment:scan");
    expect(at(line("equipmentBroken", { params: { equipment: "BED" } }))).toBeNull();
    // Nobody is guessed from `own`: the alarm rang, whoever set it off.
    expect(at(line("mycoAlarmRang", { own: true }))).toBeNull();
  });

  it("is whoever was thrown in, not whoever threw them", () => {
    expect(at(line("thrownIn", { params: { target: "paola", room: "BRIDGE" } }))).toBe("person:p2");
    expect(at(line("thrownIn", { params: { target: SOMEONE, room: "BRIDGE" } }))).toBeNull();
  });

  // A new line that names the other person while talking to its reader needs its own rule.
  it("has a rule for every second-person line that names someone", () => {
    const texts = Object.entries(en.logEvent).filter(([, text]) => typeof text === "string" && /^You\b/.test(text) && text.includes("{{name}}"));
    expect(texts.length).toBeGreaterThan(5);
    for (const [key] of texts) expect(at(mine(key, { params: { name: "paola" } })), key).toBe("person:me");
  });

  it("skips only lines that exist", () => {
    for (const key of [...SKIPPED_LINES, ...ROUTINE_AT_CYCLE]) expect(en.logEvent).toHaveProperty(key);
  });
});

describe("popStep", () => {
  const v = (log: LogLine[], over: { id?: string; room?: string; cycle?: number } = {}) =>
    ({ you: { id: over.id ?? "me", room: over.room ?? ROOM }, log, cycle: over.cycle ?? 1 }) as unknown as PlayerView;
  const step = (before: PlayerView, after: PlayerView, snap = false) => popStep(popStep(null, before, false).seen, after, snap);
  const keys = (s: { fresh: LogLine[] }) => s.fresh.map((e) => e.key);
  const old = line("cooked", { seq: 4 });

  it("pops nothing on load, then each new line, private ones too", () => {
    expect(keys(popStep(null, v([old]), false))).toEqual([]);
    expect(keys(step(v([old]), v([old, line("healed", { seq: 5 }), mine("gainHp", { seq: 0 })])))).toEqual(["healed", "gainHp"]);
    expect(keys(step(v([]), v([line("healed", { seq: 0 })])))).toEqual(["healed"]);
  });

  it("leaves out the skip list, other rooms' lines and ship-wide ones", () => {
    const { room: _, ...shipWide } = line("cycleBegins", { seq: 9 });
    const added = [line("accessedTerminal", { seq: 5 }), line("enteredRoom", { seq: 6 }), line("healed", { seq: 7, room: "BRIDGE" as never }), mine("gainHp", { room: "BRIDGE" as never }), shipWide];
    expect(keys(step(v([old]), v([old, ...added])))).toEqual([]);
  });

  it("leaves out a cycle change's routine gains, but not the same lines from anything else", () => {
    const gains = [...ROUTINE_AT_CYCLE].map((key, i) => mine(key, { seq: i, cycle: 2 }));
    const hurt = mine("loseHp", { seq: gains.length, cycle: 2 });
    expect(keys(step(v([]), v([...gains, hurt], { cycle: 2 })))).toEqual(["loseHp"]);
    expect(keys(step(v([], { cycle: 2 }), v(gains, { cycle: 2 })))).toEqual([...ROUTINE_AT_CYCLE]);
  });

  it("leaves out glory for time survived, but not for deeds", () => {
    const glory = (gloryCause: string, seq: number) => mine("gloryGained", { seq, cycle: 2, params: { gloryCause, points: 1 } });
    const s = step(v([]), v([glory("CYCLE_HUMAN", 0), glory("CHUN_LIVES", 1), glory("MUSH_FEAR", 2)], { cycle: 2 }));
    expect(s.fresh.map((e) => e.params?.gloryCause)).toEqual(["MUSH_FEAR"]);
  });

  it("clears on entering a room and pops none of its history, only what is new to you", () => {
    const s = step(v([mine("gainAp", { seq: 0 })]), v([line("healed", { seq: 8, room: "BRIDGE" as never }), mine("gainAp", { seq: 0 }), mine("loseMorale", { seq: 1, room: "BRIDGE" as never })], { room: "BRIDGE" }));
    expect(s.clear).toBe(true);
    expect(keys(s)).toEqual(["loseMorale"]);
  });

  it("pops none of another body's lines", () => {
    const s = step(v([old]), v([old, line("healed", { seq: 5 })], { id: "p2" }));
    expect([s.clear, keys(s)]).toEqual([true, []]);
  });

  it("pops no older cycle's lines when the window grows", () => {
    expect(keys(step(v([], { cycle: 5 }), v([line("cooked", { seq: 3, cycle: 2 }), line("bookRead", { seq: 9, cycle: 5 })], { cycle: 5 })))).toEqual(["bookRead"]);
  });

  it("pops only what a replay's next stop wrote when steps were passed over, and clears nothing", () => {
    const before = popStep(null, v([line("cooked", { id: 1, at: 10 })]), false).seen;
    const s = popStep(before, v([line("cooked", { id: 1, at: 10 }), line("healed", { id: 2, at: 20 }), line("washed", { id: 3, at: 30 })]), true, 30);
    expect([s.clear, keys(s)]).toEqual([false, ["washed"]]);
  });

  it("clears on a replay's jump, pops none of what it skipped, and shows a stretch again when it is played again", () => {
    const [a, b, c] = [line("cooked", { id: 10 }), line("healed", { id: 11 }), line("gainHp", { id: 14, visibleTo: ["p2"], kind: "private" })];
    const end = v([a, b, c]);
    const jumped = step(v([a]), end, true);
    expect([jumped.clear, keys(jumped)]).toEqual([true, []]);
    const back = popStep(jumped.seen, v([a]), true);
    expect([back.clear, keys(back)]).toEqual([true, []]);
    const again = popStep(back.seen, v([a, b]), false);
    expect([again.clear, keys(again)]).toEqual([false, ["healed"]]);
    // A roommate's private line, whose stored seq is always 0.
    expect(keys(popStep(again.seen, end, false))).toEqual(["gainHp"]);
  });
});

it("keeps only the newest few from each source, in order", () => {
  const pop = (id: number, source: LogPop["source"]): LogPop => ({ id, source, at: id, entry: { key: "cooked" } });
  const p2 = { kind: "person", id: "p2" } as const;
  const kept = capPops([pop(0, null), ...Array.from({ length: MAX_POPS + 2 }, (_, i) => pop(i + 1, p2))]);
  expect(kept.map((p) => p.id)).toEqual([0, 3, 4, 5]);
});
