import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { attackWithHeldWeapon } from "../src/actions/attack.ts";
import { CAMERA_EQUIPMENT, cameraEquipmentId } from "../src/equipment.ts";
import { startFire } from "../src/fire.ts";
import { terminalChairs } from "../src/floor.ts";
import { hostileCycle, spawnHostile } from "../src/hostiles.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { beginPreoccupation, preoccupationsOf, wasAttacked, type Preoccupation } from "../src/preoccupation.ts";
import { rabiesBite } from "../src/rabiesBite.ts";
import { applyInput } from "../src/replay.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState, PlayerId } from "../src/types.ts";
import { clone, makeSeats, must, player, testConfig } from "./support.ts";

// p0 is Terrence, in his wheelchair; p0 and p1 are Watchmen, with p2 beside them. p3 is where the other camera is.
const HERE = "LABORATORY";
const AWAY = "REFECTORY";
const LAB = "LABORATORY:RESEARCH_LAB";
const BED = "LABORATORY:SOFA";
const seats = makeSeats(4).map((s, i) => (i === 0 ? { ...s, character: "terrence" as const } : s));

function ship(): GameState {
  const s = createGame(seats, testConfig({ startInventory: [ITRACKIE_ITEM] }), 5, { p3: "mush" });
  for (const p of s.players) p.room = p.id === "p3" ? AWAY : HERE;
  for (const id of ["p0", "p1"]) player(s, id).skills = ["watchman"];
  for (const room of [HERE, AWAY]) s.equipment[room]!.push({ id: cameraEquipmentId(room), type: CAMERA_EQUIPMENT });
  s.equipment[HERE]!.push({ id: BED, type: "SOFA" });
  return s;
}

const send = (s: GameState, by: PlayerId, action: Action, at = s.now + 1): GameState => must(applyInput(s, { type: "action", by, action, at }));
/** Sends it and, if it is timed, lets it finish. */
const act = (s: GameState, by: PlayerId, action: Action): GameState => {
  const sent = send(s, by, action);
  const { current } = player(sent, by);
  return current && ACTIONS[action.type].timed ? must(applyInput(sent, { type: "tick", at: current.until })) : sent;
};
const ACCESS: Action = { type: "access", equipment: LAB };
const LIE: Action = { type: "lie_down", equipment: BED };
const WATCH: Action = { type: "watch", room: AWAY };
const OFFER: Action = { type: "accommodate", target: "p0" };
const ACCEPT: Action = { type: "accept_accommodation", target: "p1" };
const start: Record<Preoccupation, (s: GameState, id: PlayerId) => GameState> = {
  bed: (s, id) => act(s, id, LIE),
  terminal: (s, id) => act(s, id, ACCESS),
  camera: (s, id) => act(s, id, WATCH),
  push: (s) => act(act(s, "p1", OFFER), "p0", ACCEPT),
};
const KINDS = Object.keys(start) as Preoccupation[];
const kinds = (s: GameState, id: PlayerId) => preoccupationsOf(s, player(s, id));
const keys = (s: GameState, from: GameState) => s.log.slice(from.log.length).map((e) => e.key);
const others = ["p2", "p3"];

describe("one at a time", () => {
  for (const id of ["p0", "p1"]) {
    for (const first of KINDS) {
      for (const second of KINDS) {
        if (first === second) continue;
        it(`${id}: ${second} ends ${first}`, () => {
          const s = start[first](ship(), id);
          expect(kinds(s, id)).toEqual([first]);
          const next = start[second](s, id);
          expect(kinds(next, id)).toEqual([second]);
          if (first === "push") expect(kinds(next, id === "p0" ? "p1" : "p0")).toEqual([]);
        });
      }
    }
  }

  it("a pusher who lay down, watches or sits at a terminal between offering and the acceptance gets up", () => {
    for (const kind of ["bed", "camera", "terminal"] as const) {
      const s = start[kind](act(ship(), "p1", OFFER), "p1");
      expect(kinds(s, "p1")).toEqual([kind]);
      const pushed = act(s, "p0", ACCEPT);
      expect([kinds(pushed, "p0"), kinds(pushed, "p1")]).toEqual([["push"], ["push"]]);
    }
  });

  it("what finishes last wins: something started while lying down is under way ends when it finishes", () => {
    for (const kind of ["camera", "terminal"] as const) {
      const s = start[kind](send(ship(), "p1", LIE), "p1");
      expect(kinds(s, "p1")).toEqual([kind]);
      const lain = must(applyInput(s, { type: "tick", at: player(s, "p1").current!.until }));
      expect(kinds(lain, "p1")).toEqual(["bed"]);
    }
    // A push, accepted before the pusher's lying down is done.
    let s = send(act(ship(), "p1", OFFER), "p0", ACCEPT);
    s = send(s, "p1", LIE);
    s = must(applyInput(s, { type: "tick", at: player(s, "p0").current!.until }));
    expect([kinds(s, "p0"), kinds(s, "p1")]).toEqual([["push"], ["push"]]);
    s = must(applyInput(s, { type: "tick", at: player(s, "p1").current!.until }));
    expect([kinds(s, "p0"), kinds(s, "p1")]).toEqual([[], ["bed"]]);
  });

  it("no order of starting them leaves anyone in two", () => {
    const moves: [PlayerId, Action][] = (["p0", "p1"] as const).flatMap((id) => [LIE, ACCESS, WATCH].map((a): [PlayerId, Action] => [id, a]));
    moves.push(["p1", OFFER], ["p0", ACCEPT]);
    let rng = 12345;
    const roll = (n: number) => ((rng = (rng * 1103515245 + 12345) % 2147483648) >> 8) % n;
    const reached = new Set<Preoccupation>();
    for (let game = 0; game < 25; game++) {
      let s = ship();
      for (let step = 0; step < 40; step++) {
        const [by, action] = moves[roll(moves.length)]!;
        const r = roll(3) === 0 ? applyInput(s, { type: "tick", at: s.now + 5000 }) : applyInput(s, { type: "action", by, action, at: s.now + 1 });
        if (!r.ok) continue;
        s = r.state;
        for (const id of ["p0", "p1"]) {
          const now = kinds(s, id);
          expect(now.length).toBeLessThanOrEqual(1);
          for (const k of now) reached.add(k);
        }
      }
    }
    expect([...reached].sort()).toEqual([...KINDS].sort());
  });

  it("opening a terminal from a push seats you there, as Focused, with the push's public line", () => {
    for (const id of ["p0", "p1"]) {
      const s = start.push(ship(), id);
      const next = act(s, id, ACCESS);
      expect(keys(next, s)).toEqual(["accommodationEnded", "accessedTerminal"]);
      expect(viewFor(next, "p2").players.find((p) => p.id === id)?.statuses).toContain("focused");
    }
  });

  it("goes straight from one terminal to another, and stays put at the same one", () => {
    const s = start.terminal(ship(), "p1");
    expect(player(act(s, "p1", ACCESS), "p1").spot).toEqual(player(s, "p1").spot);
    beginPreoccupation(s, player(s, "p1"), "terminal");
    expect(kinds(s, "p1")).toEqual(["terminal"]);
  });
});

describe("being attacked in public", () => {
  /** What each attack on `id` by p2 or a hostile does, over many seeds. */
  const attacks: Record<string, (s: GameState, id: PlayerId) => GameState> = {
    punch: (s, id) => act(s, "p2", { type: "punch", target: id }),
    weapon: (s, id) => {
      s.items.push({ id: "k", type: "knife", at: { kind: "player", id: "p2" } });
      return act(s, "p2", { type: "attack", weapon: "k", target: id });
    },
  };
  for (const [name, attack] of Object.entries(attacks)) {
    for (const kind of KINDS) {
      for (const id of ["p0", "p1"]) {
        it(`a ${name} on ${id} ends ${kind}, hit or miss`, () => {
          const hurt = new Set<boolean>();
          for (let seed = 1; seed < 25; seed++) {
            const s = clone(start[kind](ship(), id));
            s.rng = seed * 7919;
            const after = attack(s, id);
            if (!player(after, id).alive) continue;
            expect(kinds(after, id)).toEqual([]);
            if (kind === "push") expect([kinds(after, "p0"), kinds(after, "p1")]).toEqual([[], []]);
            const lines = keys(after, s);
            expect(lines.filter((k) => k === "draggedFromBed")).toHaveLength(kind === "bed" ? 1 : 0);
            expect(lines.filter((k) => k === "accommodationEnded")).toHaveLength(kind === "push" ? 1 : 0);
            hurt.add(player(after, id).hp < player(s, id).hp);
          }
          expect([...hurt].sort()).toEqual([false, true]);
        });
      }
    }
  }

  it("a Space Rabies bite and forced attack end every kind, on either person in a push", () => {
    for (const kind of KINDS) {
      const bitten = new Set<PlayerId>();
      for (let seed = 1; seed < 60; seed++) {
        for (const by of ["bite", "weapon"] as const) {
          const s = clone(start[kind](ship(), "p1"));
          s.rng = seed * 7919;
          s.items.push({ id: "k", type: "knife", at: { kind: "player", id: "p2" } });
          const before = s.log.length;
          if (by === "bite") rabiesBite(s, player(s, "p2"));
          else attackWithHeldWeapon(s, player(s, "p2"));
          const target = s.log[before]?.params?.target;
          const victim = s.players.find((p) => p.character === target);
          if (!victim?.alive) continue;
          bitten.add(victim.id);
          expect(kinds(s, victim.id), `${by} ${kind}`).toEqual([]);
          if (kind === "bed" && victim.id === "p1") expect(s.log.slice(before).map((e) => e.key)).toContain("draggedFromBed");
        }
      }
      expect(bitten).toEqual(new Set(["p0", "p1"]));
    }
  });

  it("a sleeper bitten at a cycle change keeps that cycle's bed AP", () => {
    let dragged = false;
    for (let seed = 1; seed < 60 && !dragged; seed++) {
      const s = clone(start.bed(ship(), "p1"));
      s.rng = seed * 7919;
      player(s, "p1").ap = 0;
      player(s, "p2").modifiers.push("space_rabies_disease");
      const up = clone(s);
      up.players.find((p) => p.id === "p1")!.modifiers = player(s, "p1").modifiers.filter((m) => m !== "lying_down");
      delete player(up, "p1").lyingIn;
      const [slept, awake] = [s, up].map((g) => must(applyInput(g, { type: "cycle", at: g.now + 1 })));
      dragged = player(slept!, "p1").alive && keys(slept!, s).includes("draggedFromBed");
      if (!dragged) continue;
      expect(kinds(slept!, "p1")).toEqual([]);
      expect(player(slept!, "p1").ap - player(awake!, "p1").ap).toBe(1);
    }
    expect(dragged).toBe(true);
  });

  it("a sleeper bitten at a cycle change keeps that cycle's Shrink morale, on either side of the biter in seat order", () => {
    for (const [sleeper, biter] of [["p1", "p2"], ["p2", "p1"]] as const) {
      let dragged = false;
      for (let seed = 1; seed < 60 && !dragged; seed++) {
        const s = clone(start.bed(ship(), sleeper));
        s.rng = seed * 7919;
        player(s, sleeper).morale = 5;
        player(s, biter).modifiers.push("space_rabies_disease");
        const alone = clone(s);
        player(s, "p0").skills = ["shrink"];
        const [shrunk, plain] = [s, alone].map((g) => must(applyInput(g, { type: "cycle", at: g.now + 1 })));
        dragged = player(shrunk!, sleeper).alive && keys(shrunk!, s).includes("draggedFromBed") && keys(plain!, alone).includes("draggedFromBed");
        if (dragged) expect(player(shrunk!, sleeper).morale - player(plain!, sleeper).morale, sleeper).toBe(s.config.shrink.lyingMorale);
      }
      expect(dragged).toBe(true);
    }
  });

  it("a hostile's attack ends terminal use and a push", () => {
    for (const kind of ["terminal", "push"] as const) {
      let ended = false;
      for (let seed = 1; seed < 40 && !ended; seed++) {
        const s = clone(start[kind](ship(), "p1"));
        s.rng = seed * 7919;
        spawnHostile(s, "pirate", HERE);
        hostileCycle(s);
        ended = player(s, "p1").alive && player(s, "p0").alive && kinds(s, "p1").length === 0;
      }
      expect(ended, kind).toBe(true);
    }
  });

  it("someone taken from a terminal stands on free floor beside it, with no line of its own", () => {
    const s = clone(start.terminal(ship(), "p1"));
    const chair = terminalChairs(HERE, LAB)[0]!;
    const lines = s.log.length;
    wasAttacked(s, player(s, "p1"));
    const spot = player(s, "p1").spot;
    if (spot?.kind !== "cell") throw new Error("no cell");
    expect(spot.sitting).toBeUndefined();
    expect({ x: spot.x, y: spot.y }).not.toEqual(chair);
    expect(Math.abs(spot.x - chair.x) + Math.abs(spot.y - chair.y)).toBeLessThanOrEqual(3);
    expect(s.log).toHaveLength(lines);
    expect(viewFor(s, "p2").players.find((p) => p.id === "p1")?.statuses).not.toContain("focused");
  });
});

describe("what ends nothing", () => {
  it("a fire starting and burning in the room", () => {
    for (const kind of KINDS) {
      const s = clone(start[kind](ship(), "p1"));
      startFire(s, HERE);
      expect(kinds(s, "p1")).toEqual([kind]);
    }
  });

  it("the terminal's holder doing something timed of their own", () => {
    expect(kinds(act(start.terminal(ship(), "p1"), "p1", { type: "search" }), "p1")).toEqual(["terminal"]);
  });

  it("a private action ends no push; a public one on someone does", () => {
    const s = start.push(ship(), "p1");
    expect(kinds(send(s, "p1", { type: "search" }), "p1")).toEqual(["push"]);
    expect(kinds(send(s, "p1", { type: "punch", target: "p2" }), "p1")).toEqual([]);
  });
});

describe("starting to watch gives nothing away", () => {
  it("changes nobody else's view but for the bed, terminal or push it ended, which ends as for any other reason", () => {
    for (const kind of ["bed", "terminal", "push"] as const) {
      const s = start[kind](ship(), "p1");
      const watched = act(s, "p1", WATCH);
      // The same end, with nobody watching anything.
      const ended = clone(s);
      beginPreoccupation(ended, player(ended, "p1"), "camera");
      expect(keys(watched, s)).toEqual(kind === "push" ? ["accommodationEnded"] : []);
      for (const id of others) {
        expect(viewFor(watched, id)).toEqual(viewFor(ended, id));
        expect(JSON.stringify(viewFor(watched, id).players)).not.toContain("watching");
      }
      const stopped = act(watched, "p1", { type: "stop_watching" });
      for (const id of others) expect(viewFor(stopped, id)).toEqual(viewFor(ended, id));
    }
  });

  it("changes nothing for anyone when they were free", () => {
    const s = ship();
    for (const id of [...others, "p0"]) expect(viewFor(act(s, "p1", WATCH), id)).toEqual(viewFor(s, id));
  });
});
