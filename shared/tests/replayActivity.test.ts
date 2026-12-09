import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { fullViewFor, seatStarts, type FullView, type SeatStarts } from "../src/fullView.ts";
import { bodyOf, swapMinds } from "../src/mind.ts";
import { placeHack } from "../src/radioPiracy.ts";
import { applyInput, stampEntries, startGame, type GameSetup, type Input } from "../src/replay.ts";
import { chunkHistory } from "../src/replayChunks.ts";
import { seatSawChannelStep, stepActivity, type StepActivity } from "../src/replayView.ts";
import { STATE_VERSION } from "../src/normalizeState.ts";
import { historyStep, rebuildHistory, type BuildStamp, type HistoryFrame, type HistoryStep } from "../src/viewHistory.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { roomChannel } from "../src/chat.ts";
import { deface } from "../src/log.ts";
import { killPlayer } from "../src/death.ts";
import { createGame } from "../src/rules.ts";
import type { GameConfig, GameState, PlayerId } from "../src/types.ts";
import { play, preselectionSetup, seat } from "./randomGame.ts";
import { testConfig } from "./support.ts";

const makeState = (n: number, config: GameConfig = { ...testConfig({ manualCycles: true }), startInventory: DEFAULT_CONFIG.startInventory }): GameState =>
  createGame(Array.from({ length: n }, (_, i) => seat(i)), config, 42);

const BUILD: BuildStamp = { stateVersion: STATE_VERSION, rulesVersion: "test" };

/** Inputs that cannot be attributed to a seat from `FullView` alone (no actor field on the resulting state). */
const UNATTRIBUTABLE_INPUTS = new Set<Input["type"]>(["invite", "toggleCheckbox", "renameChannel", "renameItem"]);

/** Inputs deliberately excluded from seat activity (server/cycle/ready/UI-only). */
const EXCLUDED_INPUTS = new Set<Input["type"]>([
  "cycle",
  "seen",
  "inactivate",
  "quarantine",
  "dropQueues",
  "retire",
  "acknowledgeTransfer",
  "acknowledgeConversion",
  "seeAnnouncement",
]);

/** Records a random game with its inputs, pre-step states, chunked history frames, and per-step activity. */
function recordAndMeasure(steps: number, seed: number, from: GameSetup) {
  const { record } = play(steps, seed, from);
  let state = startGame(from);
  let starts: SeatStarts | null = state.preselection ? null : seatStarts(state);
  const launch = fullViewFor(state, starts);
  let prev: FullView | null = null;
  let before = launch;
  const preStates: GameState[] = [];
  const postStates: GameState[] = [];
  const history = record.map(({ at, input }, i) => {
    preStates.push(state);
    const result = applyInput(state, input);
    if (!result.ok) throw new Error(result.error);
    state = stampEntries(result.state, at);
    if (!state.preselection) starts ??= seatStarts(state);
    const next = fullViewFor(state, starts);
    const loaded = before;
    const step = JSON.parse(
      JSON.stringify(historyStep(i % 400 === 211 ? null : prev, () => loaded, next, input.type === "cycle", BUILD)),
    ) as HistoryStep;
    postStates.push(state);
    prev = before = next;
    return { at, history: step };
  });
  const chunks = chunkHistory(history);
  const loaded = chunks.map((chunk, n, all) => {
    const frames = rebuildHistory(chunk.entries.map((e) => e.history));
    const prevChunk = n === 0 ? undefined : rebuildHistory(all[n - 1]!.entries.map((e) => e.history)).at(-1)!.view;
    return { chunk, frames, before: prevChunk };
  });
  const activities: StepActivity[] = loaded.flatMap(({ chunk, frames, before: b }) => stepActivity(frames, chunk.info.firstInput, b, chunk.info.from));
  return { record, preStates, postStates, loaded, activities };
}

/** Expected acting seats for a recorded input, given pre-step and post-step states. */
function expectedSeats(input: Input, pre: GameState, post: GameState): PlayerId[] | "unattributable" {
  if (UNATTRIBUTABLE_INPUTS.has(input.type)) return "unattributable";
  if (EXCLUDED_INPUTS.has(input.type)) return [];
  if (input.type === "action") {
    if (input.action.type === "ready") return [];
    const mind = pre.players.find((p) => p.id === input.by)?.mind ?? input.by;
    return [mind];
  }
  if (input.type === "tick") {
    // Players whose `current` bar was due and actually ran (not cleared by an earlier death/coma/throw_out in the same tick).
    const due = pre.players.filter((p) => p.current !== null && p.current.until <= input.at);
    const ran: PlayerId[] = [];
    for (const p of due) {
      const after = post.players.find((o) => o.id === p.id);
      if (!after) continue;
      const clearedByDeath = p.alive && !after.alive && !post.log.slice(pre.log.length).some((e) => e.actor === p.id);
      if (clearedByDeath) continue;
      ran.push(p.mind);
    }
    return [...new Set(ran)].sort();
  }
  if (input.type === "join") {
    return [input.seat.id];
  }
  if (input.type === "leave") {
    const mind = pre.players.find((p) => p.id === input.player)?.mind ?? input.player;
    return [mind];
  }
  // All remaining inputs carry `by`.
  const mind = pre.players.find((p) => p.id === input.by)?.mind ?? input.by;
  return [mind];
}

const bigSetup: GameSetup = {
  seats: Array.from({ length: 16 }, (_, i) => seat(i)),
  config: { ...DEFAULT_CONFIG, manualCycles: true },
  seed: 335,
  rulesVersion: "test",
};

describe("stepActivity accuracy (measured)", () => {
  for (const [label, setup, steps, seed] of [
    ["16-seat game", bigSetup, 2000, 1],
    ["pre-selection game", preselectionSetup, 1500, 2],
  ] as const) {
    it(`matches recorded input actors on a seeded ${label}`, () => {
      const { record, preStates, postStates, activities } = recordAndMeasure(steps, seed, setup);
      expect(activities.length).toBe(record.length);
      expect(activities.map((a) => a.step)).toEqual(record.map((_, i) => i));

      const mismatches: { step: number; type: string; action?: string; expected: PlayerId[]; actual: readonly PlayerId[] }[] = [];
      let attributed = 0;
      let skippedUnattributable = 0;
      for (let i = 0; i < record.length; i++) {
        const input = record[i]!.input;
        const expected = expectedSeats(input, preStates[i]!, postStates[i]!);
        if (expected === "unattributable") {
          skippedUnattributable++;
          continue;
        }
        const actual = [...activities[i]!.seats].sort();
        const expSorted = [...expected].sort();
        if (expSorted.length > 0) attributed++;
        if (JSON.stringify(actual) !== JSON.stringify(expSorted)) {
          mismatches.push({
            step: i,
            type: input.type,
            ...(input.type === "action" && { action: input.action.type }),
            expected: expSorted,
            actual,
          });
        }
      }
      expect(attributed).toBeGreaterThan(100);
      expect(skippedUnattributable).toBeGreaterThan(0);
      expect(mismatches).toEqual([]);
    });
  }
});

/** Helper: applies one input to `state` and returns `[nextState, frame]` plus `prevView`. */
function stepOnce(state: GameState, input: Input, at = state.now + 100): { prev: FullView; next: GameState; frame: HistoryFrame } {
  const starts = state.preselection ? null : seatStarts(state);
  const prev = fullViewFor(state, starts);
  const res = applyInput(state, input);
  if (!res.ok) throw new Error(`Input ${input.type} failed: ${res.error}`);
  const next = stampEntries(res.state, at);
  const nextStarts = next.preselection ? null : (starts ?? seatStarts(next));
  const view = fullViewFor(next, nextStarts);
  return { prev, next, frame: { view, build: BUILD } };
}

describe("stepActivity edge cases", () => {
  it("tracks walk and clearQueue even though stepMarks leaves them out, and excludes ready/cycle/UI dismissals", () => {
    let s = makeState(3);
    const p0 = s.players[0]!.id;
    const p1 = s.players[1]!.id;

    // Walk: no log line, still attributed to p0 and touches p0's room.
    const walked = stepOnce(s, { by: p0, type: "walk", x: 3, y: 4, sitting: false });
    expect(stepActivity([walked.frame], 0, walked.prev)).toEqual([
      { step: 0, seats: [p0], rooms: [s.players[0]!.room], channels: [] },
    ]);
    s = walked.next;

    // Queue a timed move, then clearQueue: both attributed to p0 in p0's room.
    const to = s.config.rooms[s.players[0]!.room]![0]!;
    const queued = stepOnce(s, { by: p0, type: "action", action: { type: "move", to }, at: 500 }, 500);
    expect(stepActivity([queued.frame], 1, queued.prev)[0]!.seats).toEqual([p0]);
    s = queued.next;

    const cleared = stepOnce(s, { by: p0, type: "clearQueue" }, 500);
    expect(stepActivity([cleared.frame], 2, cleared.prev)).toEqual([
      { step: 2, seats: [p0], rooms: [s.players[0]!.room], channels: [] },
    ]);
    s = cleared.next;

    // `ready` (non-cycle-ending) and `cycle`: no seats acted.
    const ready = stepOnce(s, { by: p1, type: "action", action: { type: "ready" }, at: 600 }, 600);
    expect(stepActivity([ready.frame], 3, ready.prev)[0]!.seats).toEqual([]);
    s = ready.next;

    const cyc = stepOnce(s, { type: "cycle", at: 700 }, 700);
    expect(stepActivity([cyc.frame], 4, cyc.prev)[0]!.seats).toEqual([]);
    s = cyc.next;

    // UI-only dismissals (`acknowledgeTransfer`, `acknowledgeConversion`, `seeAnnouncement`): no seats acted.
    s.players[0]!.bodyTakenBy = "chao";
    const ackT = stepOnce(s, { by: p0, type: "acknowledgeTransfer" });
    expect(stepActivity([ackT.frame], 5, ackT.prev)[0]!.seats).toEqual([]);
    s = ackT.next;

    s.players[0]!.convertedNotice = true;
    const ackC = stepOnce(s, { by: p0, type: "acknowledgeConversion" });
    expect(stepActivity([ackC.frame], 6, ackC.prev)[0]!.seats).toEqual([]);
  });

  it("attributes Radio Piracy spoofs to the hacker, not the target, without touching their physical room", () => {
    const s = makeState(3);
    const hacker = s.players.find((p) => p.role === "mush")!;
    const target = s.players.find((p) => p.role === "human")!;
    hacker.mushSkills.push("radio_piracy");
    placeHack(s, hacker, target.id);

    const { prev, frame } = stepOnce(s, { by: hacker.id, type: "chat", channel: "global", text: "trust me", as: target.id });
    const [act] = stepActivity([frame], 0, prev);
    expect(act).toEqual({ step: 0, seats: [hacker.mind], rooms: [], channels: ["global"] });
  });

  it("attributes wheelchair walks and moves to the pusher, not the pushed", () => {
    let s = makeState(3);
    const pusher = s.players[0]!;
    const pushed = s.players[1]!;
    pushed.room = pusher.room;
    pushed.pushedBy = pusher.id;

    // Wheelchair walk: pushed.spot changes, attributed to pusher.
    const walked = stepOnce(s, { by: pusher.id, type: "walk", x: 2, y: 3, sitting: false, behind: { x: 1, y: 3 } });
    expect(stepActivity([walked.frame], 0, walked.prev)).toEqual([
      { step: 0, seats: [pusher.mind], rooms: [pusher.room], channels: [] },
    ]);
    s = walked.next;

    // Wheelchair move: both rooms touched, attributed only to pusher.
    const from = pusher.room;
    const to = s.config.rooms[from]![0]!;
    const q = stepOnce(s, { by: pusher.id, type: "action", action: { type: "move", to }, at: 100 }, 100);
    s = q.next;
    const due = s.players[0]!.current!.until;
    const moved = stepOnce(s, { type: "tick", at: due }, due);
    const [act] = stepActivity([moved.frame], 1, moved.prev);
    expect(act!.seats).toEqual([pusher.mind]);
    expect(new Set(act!.rooms)).toEqual(new Set([from, to]));
  });

  it("follows seats across a Transfer: attributes body_transfer to the Mush, not the victim, and follows minds afterwards", () => {
    let s = makeState(3);
    const mush = s.players.find((p) => p.role === "mush")!;
    const victim = s.players.find((p) => p.role === "human")!;
    victim.room = mush.room;
    mush.mushSkills.push("transfert");
    s.contamination[victim.id] = 1;
    // Give victim a pending bar and a stealth status to ensure clearing them on Transfer doesn't count victim.
    victim.current = { action: { type: "move", to: s.config.rooms[victim.room]![0]! }, adjustment: { ap: 0, mp: 0 }, since: 0, until: 500 };

    const mushSeat = mush.mind;
    const victimSeat = victim.mind;
    const transferred = stepOnce(s, { by: mush.id, type: "action", action: { type: "body_transfer", target: victim.id }, at: 100 }, 100);
    const [act] = stepActivity([transferred.frame], 0, transferred.prev);
    expect(act!.seats).toEqual([mushSeat]);
    expect(act!.rooms).toEqual([mush.room]);
    s = transferred.next;

    // After Transfer: Mush now plays `victim.id`, victim plays `mush.id`.
    expect(bodyOf(s, mushSeat)).toBe(victim.id);
    expect(bodyOf(s, victimSeat)).toBe(mush.id);

    // Mush chats from their new body -> attributed to mushSeat.
    const chatM = stepOnce(s, { by: victim.id, type: "chat", channel: "global", text: "hi" });
    expect(stepActivity([chatM.frame], 1, chatM.prev)[0]!.seats).toEqual([mushSeat]);
    s = chatM.next;

    // Victim walks in their new body -> attributed to victimSeat.
    const walkV = stepOnce(s, { by: mush.id, type: "walk", x: 1, y: 2, sitting: false });
    expect(stepActivity([walkV.frame], 2, walkV.prev)[0]!.seats).toEqual([victimSeat]);
  });

  it("attributes instant stealth toggles (ninja, nimble, hidden_symptoms) and ignores removal by death/vaccinate", () => {
    let s = makeState(3);
    const mush = s.players.find((p) => p.role === "mush")!;
    mush.mushSkills.push("ninja", "nimble_fingers", "bacterial_contact");

    for (const type of ["become_ninja", "become_normal", "enter_nimble", "exit_nimble", "hide_symptoms", "show_symptoms"] as const) {
      const res = stepOnce(s, { by: mush.id, type: "action", action: { type }, at: s.now + 10 });
      const [act] = stepActivity([res.frame], 0, res.prev);
      expect(act!.seats, type).toEqual([mush.mind]);
      expect(act!.rooms, type).toEqual([mush.room]);
      s = res.next;
    }

    // Death removing ninja/nimble does not attribute to the dead player.
    mush.statuses.push("ninja", "nimble");
    const prev = fullViewFor(s, seatStarts(s));
    const after = structuredClone(s);
    killPlayer(after, after.players.find((p) => p.id === mush.id)!, "injury");
    const [deadAct] = stepActivity([{ view: fullViewFor(after, seatStarts(after)) }], 0, prev);
    expect(deadAct!.seats).toEqual([]);
  });

  it("does not attribute dropQueues or throw_out/vaccinate bar clearing to the victim", () => {
    const s = makeState(3);
    const [p0, p1] = [s.players[0]!, s.players[1]!];
    const to0 = s.config.rooms[p0.room]![0]!;
    const to1 = s.config.rooms[p1.room]![0]!;
    p0.current = { action: { type: "move", to: to0 }, adjustment: { ap: 0, mp: 0 }, since: 10, until: 500 };
    p1.current = { action: { type: "move", to: to1 }, adjustment: { ap: 0, mp: 0 }, since: 10, until: 500 };

    // dropQueues clears both bars: no seat acted.
    const dropped = stepOnce(s, { type: "dropQueues" }, 10);
    expect(stepActivity([dropped.frame], 0, dropped.prev)[0]!.seats).toEqual([]);

    // throw_out clears victim's bar and moves victim: only thrower acted, both rooms touched.
    let s2 = makeState(3);
    const thrower = s2.players[0]!;
    const victim = s2.players[1]!;
    victim.room = thrower.room;
    thrower.skills.push("wrestler");
    const from = thrower.room;
    const to = s2.config.rooms[from]![0]!;
    const q = stepOnce(s2, { by: thrower.id, type: "action", action: { type: "throw_out", target: victim.id, to }, at: 10 }, 10);
    s2 = q.next;
    const due = s2.players[0]!.current!.until;
    s2.players[1]!.current = { action: { type: "move", to }, adjustment: { ap: 0, mp: 0 }, since: 0, until: due };
    const thrown = stepOnce(s2, { type: "tick", at: due }, due);
    const [thrownAct] = stepActivity([thrown.frame], 1, thrown.prev);
    expect(thrownAct!.seats).toEqual([thrower.mind]);
    expect(new Set(thrownAct!.rooms)).toEqual(new Set([from, to]));
  });

  it("attributes channel creation/leave, threads, plans, and share system messages without touching physical rooms", () => {
    let s = makeState(3);
    const p0 = s.players[0]!;
    const p1 = s.players[1]!;

    // Create private channel.
    const created = stepOnce(s, { by: p0.id, type: "createChannel", name: "secret", members: [p1.id] });
    expect(stepActivity([created.frame], 0, created.prev)[0]).toEqual({
      step: 0,
      seats: [p0.mind],
      rooms: [],
      channels: [created.next.channels[0]!.id],
    });
    s = created.next;
    const chId = s.channels[0]!.id;

    // Post a plan in the private channel.
    const posted = stepOnce(s, {
      by: p0.id,
      type: "postPlan",
      plan: { channel: chId, room: p0.room, purpose: "other", slots: [{ kind: "onCall" }] },
    });
    expect(stepActivity([posted.frame], 1, posted.prev)[0]).toEqual({
      step: 1,
      seats: [p0.mind],
      rooms: [],
      channels: [],
    });
    s = posted.next;

    // Create a thread under global chat.
    const thread = stepOnce(s, { by: p1.id, type: "createThread", name: "plans" });
    expect(stepActivity([thread.frame], 2, thread.prev)[0]).toEqual({
      step: 2,
      seats: [p1.mind],
      rooms: [],
      channels: [],
    });
    s = thread.next;

    // Leave private channel (p1 leaves, then p0 leaves deleting it).
    const left1 = stepOnce(s, { by: p1.id, type: "leaveChannel", channel: chId });
    expect(stepActivity([left1.frame], 3, left1.prev)[0]!.seats).toEqual([p1.mind]);
    expect(stepActivity([left1.frame], 3, left1.prev)[0]!.rooms).toEqual([]);
    s = left1.next;

    const left0 = stepOnce(s, { by: p0.id, type: "leaveChannel", channel: chId });
    expect(stepActivity([left0.frame], 4, left0.prev)[0]!.seats).toEqual([p0.mind]);
    expect(stepActivity([left0.frame], 4, left0.prev)[0]!.rooms).toEqual([]);
  });

  it("touches rooms for defaced log lines and room chat, but not non-room or dead-player chat", () => {
    const s = makeState(3);
    const p0 = s.players[0]!;
    const p1 = s.players[1]!;

    // Room chat touches its room.
    const rChat = stepOnce(s, { by: p0.id, type: "chat", channel: roomChannel(p0.room), text: "hello room" });
    expect(stepActivity([rChat.frame], 0, rChat.prev)[0]).toEqual({
      step: 0,
      seats: [p0.mind],
      rooms: [p0.room],
      channels: [roomChannel(p0.room)],
    });

    // Global chat touches no room.
    const gChat = stepOnce(s, { by: p0.id, type: "chat", channel: "global", text: "hello ship" });
    expect(stepActivity([gChat.frame], 1, gChat.prev)[0]).toEqual({
      step: 1,
      seats: [p0.mind],
      rooms: [],
      channels: ["global"],
    });

    // Dead player chatting in graveyard touches no room.
    const sDead = structuredClone(s);
    killPlayer(sDead, sDead.players[1]!, "injury");
    const deadChat = stepOnce(sDead, { by: p1.id, type: "chat", channel: "graveyard", text: "boo" });
    expect(stepActivity([deadChat.frame], 2, deadChat.prev)[0]).toEqual({
      step: 2,
      seats: [p1.mind],
      rooms: [],
      channels: ["graveyard"],
    });

    // Defaced room log line still touches that room.
    const sDefaced = structuredClone(s);
    deface(sDefaced, p0.room, p0.character);
    const prev = fullViewFor(sDefaced, seatStarts(sDefaced));
    const act = stepOnce(sDefaced, { by: p0.id, type: "action", action: { type: "access", equipment: sDefaced.equipment[p0.room]![0]!.id }, at: 200 }, 200);
    const [defacedAct] = stepActivity([act.frame], 3, prev);
    expect(defacedAct!.rooms).toContain(p0.room);
    expect(defacedAct!.seats).toEqual([p0.mind]);
  });

  it("handles older state shapes with missing optional fields safely", () => {
    const bare = {
      cycle: 1,
      log: [],
      chat: [],
      players: [{ id: "p0", character: "jin_su", room: "BRIDGE", alive: true }],
    } as unknown as FullView;
    expect(stepActivity([{ view: bare }], 0)).toEqual([{ step: 0, seats: [], rooms: [], channels: [] }]);
  });
});

describe("seatSawChannelStep", () => {
  it("returns false without normalizing when the step did not add to the channel", () => {
    const s = makeState(3);
    const { prev, frame } = stepOnce(s, { by: s.players[0]!.id, type: "chat", channel: "global", text: "hi" });
    // Pass a deliberately broken build version: if `readFrame` were called, it would throw `HistoryError`.
    const brokenFrame: HistoryFrame = { view: frame.view, build: { stateVersion: 999999, rulesVersion: "future" } };
    expect(seatSawChannelStep(brokenFrame, prev, s.players[0]!.mind, "mush")).toBe(false);
  });

  it("respects iTrackie, room, private channels, deathCutoff, coma, radioHack, deaf unheard, and Transfer", () => {
    const s = makeState(4);
    const [p0, p1, p2, p3] = s.players as [typeof s.players[0], typeof s.players[0], typeof s.players[0], typeof s.players[0]];
    p1.room = p0.room;
    p2.room = s.config.rooms[p0.room]![0]!;

    // 1. Room chat: p0 and p1 in same room see it; p2 in another room does not.
    const rStep = stepOnce(s, { by: p0.id, type: "chat", channel: roomChannel(p0.room), text: "hey" });
    expect(seatSawChannelStep(rStep.frame, rStep.prev, p0.mind, roomChannel(p0.room))).toBe(true);
    expect(seatSawChannelStep(rStep.frame, rStep.prev, p1.mind, roomChannel(p0.room))).toBe(true);
    expect(seatSawChannelStep(rStep.frame, rStep.prev, p2.mind, roomChannel(p0.room))).toBe(false);

    // 2. iTrackie: drop p1's iTrackie -> p1 cannot see global chat.
    const sNoTrackie = structuredClone(s);
    sNoTrackie.items = sNoTrackie.items.filter((i) => !(i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === p1.id));
    const gStep = stepOnce(sNoTrackie, { by: p0.id, type: "chat", channel: "global", text: "all hands" });
    expect(seatSawChannelStep(gStep.frame, gStep.prev, p0.mind, "global")).toBe(true);
    expect(seatSawChannelStep(gStep.frame, gStep.prev, p1.mind, "global")).toBe(false);

    // 3. Coma: comatose player cannot see any channel.
    const sComa = structuredClone(s);
    sComa.players[1]!.comaUntil = sComa.cycle + 2;
    const comaStep = stepOnce(sComa, { by: p0.id, type: "chat", channel: "global", text: "wake up" });
    expect(seatSawChannelStep(comaStep.frame, comaStep.prev, p1.mind, "global")).toBe(false);

    // 4. Deaf (`unheard`): deaf p1 doesn't hear p0's message, but still hears own message.
    const sDeaf = structuredClone(s);
    sDeaf.players[1]!.modifiers.push("destroyed_ears_injury");
    const deafOther = stepOnce(sDeaf, { by: p0.id, type: "chat", channel: "global", text: "can you hear?" });
    expect(seatSawChannelStep(deafOther.frame, deafOther.prev, p1.mind, "global")).toBe(false);
    const deafOwn = stepOnce(sDeaf, { by: p1.id, type: "chat", channel: "global", text: "i can speak" });
    expect(seatSawChannelStep(deafOwn.frame, deafOwn.prev, p1.mind, "global")).toBe(true);

    // 5. Radio Piracy: hacker taps target's private channel and spoofs; hacker sees it, target doesn't hear spoof.
    const sHack = structuredClone(s);
    const hacker = sHack.players.find((p) => p.role === "mush")!;
    const target = sHack.players.find((p) => p.role === "human")!;
    const bystander = sHack.players.find((p) => p.id !== hacker.id && p.id !== target.id)!;
    hacker.mushSkills.push("radio_piracy");
    const pc = stepOnce(sHack, { by: target.id, type: "createChannel", name: "priv", members: [bystander.id] }).next;
    const pcId = pc.channels[0]!.id;
    placeHack(pc, pc.players.find((p) => p.id === hacker.id)!, target.id);
    const spoofStep = stepOnce(pc, { by: hacker.id, type: "chat", channel: pcId, text: "spoofed", as: target.id });
    expect(seatSawChannelStep(spoofStep.frame, spoofStep.prev, hacker.mind, pcId)).toBe(true);
    expect(seatSawChannelStep(spoofStep.frame, spoofStep.prev, bystander.mind, pcId)).toBe(true);
    expect(seatSawChannelStep(spoofStep.frame, spoofStep.prev, target.mind, pcId)).toBe(false);

    // 6. Death cutoff: dead player doesn't see new room messages after death, but sees global & graveyard.
    const sDead = structuredClone(s);
    killPlayer(sDead, sDead.players[1]!, "injury");
    const afterDeathRoom = stepOnce(sDead, { by: p0.id, type: "chat", channel: roomChannel(p0.room), text: "after death" });
    expect(seatSawChannelStep(afterDeathRoom.frame, afterDeathRoom.prev, p1.mind, roomChannel(p0.room))).toBe(false);
    const afterDeathGlobal = stepOnce(sDead, { by: p0.id, type: "chat", channel: "global", text: "global after death" });
    expect(seatSawChannelStep(afterDeathGlobal.frame, afterDeathGlobal.prev, p1.mind, "global")).toBe(true);

    // 7. Transfer: seat follows its new body's room for room chat.
    const sSwap = structuredClone(s);
    const [a, b] = [sSwap.players[0]!, sSwap.players[2]!];
    b.room = sSwap.config.rooms[a.room]![0]!;
    swapMinds(sSwap, a, b);
    // `p0` mind is now in body `b` (in `b.room`), `p2` mind is in body `a` (in `a.room`).
    const swapChat = stepOnce(sSwap, { by: b.id, type: "chat", channel: roomChannel(b.room), text: "new room" });
    expect(seatSawChannelStep(swapChat.frame, swapChat.prev, p0.mind, roomChannel(b.room))).toBe(true);
    expect(seatSawChannelStep(swapChat.frame, swapChat.prev, p2.mind, roomChannel(b.room))).toBe(false);
    expect(p3.id).toBeDefined();
  });
});
