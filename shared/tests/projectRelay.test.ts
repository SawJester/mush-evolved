import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { killPlayer } from "../src/death.ts";
import { swapMinds } from "../src/mind.ts";
import { completeProject, loseProject, neronParticipationCycle } from "../src/projectEffects.ts";
import { closeSessions, holdersHere, planContribution, sessionProject, type RelayBatch } from "../src/projectRelay.ts";
import { PROJECT_COMPLETE, projectEfficiency, type ProjectId } from "../src/projects.ts";
import { TOP_ROLL, tokenBase } from "../src/relay.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import { arrive, setRoom } from "../src/spot.ts";
import { addStatus } from "../src/statuses.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, mustApply, offered, option, player, setProgress } from "./support.ts";

const P: ProjectId = "FIRE_SENSOR"; // base 6
const Q: ProjectId = "FLOOR_HEATING";
const B = projectEfficiency(P);
const PEN = DEFAULT_CONFIG.project.progress.relayPenalty;
const CORES = { NEXUS_ROOM: "NEXUS_ROOM:NERON_CORE", SICK_BAY: "SICK_BAY:neron_sick", MOTOR_ROOM: "MOTOR_ROOM:neron_engine" } as const;
type Core = keyof typeof CORES;

/** Everyone in the Refectory, auxiliary terminals working, P and Q offered at 0%, nobody with skills. */
function ship(seed = 3): GameState {
  const s = createGame(makeSeats(4), structuredClone(DEFAULT_CONFIG), seed);
  s.projects.AUXILIARY_TERMINAL = PROJECT_COMPLETE;
  setProgress(s, { project: Q }, 0);
  setProgress(s, { project: P }, 0);
  for (const p of s.players) {
    p.room = "REFECTORY";
    p.role = "human";
    p.skills = [];
  }
  return s;
}

/** `id` goes to `room` (if not there) and contributes to P `times` times, with AP to spare, starting its session in the Nexus if none is open. */
function work(s: GameState, id: string, room: Core, times = 1, project: string = P): GameState {
  if (player(s, id).room !== room) setRoom(s, player(s, id), room);
  if (room === "NEXUS_ROOM" && sessionProject(s) === null) s = mustApply(s, id, start(project));
  for (let i = 0; i < times; i++) {
    player(s, id).ap = 12;
    s = mustApply(s, id, { type: "project", equipment: CORES[room], project });
  }
  return s;
}

const start = (project: string = P, room: Core = "NEXUS_ROOM") => ({ type: "start_project_session", equipment: CORES[room], project }) as const;
/** Contributions left waiting in a game from before sessions were started by hand, rolls at 0. */
const wait = (s: GameState, room: Core, ...by: string[]) => {
  (s.relay.projects[P] ??= { batches: [] }).batches.push({ room, status: "waiting", holders: [], tokens: by.map((id) => ({ by: id, base: B, roll: 0, cycle: 1 })) });
  return s;
};
const leave = (s: GameState, id: string) => arrive(s, player(s, id), "REFECTORY", player(s, id).room);
const batches = (s: GameState, project: string = P): RelayBatch[] => s.relay.projects[project]?.batches ?? [];
const statuses = (s: GameState) => batches(s).map((b) => b.status);
const penalties = (s: GameState, id: string) => viewFor(s, id).relay.projects[P]!.sessions!.flatMap((x) => x.tokens.map((t) => t.penalty ?? 0));
const gain = (s: GameState, id: string) => viewFor(s, id).relay.projects[P]!.gain;
/** Rolls pinned to 0, so a session is worth its bases minus penalties. */
const flat = (s: GameState) => {
  for (const b of batches(s)) for (const t of b.tokens) t.roll = 0;
};

describe("project relay sessions (#830)", () => {
  it("pools players who overlap in the Nexus", () => {
    let s = work(ship(), "p0", "NEXUS_ROOM", 3);
    s = work(s, "p1", "NEXUS_ROOM", 3);
    expect(batches(s)).toMatchObject([{ room: "NEXUS_ROOM", status: "open", holders: ["p0", "p1"] }]);
    expect(penalties(s, "p0")).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("doesn't pool players who never overlap: a lone player keeps their penalty, and the next starts afresh", () => {
    let s = work(ship(), "p0", "NEXUS_ROOM", 3);
    leave(s, "p0");
    const before = s.projects[P]!;
    s = work(s, "p1", "NEXUS_ROOM");
    expect(s.projects[P]! - before).toBeLessThanOrEqual(B + (B >> 1));
    expect(batches(s)).toMatchObject([{ status: "ended", holders: [], tokens: [{ by: "p0" }, { by: "p0" }, { by: "p0" }] }, { status: "open", holders: ["p1"], tokens: [{ by: "p1" }] }]);
  });

  it("adds what a late partner wins back, once, and the button's range says so", () => {
    let s = work(ship(), "p0", "NEXUS_ROOM", 4);
    flat(s);
    s.projects[P] = B + (B - PEN) + (B - 2 * PEN);
    setRoom(s, player(s, "p1"), "NEXUS_ROOM");
    // 4 alone at base 6 are worth 12; with one partner, two runs of 2: 6 + 6 + 4 + 4, plus the partner's 6.
    const range = gain(s, "p1");
    expect(range.min).toBe(26 - 12);
    expect(viewFor(s, "p1").relay.projects[P]!.waiting).toBe(4 * B - 12);
    s = work(s, "p1", "NEXUS_ROOM");
    const added = s.projects[P]! - 12;
    expect(added).toBeGreaterThanOrEqual(range.min);
    expect(added).toBeLessThanOrEqual(range.max);
    const third = s.projects[P]!;
    setRoom(s, player(s, "p2"), "NEXUS_ROOM");
    const next = gain(s, "p2");
    s = work(s, "p2", "NEXUS_ROOM");
    expect(s.projects[P]! - third).toBeLessThanOrEqual(next.max);
    // Nothing left to win back twice: five tokens' and three makers' full worth is the ceiling.
    expect(s.projects[P]!).toBeLessThanOrEqual(6 * (B + (B >> 1)));
  });

  it("flags a contribution that would take the repeat penalty, and only then", () => {
    const penalized = (s: GameState, id: string) => viewFor(s, id).relay.projects[P]!.penalized;
    let s = ship();
    setRoom(s, player(s, "p0"), "NEXUS_ROOM");
    setRoom(s, player(s, "p1"), "NEXUS_ROOM");
    expect(penalized(s, "p0")).toBeUndefined();
    s = work(s, "p0", "NEXUS_ROOM");
    expect(penalized(s, "p0")).toBe(true);
    // p1 would break p0's streak, not take a penalty.
    expect(penalized(s, "p1")).toBeUndefined();
    s = work(s, "p1", "NEXUS_ROOM");
    expect(penalized(s, "p0")).toBeUndefined();
    s = work(s, "p0", "NEXUS_ROOM");
    expect(penalized(s, "p0")).toBe(true);
    player(s, "p0").cheats = ["noRelayPenalty"];
    expect(penalized(s, "p0")).toBeUndefined();
  });

  it("starts free, adds no progress, holds the session for its starter, and logs a public line in the Nexus (owner, 2026-12-26)", () => {
    const s = ship();
    setRoom(s, player(s, "p0"), "NEXUS_ROOM");
    setRoom(s, player(s, "p1"), "NEXUS_ROOM");
    player(s, "p0").ap = 0;
    const next = mustApply(s, "p0", start());
    expect(player(next, "p0").ap).toBe(0);
    expect(next.projects[P]).toBe(0);
    expect(batches(next)).toEqual([{ room: "NEXUS_ROOM", status: "open", holders: ["p0"], tokens: [] }]);
    const line = viewFor(next, "p1").log.find((e) => e.key === "projectSessionStarted")!;
    expect(line.room).toBe("NEXUS_ROOM");
    expect(Object.keys(line.params ?? {}).sort()).toEqual(["name", "project"]);
    expect(viewFor(next, "p2").log.some((e) => e.key === "projectSessionStarted")).toBe(false);
    // Nobody is told who holds it.
    expect(viewFor(next, "p1").relay.projects[P]!.sessions).toEqual([{ room: "NEXUS_ROOM", status: "open", percent: 0, tokens: [] }]);
  });

  it("lets only the session's project be worked on, and no other session start, until it closes", () => {
    let s = ship();
    for (const id of ["p0", "p1"]) setRoom(s, player(s, id), "NEXUS_ROOM");
    const types = (g: GameState) => offered(g, "p1").flatMap((a) => (a.type === "project" || a.type === "start_project_session" ? [`${a.type}:${a.project}`] : []));
    const starts = types(s);
    expect(starts).toHaveLength(s.config.project.offerCount);
    expect(starts.every((x) => x.startsWith("start_project_session:"))).toBe(true);
    expect(applyAction(s, "p1", { type: "project", equipment: CORES.NEXUS_ROOM, project: P }).ok).toBe(false);

    s = mustApply(s, "p0", start());
    expect(types(s)).toEqual([`project:${P}`]);
    const before = structuredClone(s);
    for (const a of [start(), start(Q), { type: "project", equipment: CORES.NEXUS_ROOM, project: Q } as const]) expect(applyAction(s, "p1", a).ok).toBe(false);
    expect(s).toEqual(before);
    leave(s, "p0");
    expect(types(s)).toEqual(starts);
  });

  it("leaves no trace of a session nobody contributed to", () => {
    const s = ship();
    setRoom(s, player(s, "p0"), "NEXUS_ROOM");
    const next = mustApply(s, "p0", start());
    leave(next, "p0");
    expect(next.relay.projects).toEqual({});
  });

  it("refuses to start one when dirty, crew-locked, elsewhere or on an unoffered project", () => {
    const s = ship();
    setRoom(s, player(s, "p0"), "NEXUS_ROOM");
    expect(applyAction(s, "p0", start(s.projectDeck.at(-1)!)).ok).toBe(false);
    expect(applyAction(s, "p1", start()).ok).toBe(false);
    addStatus(player(s, "p0"), "dirty");
    expect(applyAction(s, "p0", start()).ok).toBe(false);
    player(s, "p0").statuses = [];
    s.bios.crew_lock = "projects";
    expect(applyAction(s, "p0", start()).ok).toBe(false);
  });

  it("an auxiliary terminal joins an open session, but never starts one (shown disabled) or holds one", () => {
    let s = ship();
    setRoom(s, player(s, "p0"), "SICK_BAY");
    expect(applyAction(s, "p0", start(P, "SICK_BAY")).ok).toBe(false);
    expect(option(s, "p0", start(P, "SICK_BAY"))?.lacks).toEqual(["notInNexus"]);

    s = work(ship(), "p0", "NEXUS_ROOM");
    s = work(s, "p1", "SICK_BAY");
    expect(batches(s)).toMatchObject([{ status: "open", holders: ["p0"], tokens: [{ by: "p0" }, { by: "p1" }] }]);
    setRoom(s, player(s, "p1"), "NEXUS_ROOM");
    leave(s, "p0");
    expect(statuses(s)).toEqual(["ended"]);
  });

  it("pauses a session for its only contributor, even when someone else started it", () => {
    const s = ship();
    setRoom(s, player(s, "p0"), "NEXUS_ROOM");
    const next = work(mustApply(s, "p0", start()), "p1", "SICK_BAY", 2);
    leave(next, "p0");
    expect(batches(next)).toMatchObject([{ status: "paused", holders: ["p1"] }]);
    setRoom(next, player(next, "p1"), "NEXUS_ROOM");
    const resumed = mustApply(next, "p1", start());
    expect(batches(resumed)).toMatchObject([{ status: "open", holders: ["p1"], tokens: [{ by: "p1" }, { by: "p1" }] }]);
  });

  it("counts an older game's waiting contributions once, from the first contribution of the project's next session", () => {
    let s = wait(wait(ship(), "SICK_BAY", "p0", "p0", "p0"), "MOTOR_ROOM", "p2");
    setRoom(s, player(s, "p1"), "NEXUS_ROOM");
    expect(viewFor(s, "p1").relay.projects[P]!.waitingTokens).toHaveLength(4);
    expect(gain(s, "p1").min).toBe(5 * B);
    s = mustApply(s, "p1", start());
    expect(s.projects[P]).toBe(0);
    expect(viewFor(s, "p1").relay.projects[P]!.waitingTokens).toHaveLength(4);
    // An auxiliary terminal's contribution brings them in as well.
    const fromAuxiliary = work(structuredClone(s), "p3", "MOTOR_ROOM");
    expect(batches(fromAuxiliary)).toMatchObject([{ status: "open", holders: ["p1"] }]);
    expect(batches(fromAuxiliary)[0]!.tokens).toHaveLength(5);
    s = work(s, "p1", "NEXUS_ROOM", 3);
    expect(batches(s)).toHaveLength(1);
    expect(batches(s)[0]!.tokens.map((t) => t.by).sort()).toEqual(["p0", "p0", "p0", "p1", "p1", "p1", "p2"]);
    expect(s.projects[P]).toBe(viewFor(s, "p1").relay.projects[P]!.sessions![0]!.percent);
  });

  it("takes an older game's several open sessions one at a time", () => {
    const s = work(ship(), "p0", "NEXUS_ROOM");
    setRoom(s, player(s, "p1"), "NEXUS_ROOM");
    s.relay.projects[Q] = { batches: [{ room: "NEXUS_ROOM", status: "open", holders: ["p1"], tokens: [{ by: "p1", base: B, roll: 0 }] }] };
    const open = () => Object.entries(viewFor(s, "p1").relay.projects).flatMap(([id, target]) => (target.sessions!.some((x) => x.status === "open") ? [id] : []));
    expect([sessionProject(s), open()]).toEqual([P, [P]]);
    leave(s, "p0");
    expect([sessionProject(s), open()]).toEqual([Q, [Q]]);
  });

  it("pauses a lone player's session: leaving and returning keeps the penalty", () => {
    let s = work(ship(), "p0", "NEXUS_ROOM", 2);
    leave(s, "p0");
    expect(statuses(s)).toEqual(["paused"]);
    setRoom(s, player(s, "p0"), "NEXUS_ROOM");
    expect(statuses(s)).toEqual(["paused"]);
    expect(gain(s, "p0").min).toBe(B - 2 * PEN);
    // A session on another project leaves it paused.
    s = mustApply(s, "p0", start(Q));
    expect(statuses(s)).toEqual(["paused"]);
    leave(s, "p0");
    s = work(s, "p0", "NEXUS_ROOM");
    expect(batches(s)).toMatchObject([{ status: "open", holders: ["p0"] }]);
    expect(penalties(s, "p0").sort()).toEqual([0, PEN, 2 * PEN]);
  });

  it("makes a paused session final when anyone else starts one on the project", () => {
    let s = work(ship(), "p0", "NEXUS_ROOM", 2);
    const percent = s.projects[P]!;
    leave(s, "p0");
    setRoom(s, player(s, "p1"), "NEXUS_ROOM");
    s = mustApply(s, "p1", start());
    expect(batches(s)).toMatchObject([{ status: "ended", holders: [], tokens: [{ by: "p0" }, { by: "p0" }] }, { status: "open", holders: ["p1"], tokens: [] }]);
    expect(s.projects[P]).toBe(percent);
  });

  it("ends a shared session when its last holder walks out, is thrown out or dies, for good", () => {
    const ways: ((s: GameState, id: string) => void)[] = [
      leave,
      (s, id) => setRoom(s, player(s, id), "REFECTORY"),
      (s, id) => killPlayer(s, player(s, id), "injury"),
    ];
    for (const go of ways) {
      const s = work(work(ship(), "p0", "NEXUS_ROOM"), "p1", "NEXUS_ROOM");
      const percent = s.projects[P]!;
      go(s, "p0");
      expect(statuses(s)).toEqual(["open"]);
      go(s, "p1");
      expect(statuses(s)).toEqual(["ended"]);
      expect(s.projects[P]).toBe(percent);
      if (player(s, "p1").alive) setRoom(s, player(s, "p1"), "NEXUS_ROOM");
      expect(statuses(s)).toEqual(["ended"]);
    }
  });

  it("shows ended sessions as batches in the order they ended, adding up to the progress they gave (owner, 2026-12-23)", () => {
    let s = work(work(ship(), "p0", "NEXUS_ROOM"), "p1", "NEXUS_ROOM");
    leave(s, "p0");
    leave(s, "p1");
    const first = s.projects[P]!;
    s = work(s, "p2", "NEXUS_ROOM", 3);
    leave(s, "p2");
    // p2's session is paused, so nobody else sees it until it is final.
    setRoom(s, player(s, "p1"), "NEXUS_ROOM");
    expect(viewFor(s, "p1").relay.projects[P]!.batches!.map((b) => b.percent)).toEqual([first]);
    const second = s.projects[P]! - first;
    s = work(s, "p1", "NEXUS_ROOM");
    const { batches: ended, sessions } = viewFor(s, "p1").relay.projects[P]!;
    expect(ended).toMatchObject([
      { number: 1, at: { day: 1, cycle: 1 }, percent: first, tokens: [{ by: "p0" }, { by: "p1" }], spoiled: [] },
      { number: 2, percent: second, tokens: [{ by: "p2" }, { by: "p2" }, { by: "p2" }] },
    ]);
    expect(ended![1]!.tokens.map((t) => t.penalty ?? 0).sort()).toEqual([0, PEN, 2 * PEN]);
    expect(first + second + sessions![0]!.percent).toBe(s.projects[P]);
    expect(JSON.stringify(ended)).not.toMatch(/roll/);
    expect(viewFor(s, "p3").relay.projects).toEqual({});
  });

  it("ends through a real move and a real Throw Out, counting contributors at auxiliary terminals", () => {
    const s = work(work(ship(), "p0", "NEXUS_ROOM"), "p1", "SICK_BAY");
    setRoom(s, player(s, "p2"), "NEXUS_ROOM");
    player(s, "p2").skills = ["wrestler"];
    const to = s.config.rooms.NEXUS_ROOM![0]!;
    player(s, "p0").ap = player(s, "p0").mp = 12;
    expect(statuses(mustApply(s, "p0", { type: "move", to }))).toEqual(["ended"]);
    expect(statuses(mustApply(s, "p2", { type: "throw_out", target: "p0", to }))).toEqual(["ended"]);
  });

  it("compares an older game's waiting tokens with the middle of their range for NERON's Only Friend, once they count, without its CPU priority bonus", () => {
    for (const priority of ["none", "projects"] as const) {
      const s = wait(ship(), "SICK_BAY", "p0");
      player(s, "p3").skills = ["neron_only_friend"];
      s.bios.cpu_priority = priority;
      const friendBonus = priority === "projects" ? s.config.bios.friendCpuPriorityBonus : 0;
      const flatBonus = priority === "projects" ? s.config.bios.cpuPriorityBonus + friendBonus : 0;
      Object.assign(batches(s)[0]!.tokens[0]!, { roll: TOP_ROLL, ...(flatBonus && { flat: flatBonus }) });
      const done = work(s, "p1", "NEXUS_ROOM");
      const top = B + (B >> 1);
      expect(done.projects[P]).toBe(2 * (top + flatBonus));
      expect(player(done, "p3").stats.skill_neron_only_friend_projects_progress).toBe(2 * (top + friendBonus) - Math.floor((2 * B + 2 * top) / 2));
    }
  });

  it("credits each contributor's stat with their own share when waiting tokens start to count (owner, 2026-12-24)", () => {
    const added = (g: GameState, id: string) => player(g, id).stats.projects_progress_added ?? 0;
    let s = wait(wait(ship(), "SICK_BAY", "p0", "p0", "p0"), "MOTOR_ROOM", "p2");
    s = work(s, "p1", "NEXUS_ROOM");
    const values = (id: string) => viewFor(s, "p1").relay.projects[P]!.sessions![0]!.tokens.filter((t) => t.by === id).reduce((n, t) => n + t.value, 0);
    for (const id of ["p0", "p1", "p2"]) expect(added(s, id)).toBe(values(id));
    expect(added(s, "p0")).toBeGreaterThanOrEqual(3 * B);
    expect(added(s, "p0") + added(s, "p1") + added(s, "p2")).toBe(s.projects[P]);
  });

  it("never credits more than the progress left", () => {
    let s = wait(ship(), "SICK_BAY", "p0", "p0");
    s.projects[P] = PROJECT_COMPLETE - B - 1;
    s = work(s, "p1", "NEXUS_ROOM");
    const added = ["p0", "p1"].map((id) => player(s, id).stats.projects_progress_added ?? 0);
    expect(added[0]! + added[1]!).toBe(B + 1);
    expect(added[0]).toBeGreaterThan(0);
  });

  it("holding belongs to the body after a Transfer", () => {
    const s = work(work(ship(), "p0", "NEXUS_ROOM"), "p1", "SICK_BAY");
    swapMinds(s, player(s, "p0"), player(s, "p2"));
    closeSessions(s);
    expect(holdersHere(s, batches(s)[0]!)).toEqual(["p0"]);
  });

  it("keeps each project's session apart, and deletes it when the project completes, retires or is lost", () => {
    let s = work(ship(), "p0", "NEXUS_ROOM");
    leave(s, "p0");
    s = work(s, "p0", "NEXUS_ROOM", 1, Q);
    expect([batches(s).length, batches(s, Q).length]).toEqual([1, 1]);
    const lost = structuredClone(s);
    loseProject(lost, P);
    expect(Object.keys(lost.relay.projects)).toEqual([Q]);
    completeProject(s, P, [P, Q]);
    expect(s.relay.projects).toEqual({});
  });

  it("completes the project live at 100%, and participation leaves the session alone", () => {
    let s = work(ship(), "p0", "NEXUS_ROOM");
    s.projects.NERON_PROJECT_THREAD = PROJECT_COMPLETE;
    const [relay, percent] = [structuredClone(s.relay.projects[P]), s.projects[P]!];
    neronParticipationCycle(s);
    expect(s.projects[P]).toBeGreaterThan(percent);
    expect(s.relay.projects[P]).toEqual(relay);
    s.projects[P] = PROJECT_COMPLETE - 1;
    expect(gain(s, "p0")).toEqual({ min: 1, max: 1 });
    s = work(s, "p0", "NEXUS_ROOM");
    expect(s.projects[P]).toBe(PROJECT_COMPLETE);
    expect(s.relay.projects).toEqual({});
  });

  it("Genius completes the project from an auxiliary terminal too, adding no token", () => {
    let s = ship();
    setRoom(s, player(s, "p1"), "NEXUS_ROOM");
    s = mustApply(s, "p1", start());
    addStatus(player(s, "p0"), "genius");
    const done = work(s, "p0", "SICK_BAY");
    expect(done.projects[P]).toBe(PROJECT_COMPLETE);
    expect(done.relay.projects).toEqual({});
  });

  it("shows sessions and waiting tokens only to the living who can work at a core, never a roll, and a paused one only to its owner", () => {
    let s = work(ship(), "p0", "NEXUS_ROOM");
    setRoom(s, player(s, "p1"), "SICK_BAY");
    setRoom(s, player(s, "p2"), "NEXUS_ROOM");
    batches(s)[0]!.tokens[0]!.roll = 0.123456789;
    const open = (id: string) => viewFor(s, id).relay.projects[P]!.sessions;
    for (const id of ["p0", "p1", "p2"]) {
      expect(open(id)).toMatchObject([{ room: "NEXUS_ROOM", status: "open", tokens: [{ by: "p0" }] }]);
      expect(JSON.stringify(viewFor(s, id).relay.projects)).not.toMatch(/holders|roll|0\.123456789/);
    }
    expect(viewFor(s, "p3").relay.projects).toEqual({});
    s.bios.crew_lock = "projects";
    expect(viewFor(s, "p2").relay.projects).toEqual({});
    s.bios.crew_lock = "piloting";

    leave(s, "p0"); // paused
    setRoom(s, player(s, "p0"), "SICK_BAY");
    expect(open("p0")).toMatchObject([{ status: "paused" }]);
    expect(open("p1")).toEqual([]);
    expect(open("p2")).toEqual([]);
    // Nothing else of p2's view tells them of it: their gain is their own token's.
    expect(gain(s, "p2")).toEqual({ min: B, max: B + (B >> 1) });
    expect(viewFor(s, "p2").relay.projects[P]).toMatchObject({ waiting: 0, batches: [] });
    killPlayer(s, player(s, "p2"), "injury");
    expect(viewFor(s, "p2").relay.projects).toEqual({});
  });

  it("random contributions, moves and deaths never lower progress, nor add more than the tokens are worth unpenalized", () => {
    for (let seed = 1; seed <= 25; seed++) {
      let s = ship(seed);
      let x = seed;
      const next = (n: number) => (x = (x * 48271) % 2147483647) % n;
      for (const p of s.players) if (next(2)) p.skills = ["radio_expert"];
      let ceiling = 0;
      for (let step = 0; step < 40 && s.projects[P]! < PROJECT_COMPLETE; step++) {
        const id = `p${next(4)}`;
        const me = player(s, id);
        if (!me.alive) continue;
        const percent = s.projects[P]!;
        const pick = next(12);
        if (pick === 0 && s.players.filter((p) => p.alive).length > 2) killPlayer(s, me, "injury");
        else if (pick < 5) leave(s, id);
        else {
          const room = (["NEXUS_ROOM", "NEXUS_ROOM", "SICK_BAY", "MOTOR_ROOM"] as const)[next(4)]!;
          if (me.room !== room) setRoom(s, me, room);
          if (sessionProject(s) === null) {
            if (room !== "NEXUS_ROOM") continue;
            s = mustApply(s, id, start());
            expect(s.projects[P]).toBe(percent);
          }
          const range = gain(s, id);
          const base = tokenBase({ ...DEFAULT_CONFIG.project.progress, rate: B }, player(s, id), ["radio_expert"]);
          ceiling += base + (base >> 1);
          s = work(s, id, room);
          expect(s.projects[P]! - percent).toBeGreaterThanOrEqual(range.min);
          expect(s.projects[P]! - percent).toBeLessThanOrEqual(range.max);
        }
        expect(s.projects[P]!).toBeGreaterThanOrEqual(percent);
        expect(s.projects[P]!).toBeLessThanOrEqual(ceiling);
        const live = batches(s).filter((b) => b.status === "open" || b.status === "paused");
        expect(live.length).toBeLessThanOrEqual(1);
        expect(live.every((b) => b.room === "NEXUS_ROOM")).toBe(true);
      }
    }
  });
});

describe("planContribution", () => {
  const token = (by: string) => ({ by, base: 6, roll: 0 });

  it("changes nothing it is given", () => {
    const relay = { batches: [{ room: "NEXUS_ROOM", status: "paused" as const, holders: ["a"], tokens: [token("a")] }, { room: "SICK_BAY", status: "waiting" as const, holders: [], tokens: [token("b")] }] };
    const before = structuredClone(relay);
    expect(planContribution(relay, "a", "NEXUS_ROOM")).toEqual({ batch: { room: "NEXUS_ROOM", status: "open", holders: ["a"], tokens: [token("a")] }, absorbed: [token("b")], rest: [] });
    expect(planContribution(relay, "c", "SICK_BAY")).toEqual({ batch: { room: "NEXUS_ROOM", status: "open", holders: [], tokens: [] }, absorbed: [token("b")], rest: [{ room: "NEXUS_ROOM", status: "ended", holders: [], tokens: [token("a")] }] });
    expect(relay).toEqual(before);
  });
});
