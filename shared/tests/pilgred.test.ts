import { describe, expect, it } from "vitest";
import { actionVisibility } from "../src/actions.ts";
import { ReturnToSolAction } from "../src/actions/return_to_sol.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { normalizePilgred } from "../src/normalizeState.ts";
import { PILGRED_COMPLETE } from "../src/pilgred.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { applyAction, createGame, newCycle, viewFor } from "../src/rules.ts";
import { addStatus } from "../src/statuses.ts";
import type { Action, GameState } from "../src/types.ts";
import { makeSeats, must, nextCycle, nextDay, offered, player, pickSkill, setProgress, testConfig } from "./support.ts";

const seats = makeSeats(3, "others");
const TERMINAL = "MOTOR_ROOM:PILGRED";
const repair: Action = { type: "repair_pilgred", equipment: TERMINAL };
const cfg = DEFAULT_CONFIG.pilgred;
const base = Math.floor((cfg.progress.rate * cfg.progress.mod) / 10);

/** Repairs never soil or injure (`odds` restores them), so no extra log line or status depends on the seed. */
function game(room = "MOTOR_ROOM", odds = { dirtyChance: 0, injuryChance: 0 }) {
  const config = testConfig({ ship: { oxygen: { perCycle: 0 } } });
  const state = createGame(seats, { ...config, pilgred: { ...config.pilgred, ...odds } }, 1);
  for (const p of state.players) p.room = room;
  return state;
}

/** What a repair by `id` would add now, over its roll (the view's gain). */
const gainOf = (s: GameState, id: string) => viewFor(s, id).relay.pilgred!.gain;

/** One repair by `id`, topping up AP first so long runs never run dry. */
function repairBy(s: GameState, id: string): GameState {
  player(s, id).ap = s.config.maxAp;
  return must(applyAction(s, id, repair));
}

describe("PILGRED repair", () => {
  it("starts broken and is offered only at the PILGRED terminal", () => {
    const s = game();
    expect(s.pilgred).toEqual({ progress: 0, pool: { tokens: [] }, stages: [] });
    expect(offered(s, "p0")).toContainEqual(repair);
    const elsewhere = game("REFECTORY");
    expect(offered(elsewhere, "p0").some((a) => a.type === "repair_pilgred")).toBe(false);
    expect(applyAction(elsewhere, "p0", repair).ok).toBe(false);
    expect(applyAction(s, "p0", { type: "repair_pilgred", equipment: "MOTOR_ROOM:EMERGENCY_REACTOR" }).ok).toBe(false);
  });

  it("costs AP and gains 1% without a skill, with a private line that gives no percent", () => {
    const s = game();
    const ap = s.players[0]!.ap;
    const r = applyAction(s, "p0", repair);
    if (!r.ok) throw new Error(r.error);
    expect(base).toBe(1);
    expect(r.state.pilgred.progress).toBe(base);
    expect(r.state.pilgred.pool.tokens).toMatchObject([{ by: "p0", base }]);
    expect(r.state.players[0]!.ap).toBe(ap - cfg.cost.ap);
    const line = r.state.log.find((e) => e.key === "pilgredRepaired");
    expect(line).toMatchObject({ room: "MOTOR_ROOM", visibleTo: ["p0"] });
    expect(line).not.toHaveProperty("params");
  });

  it("is private: roommates see no log line and no busy bar (owner, 2026-10-21)", () => {
    const r = must(applyAction(game(), "p0", repair));
    expect(actionVisibility("repair_pilgred")).toBe("private");
    expect(viewFor(r, "p1").log.some((e) => e.key === "pilgredRepaired")).toBe(false);
    expect(viewFor(r, "p0").log.some((e) => e.key === "pilgredRepaired")).toBe(true);
  });

  it("is open to Mush and to the dirty", () => {
    const s = game();
    s.players[1]!.role = "mush";
    addStatus(s.players[2]!, "dirty");
    expect(applyAction(s, "p1", repair).ok).toBe(true);
    expect(applyAction(s, "p2", repair).ok).toBe(true);
  });

  it("adds the boost for each of Engineer and Physicist, rolled in [min, min + min/2]", () => {
    const s = game();
    const p = s.players[0]!;
    expect(gainOf(s, "p0")).toEqual({ min: base, max: base });
    p.skills = ["engineer"];
    const one = base + cfg.progress.skillBoost;
    expect(gainOf(s, "p0")).toEqual({ min: one, max: one + (one >> 1) });
    p.skills = ["engineer", "physicist"];
    const two = base + 2 * cfg.progress.skillBoost;
    expect(gainOf(s, "p0")).toEqual({ min: two, max: two + (two >> 1) });
    expect([one, one + (one >> 1), two, two + (two >> 1)]).toEqual([5, 7, 9, 13]);
    for (let seed = 0; seed < 50; seed++) {
      const t = game();
      t.players[0]!.skills = ["engineer", "physicist"];
      t.rng = seed;
      const gain = must(applyAction(t, "p0", repair)).pilgred.progress;
      expect(gain).toBeGreaterThanOrEqual(two);
      expect(gain).toBeLessThanOrEqual(two + (two >> 1));
    }
  });

  it("pools repairs: a run by one player is penalized until someone else repairs, whenever they do (owner, 2026-10-30)", () => {
    let s = game();
    s.players[0]!.skills = ["engineer"];
    const one = base + cfg.progress.skillBoost;
    const penalty = cfg.progress.relayPenalty;
    expect(gainOf(s, "p0").min).toBe(one);
    expect(viewFor(s, "p0").relay.pilgred!.penalized).toBeUndefined();
    s = repairBy(s, "p0");
    expect(gainOf(s, "p0").min).toBe(one - penalty);
    expect(viewFor(s, "p0").relay.pilgred!.penalized).toBe(true);
    expect(viewFor(s, "p1").relay.pilgred!.penalized).toBeUndefined();
    s = repairBy(s, "p0");
    expect(viewFor(s, "p0").relay.pilgred!.waiting).toBeGreaterThan(0);
    // The current stage's repairs show their penalty, to everyone at the terminal (owner, 2026-12-28).
    const penalties = (viewer: string) => viewFor(s, viewer).relay.pilgred!.tokens.map((t) => t.penalty);
    expect(penalties("p0")).toEqual([undefined, penalty]);
    expect(penalties("p1")).toEqual([undefined, penalty]);
    // p1's repair breaks up p0's run, so it is worth at least p1's base plus the penalty it lifts from p0 (more when
    // the lifted penalty also raises the roll on p0's token).
    expect(gainOf(s, "p1").min).toBeGreaterThanOrEqual(base + penalty);
    const before = s.pilgred.progress;
    s = repairBy(s, "p1");
    expect(s.pilgred.progress).toBeGreaterThanOrEqual(before + base + penalty);
    expect(viewFor(s, "p0").relay.pilgred!.waiting).toBe(0);
    expect(penalties("p0")).toEqual([undefined, undefined, undefined]);
    // A third p0 repair would be more than everyone else's plus one: penalized again. The pool hands its rolls to the
    // highest values, so a new token can move an earlier roll onto another value; floor the earlier rolls to measure
    // just the penalty.
    for (const t of s.pilgred.pool.tokens) t.roll = 0;
    expect(gainOf(s, "p0").min).toBe(one - penalty);
  });

  it("is a 25% chance to get dirty", () => {
    let dirty = 0;
    for (let seed = 0; seed < 200; seed++) {
      const s = game("MOTOR_ROOM", { dirtyChance: cfg.dirtyChance, injuryChance: 0 });
      s.rng = seed;
      if (must(applyAction(s, "p0", repair)).players[0]!.statuses.includes("dirty")) dirty++;
    }
    expect(dirty).toBeGreaterThan(20);
    expect(dirty).toBeLessThan(80);
  });

  it("completes at 100% with a room line and a crew-wide message, then is no longer offered", () => {
    let s = game();
    setProgress(s, "pilgred", PILGRED_COMPLETE - 1);
    s = repairBy(s, "p0");
    expect(s.pilgred.progress).toBe(PILGRED_COMPLETE);
    expect(s.log.at(-1)).toMatchObject({ key: "pilgredDone", room: "MOTOR_ROOM", visibleTo: "all" });
    expect(s.log.some((e) => e.key === "pilgredRepaired" && e.cycle === s.cycle)).toBe(false);
    expect(s.chat.at(-1)).toMatchObject({ channel: "announcements", from: null, system: { key: "pilgredDoneCrew", params: { name: s.players[0]!.character } } });
    s.players[1]!.ap = s.config.maxAp;
    expect(offered(s, "p1").some((a) => a.type === "repair_pilgred")).toBe(false);
    expect(applyAction(s, "p1", repair).ok).toBe(false);
  });

  it("clamps at 100%", () => {
    const s = game();
    s.players[0]!.skills = ["engineer", "physicist"];
    setProgress(s, "pilgred", PILGRED_COMPLETE - 1);
    expect(must(applyAction(s, "p0", repair)).pilgred.progress).toBe(PILGRED_COMPLETE);
  });

  it("an illegal repair leaves the state unchanged", () => {
    const s = game("REFECTORY");
    const before = JSON.stringify(s);
    expect(applyAction(s, "p0", repair).ok).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
  });

  it("parses from the wire, and rejects a missing terminal", () => {
    expect(parseGameMessage(JSON.stringify({ type: "action", action: repair }))).toEqual({ type: "action", action: repair });
    expect(parseGameMessage(JSON.stringify({ type: "action", action: { type: "repair_pilgred" } }))).toBeNull();
  });
});

describe("PILGRED repair stages (owner, 2026-12-28)", () => {
  const announced = (s: GameState) => s.chat.filter((m) => m.system?.key === "pilgredStage").map((m) => m.system!.params);
  const repairOption = (s: GameState, id: string) => viewFor(s, id).actions.find((o) => o.action.type === "repair_pilgred");
  /** Raises the current stage to `percent` in repairs worth exactly 1% each, which no roll or penalty changes. */
  function seedTo(s: GameState, percent: number) {
    for (; s.pilgred.progress < percent; s.pilgred.progress++) s.pilgred.pool.tokens.push({ by: "seed", base: 1, roll: 0, unpenalized: true });
  }
  /** 1% short of the mark, so one more repair by p0 reaches it. */
  function almost(mark: number, skills: GameState["players"][number]["skills"] = []) {
    const s = game();
    s.players[0]!.skills = skills;
    seedTo(s, mark - 1);
    return s;
  }

  it("ends at 50, 75, 90, 99 and 100%, with one whole cycle locked", () => {
    expect([cfg.stageMarks, cfg.lockCycles]).toEqual([[50, 75, 90, 99, 100], 1]);
    expect(viewFor(game(), "p0").config.pilgredStageMarks).toEqual(cfg.stageMarks);
  });

  it("announces each stage once to the whole crew, naming nobody, and 100% only as the completion", () => {
    let s = almost(cfg.stageMarks[0]!);
    expect(announced(s)).toEqual([]);
    for (const [i, mark] of cfg.stageMarks.entries()) {
      seedTo(s, mark - 1);
      s = repairBy(s, "p0");
      expect(s.pilgred.progress).toBe(mark);
      expect(announced(s)).toEqual(cfg.stageMarks.slice(0, i + 1).filter((m) => m < PILGRED_COMPLETE).map((percent) => ({ percent })));
      s.cycle += cfg.lockCycles + 1;
    }
    expect(s.pilgred.stages).toHaveLength(cfg.stageMarks.length);
    s = almost(cfg.stageMarks[0]!);
    s.players[1]!.room = "REFECTORY";
    s = repairBy(s, "p0");
    expect(s.chat.at(-1)).toMatchObject({ channel: "announcements", from: null, system: { key: "pilgredStage" } });
    expect(viewFor(s, "p1").pilgred).toBeNull();
  });

  it("does nothing below the mark", () => {
    const s = game();
    seedTo(s, cfg.stageMarks[0]! - 2);
    const r = repairBy(s, "p0");
    expect(r.pilgred.stages).toEqual([]);
    expect(announced(r)).toEqual([]);
    expect(applyAction(r, "p1", repair).ok).toBe(true);
  });

  it("blocks everyone's repairs, PILGRED points included, for the rest of the cycle and the whole next one", () => {
    let s = repairBy(almost(cfg.stageMarks[0]!), "p0");
    s.players[1]!.resources.pilgred = 1;
    for (const wait of [2, 1]) {
      for (const id of ["p0", "p1"]) {
        player(s, id).ap = s.config.maxAp;
        expect(repairOption(s, id)).toMatchObject({ lacks: ["cooldown"], cooldown: wait });
        const before = JSON.stringify(s);
        expect(applyAction(s, id, repair)).toMatchObject({ ok: false });
        expect(JSON.stringify(s)).toBe(before);
      }
      s = nextCycle(s);
    }
    player(s, "p1").ap = s.config.maxAp;
    expect(repairOption(s, "p1")!.lacks).toEqual([]);
    expect(applyAction(s, "p1", repair).ok).toBe(true);
  });

  it("stops at the next mark however much a repair is worth, so no stage can be skipped", () => {
    let s = almost(cfg.stageMarks[0]!, ["engineer", "physicist"]);
    for (const [i, mark] of cfg.stageMarks.entries()) {
      seedTo(s, mark - 1);
      expect(gainOf(s, "p0")).toEqual({ min: 1, max: 1 });
      s = repairBy(s, "p0");
      expect(s.pilgred.progress).toBe(mark);
      expect(s.pilgred.stages).toHaveLength(i + 1);
      expect(viewFor(s, "p0").relay.pilgred!.batches!.reduce((n, x) => n + x.percent, 0)).toBe(mark);
      if (mark < PILGRED_COMPLETE) expect(applyAction(s, "p1", repair).ok).toBe(false);
      s.cycle += cfg.lockCycles + 1;
    }
    expect(announced(s)).toHaveLength(cfg.stageMarks.length - 1);
  });

  it("credits a skill only with what it added below the mark", () => {
    const r = repairBy(almost(50, ["engineer"]), "p0");
    expect(player(r, "p0").stats.pilgred_progress_added).toBe(1);
    expect(player(r, "p0").stats.skill_engineer_pilgred_progress ?? 0).toBe(0);
  });

  it("starts a fresh relay run at each stage, and a later partner no longer changes the finished one", () => {
    const one = base + cfg.progress.skillBoost;
    let s = game();
    s.players[0]!.skills = ["engineer"];
    s.pilgred.pool.tokens.push({ by: "p0", base: 49, roll: 0 });
    s.pilgred.progress = 49;
    expect(viewFor(s, "p0").relay.pilgred!.penalized).toBe(true);
    s = repairBy(s, "p0");
    const reached = s.pilgred.progress;
    expect(s.pilgred.stages).toHaveLength(1);
    expect(gainOf(s, "p0").min).toBe(one);
    expect(viewFor(s, "p0").relay.pilgred).not.toHaveProperty("penalized");
    s.cycle += cfg.lockCycles + 1;
    s = repairBy(s, "p1");
    expect(s.pilgred.progress).toBe(reached + base);
  });

  it("shows finished stages as batches at the terminal, adding up with the current repairs to the progress", () => {
    let s = repairBy(almost(50), "p0");
    s.cycle += cfg.lockCycles + 1;
    s = repairBy(s, "p1");
    const target = viewFor(s, "p2").relay.pilgred!;
    expect(target.batches).toMatchObject([{ number: 1, percent: 50, at: { day: 1 }, spoiled: [] }]);
    expect(target.batches![0]!.tokens.map((t) => t.by)).toEqual([...Array<string>(49).fill("seed"), "p0"]);
    expect(target.tokens.map((t) => t.by)).toEqual(["p1"]);
    expect(50 + target.tokens[0]!.value).toBe(s.pilgred.progress);
    expect(JSON.stringify(target)).not.toContain("roll");
  });

  it("a stage stored without its mark keeps what it was worth", () => {
    const s = game();
    seedTo(s, 54);
    s.pilgred = normalizePilgred({ ...s.pilgred, stages: [{ tokens: 54, cycle: 1 } as never] });
    s.cycle = 3;
    expect(repairBy(s, "p0").pilgred.progress).toBe(55);
  });

  it("a game stored before stages keeps its progress and works toward the next mark", () => {
    const s = almost(75);
    const { stages: _, ...old } = s.pilgred;
    s.pilgred = normalizePilgred(old);
    expect(s.pilgred.stages).toEqual([]);
    const r = repairBy(s, "p0");
    expect(r.pilgred.progress).toBe(75);
    expect(announced(r)).toEqual([{ percent: 75 }]);
  });
});

describe("PILGRED visibility", () => {
  it("shows progress, waiting work, the gain and the token list only to the living at the terminal, never the rolls", () => {
    let s = game();
    s = repairBy(s, "p1");
    s = repairBy(s, "p1");
    setProgress(s, "pilgred", 37);
    s.players[1]!.room = "REFECTORY";
    const here = viewFor(s, "p0");
    expect(here.pilgred).toBe(37);
    expect(here.relay.pilgred!.tokens.map((t) => t.by)).toEqual(["p1", "p1", "seed"]);
    expect(viewFor(s, "p1").pilgred).toBeNull();
    expect(viewFor(s, "p1").relay.pilgred).toBeNull();
    // Your own count goes with you.
    expect(viewFor(s, "p1").yourTokens.pilgred).toBe(2);
    expect(here.yourTokens.pilgred).toBe(0);
    s.players[2]!.alive = false;
    expect(viewFor(s, "p2").pilgred).toBeNull();
    expect(viewFor(s, "p2").relay.pilgred).toBeNull();
    for (const id of ["p0", "p1", "p2"]) expect(JSON.stringify(viewFor(s, id))).not.toContain("roll");
  });

  it("tells everyone only whether it is repaired, which the crew-wide message already announces", () => {
    const s = game();
    s.players[1]!.room = "REFECTORY";
    s.players[2]!.alive = false;
    s.pilgred.progress = PILGRED_COMPLETE - 1;
    for (const id of ["p0", "p1", "p2"]) expect(viewFor(s, id).pilgredRepaired).toBe(false);
    s.pilgred.progress = PILGRED_COMPLETE;
    for (const id of ["p0", "p1", "p2"]) expect(viewFor(s, id).pilgredRepaired).toBe(true);
  });
});

describe("physicist skill", () => {
  it("grants 2 PILGRED points when picked and 1 a day, capped at 2, and nothing to others", () => {
    let s = game();
    s = pickSkill(s, "p0", "physicist");
    expect(s.players[0]!.resources.pilgred).toBe(cfg.pointsPerDay * DEFAULT_CONFIG.pickPointsDays);
    s.players[0]!.resources.pilgred = 0;
    s = nextDay(s);
    expect(s.players[0]!.resources.pilgred).toBe(cfg.pointsPerDay);
    expect(s.players[1]!.resources.pilgred).toBe(0);
    s = nextDay(nextDay(s));
    expect(s.players[0]!.resources.pilgred).toBe(cfg.capPoints);
  });

  it("makes a repair free: one PILGRED point, no AP", () => {
    const s = game();
    s.players[0]!.resources.pilgred = 1;
    const ap = s.players[0]!.ap;
    const r = must(applyAction(s, "p0", repair));
    expect(r.players[0]!.resources.pilgred).toBe(0);
    expect(r.players[0]!.ap).toBe(ap);
    const paid = must(applyAction(r, "p0", repair));
    expect(paid.players[0]!.ap).toBe(ap - cfg.cost.ap);
  });
});

describe("return to Sol", () => {
  const COMMAND = "COMMAND_CENTER:PILOT_MODULE";
  const home: Action = { type: "return_to_sol", equipment: COMMAND };

  /** Everyone on the bridge, PILGRED repaired, p0 Commander. */
  function ready(): GameState {
    const s = game("COMMAND_CENTER");
    s.pilgred.progress = PILGRED_COMPLETE;
    s.titles.commander = "p0";
    s.launchKeys = { commander: true, neron_admin: true, comms_officer: true };
    for (const p of s.players) p.role = "human";
    return s;
  }

  it("is offered to the Commander at the Command terminal once PILGRED is repaired, and costs AP", () => {
    const s = ready();
    expect(offered(s, "p0")).toContainEqual(home);
    expect(offered(s, "p1").some((a) => a.type === "return_to_sol")).toBe(false);
    const ap = s.players[0]!.ap;
    const r = must(applyAction(s, "p0", home));
    expect(r.players[0]!.ap).toBe(ap - cfg.returnCost.ap);
  });

  it("humans win when no Mush is alive, ending at the next cycle change with a ship-wide line at launch", () => {
    const s = ready();
    s.players[2]!.role = "mush";
    s.players[2]!.alive = false;
    const r = must(applyAction(s, "p0", home));
    expect([r.phase, r.winner, r.launched]).toEqual(["playing", null, { destination: "sol", by: "p0" }]);
    expect(r.chat.at(-1)).toMatchObject({ channel: "announcements", system: { key: "returnedToSol", params: { name: s.players[0]!.character } } });
    const ended = nextCycle(r);
    expect([ended.phase, ended.winner, ended.ending]).toEqual(["ended", "humans", "sol"]);
    for (const id of ["p0", "p1", "p2"]) {
      const v = viewFor(ended, id);
      expect([v.phase, v.winner]).toEqual(["ended", "humans"]);
    }
  });

  it("Mush win when any Mush is alive, wherever they are", () => {
    const s = ready();
    s.players[2]!.role = "mush";
    s.players[2]!.room = "REFECTORY";
    expect(nextCycle(must(applyAction(s, "p0", home))).winner).toBe("mush");
  });

  it("a Mush Commander can return, and wins", () => {
    const s = ready();
    s.players[0]!.role = "mush";
    expect(nextCycle(must(applyAction(s, "p0", home))).winner).toBe("mush");
  });

  it("is refused before PILGRED is repaired, for a non-Commander, while the title is vacant, and away from the terminal", () => {
    const broken = ready();
    broken.pilgred.progress = PILGRED_COMPLETE - 1;
    expect(offered(broken, "p0").some((a) => a.type === "return_to_sol")).toBe(false);
    expect(applyAction(broken, "p0", home).ok).toBe(false);
    expect(applyAction(ready(), "p1", home).ok).toBe(false);
    const vacant = ready();
    vacant.titles.commander = null;
    for (const id of ["p0", "p1", "p2"]) expect(applyAction(vacant, id, home).ok).toBe(false);
    const away = ready();
    away.players[0]!.room = "MOTOR_ROOM";
    expect(applyAction(away, "p0", home).ok).toBe(false);
    const before = JSON.stringify(broken);
    applyAction(broken, "p0", home);
    expect(JSON.stringify(broken)).toBe(before);
  });

  it("is refused until all three launch keys are in (#480)", () => {
    for (const title of ["commander", "neron_admin", "comms_officer"] as const) {
      const s = ready();
      s.launchKeys[title] = false;
      expect(offered(s, "p0").some((a) => a.type === "return_to_sol")).toBe(false);
      expect(applyAction(s, "p0", home).ok).toBe(false);
      expect(new ReturnToSolAction().validate(s, player(s, "p0"), home as never)).toBe("launch_keys_missing");
    }
  });

  it("nothing more happens after the game ends", () => {
    const r = nextCycle(must(applyAction(ready(), "p0", home)));
    r.players[1]!.ap = r.config.maxAp;
    expect(offered(r, "p1")).toEqual([]);
    expect(applyAction(r, "p1", { type: "move", to: "CORRIDOR_A" }).ok).toBe(false);
    expect(newCycle(r).ok).toBe(false);
  });

  it("parses from the wire, and rejects a missing terminal", () => {
    expect(parseGameMessage(JSON.stringify({ type: "action", action: home }))).toEqual({ type: "action", action: home });
    expect(parseGameMessage(JSON.stringify({ type: "action", action: { type: "return_to_sol" } }))).toBeNull();
  });
});
