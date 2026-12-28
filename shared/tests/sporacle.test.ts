import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import { contaminateAtSelection } from "../src/infection.ts";
import { CHARACTER_SKILLS, PICKABLE_MUSH_SKILLS, SKILL_BOOK_WEIGHTS } from "../src/skills.ts";
import { board } from "../src/actions/takeoff.ts";
import { arrive } from "../src/spot.ts";
import { daedalusRooms } from "../src/fire.ts";
import { drawStatements, STATEMENTS } from "../src/Statements/index.ts";
import { MUSH_ACTIONS, pickAction } from "../src/Statements/mushActions.ts";
import { mushActionName, recordMushAction } from "../src/mushLedger.ts";
import { falseNumber, type StatementLine } from "../src/Statements/statement.ts";
import { pushChat, sendChat } from "../src/chat.ts";
import { MUSH_CHANNEL, type ChannelId } from "../src/types/chat.ts";
import type { Action, GameState, LogEntry, MushDay } from "../src/types.ts";
import { makeSeats, must, mustApply, nextCycle, nextDay, noAlternates, noCharacterModifiers, offered, player, testConfig } from "./support.ts";
import { joinShip, preselectionDeadline } from "../src/preselection.ts";

const vision: Action = { type: "fungal_vision" };
const config = testConfig({ maxAp: 99, startAp: 50 });
const DAYS: MushDay[] = [
  { day: 1, pulled: 4, used: 2, ap: 5, actions: { spike: 1, extract_spore: 2 }, met: ["p0", "p2"] },
  { day: 2, pulled: 0, used: 0, ap: 0, actions: {}, met: [] },
  { day: 3, pulled: 5, used: 7, ap: 12, actions: { spike: 2, sabotage: 1 }, met: ["p3"] },
];

/** The game's totals: `DAYS`, and a Nightmare today. */
const TOTALS: Record<string, number> = { spike: 3, extract_spore: 2, sabotage: 1, nightmare: 1 };

/** By room, for the whole game. */
const ROOM_ACTIONS: Record<string, number> = { LABORATORY: 4, NEXUS_ROOM: 2, REFECTORY: 1 };
const ROOM_ENTRIES: Record<string, number> = { LABORATORY: 1, NEXUS_ROOM: 5 };

/** Day 1, cycle 2 and day 4, cycle 1 (today), by global cycle; the ship is in day 4, cycle 3. */
const CYCLES = [{ cycle: 2, sent: 0 }, { cycle: config.cyclesPerDay * 3 + 1, sent: 9 }];

/** Day 4, with `DAYS` and `CYCLES` on record. p0 is the Sporacle, p1 a Mush holding 1 spore, the rest human. */
function ship(seed = 3): GameState {
  const s = createGame(makeSeats(5), config, seed);
  s.players.forEach((p, i) => (p.role = i === 1 ? "mush" : "human"));
  player(s, "p0").skills = ["sporacle"];
  player(s, "p1").spores = 1;
  player(s, "p1").mushSkills = ["ninja", "sapper"];
  s.cycle = config.cyclesPerDay * 3 + 3;
  s.mushLedger = DAYS.map((d) => ({ ...d }));
  s.mushActions = { last: "nightmare", totals: { ...TOTALS } };
  s.mushRooms = { actions: { ...ROOM_ACTIONS }, entries: { ...ROOM_ENTRIES } };
  s.startingSpores = ["p2"];
  s.mushTogether = 1;
  s.mushChat = [...CYCLES.map((c) => ({ ...c })), { cycle: s.cycle, sent: 3 }];
  return s;
}

/** `n` draws from the same ship, each with a fresh player and the RNG carried on. */
function draws(n: number): [StatementLine, StatementLine][] {
  const s = ship();
  return Array.from({ length: n }, () => {
    delete player(s, "p0").statementsUsed;
    return drawStatements(s, player(s, "p0"));
  });
}

const statements = (s: GameState): LogEntry[] => s.log.filter((l) => l.key.startsWith("statement"));

function isTrue(l: Pick<LogEntry, "key" | "params">): boolean {
  const { count, day } = l.params as { count: number; day?: number };
  if (l.key === "statementSporesHeld" || l.key === "statementMushAlive" || l.key === "statementMushTogether") return count === 1; // p1 is the only Mush
  if (l.key === "statementHumansMet") return DAYS.find((d) => d.day === day)!.met.length === count;
  const who = ship().players.filter((p) => l.params?.name === p.character).map((p) => p.id);
  if (l.key.startsWith("statementMushAp") && l.key !== "statementMushApSpent") return (player(ship(), "p1").ap % 2 === 0) === (l.key === "statementMushApEven");
  if (l.key === "statementStartingSpore") return who[0] === "p2";
  const action = l.params?.action as string;
  const held = ["ninja", "sapper"].includes(l.params?.skill as string);
  const more = (counts: Record<string, number>) => (counts[l.params?.room as string] ?? 0) > (counts[l.params?.other as string] ?? 0);
  if (l.key === "statementRoomActions") return more(ROOM_ACTIONS);
  if (l.key === "statementRoomEntries") return more(ROOM_ENTRIES);
  if (l.key === "statementSkillSelected") return held;
  if (l.key === "statementSkillNotSelected") return !held;
  if (l.key === "statementRecentAction") return action === "nightmare";
  if (l.key === "statementActionTotal") return (TOTALS[action] ?? 0) === count;
  if (l.key === "statementActionUsed" || l.key === "statementActionNotUsed") return action in DAYS.find((d) => d.day === day)!.actions === (l.key === "statementActionUsed");
  if (l.key === "statementMushMessages") return CYCLES.find((c) => c.cycle === (day! - 1) * config.cyclesPerDay + (l.params as { cycle: number }).cycle)!.sent === count;
  const field = ({ statementSporesPulled: "pulled", statementSporesUsed: "used", statementMushApSpent: "ap" } as const)[l.key as "statementSporesPulled"];
  return DAYS.find((d) => d.day === day)![field] === count;
}

describe("Sporacle", () => {
  it("costs 2 morale", () => {
    expect(DEFAULT_CONFIG.fungalVision).toEqual({ moraleCost: 2, falseSpread: { spores: 3, ap: 4, messages: 5, uses: 3, mush: 2, humans: 3, cycles: 3 } });
  });

  it("is on no character's list, nor in random skill books", () => {
    expect(Object.values(CHARACTER_SKILLS).flat()).not.toContain("sporacle");
    expect(Object.keys(SKILL_BOOK_WEIGHTS)).not.toContain("sporacle");
  });

  it("pays the morale and no AP, and works once a day", () => {
    const s = ship();
    const before = player(s, "p0");
    const after = mustApply(s, "p0", vision);
    expect(player(after, "p0").morale).toBe(before.morale - config.fungalVision.moraleCost);
    expect(player(after, "p0").ap).toBe(before.ap);
    expect(offered(after, "p0")).not.toContainEqual(vision);
    expect(applyAction(after, "p0", vision).ok).toBe(false);
    expect(offered(nextDay(after), "p0")).toContainEqual(vision);
  });

  it("is refused without the skill, without the morale, and in pre-selection", () => {
    const cases: ((s: GameState) => void)[] = [
      (s) => (player(s, "p0").skills = []),
      (s) => (player(s, "p0").morale = config.fungalVision.moraleCost - 1),
      (s) => (s.preselection = true),
    ];
    for (const change of cases) {
      const s = ship();
      change(s);
      expect(offered(s, "p0")).not.toContainEqual(vision);
      expect(applyAction(s, "p0", vision).ok).toBe(false);
    }
  });

  it("shows two types of statement, exactly one true, either one first", () => {
    const first = { true: 0, false: 0 };
    for (const [a, b] of draws(1000)) {
      expect(a.key).not.toBe(b.key);
      expect([isTrue(a), isTrue(b)].filter(Boolean)).toHaveLength(1);
      first[isTrue(a) ? "true" : "false"]++;
    }
    expect(Math.min(first.true, first.false)).toBeGreaterThan(350);
  });

  it("prefers recent days, and never names today for a day's record", () => {
    const seen: Record<number, number> = {};
    for (const l of draws(1500).flat()) {
      if (!/Pulled|SporesUsed|ApSpent/.test(l.key)) continue;
      const day = l.params.day as number | undefined;
      if (day !== undefined) seen[day] = (seen[day] ?? 0) + 1;
    }
    expect(Object.keys(seen)).toEqual(["1", "2", "3"]);
    expect(seen[1]).toBeLessThan(seen[2]!);
    expect(seen[2]).toBeLessThan(seen[3]!);
  });

  it("repeats no type until all the others were shown, and one shown once in a game never", () => {
    const s = ship();
    const once = STATEMENTS.filter((x) => x.once).map((x) => x.id);
    expect(once).toEqual(["starting_spore"]);
    const shown: string[] = [];
    let seen = new Set<string>();
    for (let use = 0; use < 100; use++) {
      drawStatements(s, player(s, "p0"));
      const [a, b] = player(s, "p0").statementsUsed!.slice(-2) as [string, string];
      if (seen.size === STATEMENTS.length) seen = new Set(once);
      expect(seen).not.toContain(a);
      seen.add(a);
      // The last one of a round counts for the next too, so it can't come twice in one use.
      if (seen.size === STATEMENTS.length) seen = new Set([...once, a]);
      expect(seen).not.toContain(b);
      seen.add(b);
      shown.push(a, b);
    }
    for (const id of once) expect(shown.filter((x) => x === id)).toHaveLength(1);
  });

  it("starts with the type left over, then a new round, when an odd one is left", () => {
    for (let seed = 1; seed <= 5; seed++) {
      const s = ship(seed);
      player(s, "p0").statementsUsed = STATEMENTS.map((x) => x.id).filter((id) => id !== "mush_ap_spent");
      const after = mustApply(s, "p0", vision);
      expect(statements(after)[0]!.key).toBe("statementMushApSpent");
      expect(player(after, "p0").statementsUsed).toHaveLength(3);
      expect(player(after, "p0").statementsUsed!.slice(0, 2)).toEqual(["starting_spore", "mush_ap_spent"]);
    }
  });

  it("tells only its user, keeps no trace, and stores nothing about which is true", () => {
    const after = mustApply(ship(), "p0", vision);
    const lines = after.log.filter((l) => l.key === "fungalVision" || l.key.startsWith("statement"));
    expect(lines).toHaveLength(3);
    for (const l of lines) {
      expect(l.visibleTo).toEqual(["p0"]);
      expect(Object.keys(l.params ?? {}).filter((k) => !["count", "day", "cycle", "action", "skill", "room", "other", "name"].includes(k))).toEqual([]);
    }
    expect(player(after, "p0").history).toEqual([]);
    for (const id of ["p1", "p2"]) expect(JSON.stringify(viewFor(after, id))).not.toMatch(/fungalVision|statement/);
    expect(JSON.stringify(viewFor(after, "p0"))).not.toMatch(/fungalVisionToday|statementsUsed|mushLedger|mushChat|mushActions|mushRooms|startingSpores|mushTogether/);
  });
});

describe("messages in Mush chat", () => {
  /** p1 is the only Mush; everyone can chat. */
  function chatShip(): GameState {
    const s = createGame(makeSeats(5), config, 3);
    s.players.forEach((p, i) => (p.role = i === 1 ? "mush" : "human"));
    return s;
  }

  it("counts what players send there in each cycle, not other channels nor the game's own lines, and leaves the old state alone", () => {
    const s = chatShip();
    let t = must(sendChat(s, "p1", MUSH_CHANNEL, "one"));
    t = must(sendChat(t, "p1", MUSH_CHANNEL, "two"));
    t = must(sendChat(t, "p1", "room-" + player(t, "p1").room as ChannelId, "aloud"));
    pushChat(t, MUSH_CHANNEL, { from: null, isBot: false, text: "", system: { key: "mushConverted", params: { name: "chun" } } });
    expect(t.mushChat).toEqual([{ cycle: 1, sent: 2 }]);
    expect(s.mushChat).toEqual([{ cycle: 1, sent: 0 }]);
    expect(nextCycle(nextCycle(t)).mushChat).toEqual([{ cycle: 1, sent: 2 }, { cycle: 2, sent: 0 }, { cycle: 3, sent: 0 }]);
  });

  it("names any finished cycle, today's and silent ones included, the recent more often, and never this one", () => {
    const seen: Record<string, number> = {};
    for (const l of draws(1500).flat()) if (l.key === "statementMushMessages") seen[`${l.params.day}.${l.params.cycle}`] = (seen[`${l.params.day}.${l.params.cycle}`] ?? 0) + 1;
    expect(Object.keys(seen).sort()).toEqual(["1.2", "4.1"]);
    expect(seen["1.2"]).toBeLessThan(seen["4.1"]!);
  });

  it("lets Fungal Vision work on day 1", () => {
    const s = chatShip();
    player(s, "p0").skills = ["sporacle"];
    const next = nextCycle(s);
    expect(offered(next, "p0")).toContainEqual(vision);
    expect(statements(mustApply(next, "p0", vision)).map((l) => l.key).sort()).toHaveLength(2);
  });
});

describe("Mush actions", () => {
  /** A ship whose Mush have only ever used `actions`, on day 1 of 2, the last one latest. */
  function acted(...actions: string[]): GameState {
    const s = ship();
    const counts = Object.fromEntries(actions.map((a) => [a, 1]));
    s.mushLedger = [{ day: 1, pulled: 0, used: 0, ap: 0, actions: counts, met: [] }];
    s.mushActions = { last: actions.at(-1) ?? null, totals: { ...counts } };
    return s;
  }

  it("names Mush-only actions a history keeps, the three iTrackie hacks as one", () => {
    const names = MUSH_ACTIONS;
    const flagged = Object.entries(ACTIONS).filter(([, def]) => def.mushOnly && def.recorded).map(([type]) => mushActionName(type));
    expect([...names].sort()).toEqual([...new Set(flagged)].sort());
    for (const hidden of ["become_ninja", "become_normal", "eject", "hide_symptoms", "show_symptoms", "sneaky_shower", "radio_piracy_room", "radio_piracy_item", "punch"]) expect(names).not.toContain(hidden);
  });

  it("never names the same action twice in one use, and half the time names one that was used", () => {
    const s = ship();
    for (const [a, b] of draws(1000)) if (a.params.action !== undefined) expect(b.params.action).not.toBe(a.params.action);
    const used = Array.from({ length: 1000 }, () => pickAction(s, MUSH_ACTIONS)!).filter((a) => a in TOTALS).length;
    expect(used).toBeGreaterThan(400);
    expect(used).toBeLessThan(600);
  });

  it("keeps one true and one false when only one action was ever used", () => {
    const s = acted("spike");
    const kinds = STATEMENTS.filter((x) => /^(recent_)?action/.test(x.id)).map((x) => x.id);
    for (const one of kinds)
      for (const two of kinds.filter((k) => k !== one))
        for (let i = 0; i < 20; i++) {
          player(s, "p0").statementsUsed = STATEMENTS.map((x) => x.id).filter((id) => id !== one && id !== two);
          const lines = drawStatements(s, player(s, "p0"));
          const truths = lines.map(({ key, params: { action, count } }) =>
            key === "statementRecentAction" || key === "statementActionUsed" ? action === "spike" : key === "statementActionNotUsed" ? action !== "spike" : count === (action === "spike" ? 1 : 0),
          );
          expect(truths.filter(Boolean)).toHaveLength(1);
          expect(lines[0].params.action).not.toBe(lines[1].params.action);
        }
  });

  it("is unavailable until something happened, and has no totals in an older game", () => {
    const available = (s: GameState) => STATEMENTS.filter((x) => /^(recent_)?action/.test(x.id) && x.available(s)).map((x) => x.id);
    expect(available(acted())).toEqual(["action_total"]);
    expect(available(acted("spike"))).toEqual(["recent_action", "action_used", "action_not_used", "action_total"]);
    const old = acted();
    old.mushActions.totals = null;
    expect(available(old)).toEqual([]);
  });

  it("records what a Mush does, not what is hidden or not Mush-only", () => {
    let s = createGame(makeSeats(5), config, 3);
    s.players.forEach((p, i) => (p.role = i === 1 ? "mush" : "human"));
    player(s, "p1").mushSkills = ["ninja"];
    s = mustApply(s, "p1", { type: "extract_spore" }, { type: "become_ninja" }, { type: "search" });
    expect(s.mushActions).toEqual({ last: "extract_spore", totals: { extract_spore: 1 } });
    expect(s.mushLedger[0]!.actions).toEqual({ extract_spore: 1 });
    recordMushAction(s, "radio_piracy_room", "BRIDGE");
    expect(s.mushActions.last).toBe("radio_piracy");
  });
});

describe("Mush skills", () => {
  const ids = ["skill_not_selected", "skill_selected"];
  const available = (s: GameState) => STATEMENTS.filter((x) => ids.includes(x.id) && x.available(s)).map((x) => x.id);
  /** What both types name over many tries, the true and false versions apart. */
  const named = (s: GameState, id: string, truthful: boolean) => new Set(Array.from({ length: 400 }, () => STATEMENTS.find((x) => x.id === id)!.make(s, player(s, "p0"), truthful)!.params.skill));

  it("names what living Mush have selected or not, only from the picker, and ignores the dead and humans", () => {
    const s = ship();
    player(s, "p1").mushSkills.push("infectious_agent"); // disabled
    Object.assign(player(s, "p2"), { role: "mush", alive: false, mushSkills: ["trapper"] });
    player(s, "p3").mushSkills = ["defacer"]; // human
    const held = new Set(["ninja", "sapper"]);
    const free = new Set(PICKABLE_MUSH_SKILLS.filter((x) => !held.has(x)));
    expect(named(s, "skill_selected", true)).toEqual(held);
    expect(named(s, "skill_selected", false)).toEqual(free);
    expect(named(s, "skill_not_selected", true)).toEqual(free);
    expect(named(s, "skill_not_selected", false)).toEqual(held);
  });

  it("needs a living Mush with a skill selected", () => {
    const s = ship();
    expect(available(s)).toEqual(ids);
    player(s, "p1").mushSkills = [];
    expect(available(s)).toEqual([]);
  });

  it("never names the same skill twice in one use, and keeps one true and one false with only one selected", () => {
    for (const mushSkills of [["ninja"], ["ninja", "sapper"]]) {
      const s = ship();
      player(s, "p1").mushSkills = mushSkills;
      for (let i = 0; i < 200; i++) {
        player(s, "p0").statementsUsed = STATEMENTS.map((x) => x.id).filter((id) => !ids.includes(id));
        const [a, b] = drawStatements(s, player(s, "p0"));
        expect(a.params.skill).not.toBe(b.params.skill);
        const truths = [a, b].map((l) => mushSkills.includes(l.params.skill as string) === (l.key === "statementSkillSelected"));
        expect(truths.filter(Boolean)).toHaveLength(1);
      }
    }
  });
});

describe("Mush by room", () => {
  const ids = ["room_actions", "room_entries"];
  const available = (s: GameState) => STATEMENTS.filter((x) => ids.includes(x.id) && x.available(s)).map((x) => x.id);

  it("compares two of the Daedalus's rooms, never tied, the busier first only if true", () => {
    const s = ship();
    Object.assign(s.mushRooms.actions!, { [s.config.expedition.craft]: 9 });
    for (const [id, counts] of [["room_actions", ROOM_ACTIONS], ["room_entries", ROOM_ENTRIES]] as const)
      for (const truthful of [true, false])
        for (let i = 0; i < 300; i++) {
          const { room, other } = STATEMENTS.find((x) => x.id === id)!.make(s, player(s, "p0"), truthful)!.params as { room: string; other: string };
          expect(daedalusRooms(s)).toEqual(expect.arrayContaining([room, other]));
          const [a, b] = [counts[room] ?? 0, counts[other] ?? 0];
          expect(truthful ? a > b : a < b).toBe(true);
        }
  });

  it("needs two rooms that differ, and has nothing in an older game", () => {
    const s = ship();
    expect(available(s)).toEqual(ids);
    s.mushRooms = { actions: {}, entries: {} };
    expect(available(s)).toEqual([]);
    s.mushRooms = { actions: null, entries: null };
    expect(available(s)).toEqual([]);
  });

  it("counts a Mush's entries through doors, thrown out included, and actions where they are done, not a human's", () => {
    let s = createGame(makeSeats(5), noCharacterModifiers(config), 3);
    s.players.forEach((p, i) => (p.role = i === 1 ? "mush" : "human"));
    const from = player(s, "p1").room;
    const door = offered(s, "p1").find((a) => a.type === "move") as { type: "move"; to: string };
    s = mustApply(s, "p1", { type: "extract_spore" }, door, { type: "extract_spore" });
    s = mustApply(s, "p0", door);
    expect(s.mushRooms).toEqual({ actions: { [from]: 1, [door.to]: 1 }, entries: { [door.to]: 1 } });
    player(s, "p0").skills = ["wrestler"];
    player(s, "p0").ap = 50;
    const thrown = mustApply(s, "p0", { type: "throw_out", target: "p1", to: from });
    expect(player(thrown, "p1").room).toBe(from);
    expect(thrown.mushRooms.entries).toEqual({ [door.to]: 1, [from]: 1 });
    // Wheeled in, or by any other door arrival; not by a ship landing.
    arrive(s, player(s, "p1"), from, door.to);
    board(s, player(s, "p1"), door.to);
    expect(s.mushRooms.entries).toEqual({ [door.to]: 1, [from]: 1 });
  });
});

describe("who is Mush", () => {
  const statement = (id: string) => STATEMENTS.find((x) => x.id === id)!;
  /** What `asker` may be told over many tries, as player ids or the number. */
  const told = (s: GameState, id: string, asker: string, truthful: boolean) => {
    const seen = Array.from({ length: 400 }, () => {
      const { params } = statement(id).make(s, player(s, asker), truthful)!;
      if (params.count !== undefined) return String(params.count);
      return s.players.find((p) => p.character === params.name)!.id;
    });
    return [...new Set(seen)].sort();
  };

  it("counts the living Mush, a false number never more than the asker could believe", () => {
    const s = ship();
    Object.assign(player(s, "p2"), { role: "mush", alive: false });
    expect(told(s, "mush_alive", "p0", true)).toEqual(["1"]);
    expect(told(s, "mush_alive", "p0", false)).toEqual(["0", "2", "3"]);
    player(s, "p3").alive = false; // p0 (human), p1 (Mush) and p4 left
    expect(told(s, "mush_alive", "p0", false)).toEqual(["0", "2"]);
    expect(told(s, "mush_alive", "p1", false)).toEqual(["0", "2", "3"]);
  });

  it("says whether the living Mush's AP together is even or odd, and needs a living Mush", () => {
    const s = ship();
    const said = (truthful: boolean) => statement("mush_ap_parity").make(s, player(s, "p0"), truthful)!.key;
    Object.assign(player(s, "p2"), { role: "mush", ap: 4 });
    Object.assign(player(s, "p3"), { role: "mush", alive: false, ap: 1 });
    player(s, "p0").ap = 1; // human
    player(s, "p1").ap = 3;
    expect([said(true), said(false)]).toEqual(["statementMushApOdd", "statementMushApEven"]);
    player(s, "p2").ap = 5;
    expect([said(true), said(false)]).toEqual(["statementMushApEven", "statementMushApOdd"]);
    player(s, "p1").alive = player(s, "p2").alive = false;
    expect(statement("mush_ap_parity").available(s)).toBe(false);
  });

  it("names who had a starting spore, and falsely anyone else who could have, dead or Mush included", () => {
    const s = ship();
    player(s, "p3").alive = false;
    for (const p of s.players) p.modifiers = p.id === "p4" ? ["immunity"] : [];
    expect(told(s, "starting_spore", "p0", true)).toEqual(["p2"]);
    expect(told(s, "starting_spore", "p0", false)).toEqual(["p0", "p1", "p3"]);
    for (const none of [[], null]) {
      s.startingSpores = none;
      expect(statement("starting_spore").available(s)).toBe(false);
    }
  });

  it("keeps who was contaminated when the Mush were chosen, whatever happens to them after", () => {
    const s = createGame(makeSeats(5), { ...config, infection: { ...config.infection, startingContaminated: 2 } }, 3);
    expect([...s.startingSpores!].sort()).toEqual(Object.keys(s.contamination).sort());
    expect(s.startingSpores).toHaveLength(2);
    const none = createGame(makeSeats(5), config, 3);
    contaminateAtSelection(none, { rng: 1 });
    expect(none.startingSpores).toEqual([]);
  });
});

describe("who shares a room as a cycle ends", () => {
  /** Everyone apart, p1 and p2 Mush, on the first cycle of day 1. */
  function apart(): GameState {
    const s = createGame(makeSeats(5), noCharacterModifiers(config), 3);
    const rooms = daedalusRooms(s);
    s.players.forEach((p, i) => Object.assign(p, { role: i === 1 || i === 2 ? "mush" : "human", room: rooms[i] }));
    return s;
  }
  const together = (s: GameState, ...ids: string[]) => {
    for (const id of ids) player(s, id).room = player(s, ids[0]!).room;
    return s;
  };

  it("counts each human once a day, living with a living Mush, on the day the cycle ends", () => {
    let s = nextCycle(together(apart(), "p1", "p0"));
    expect(s.mushLedger[0]!.met).toEqual(["p0"]);
    s = nextCycle(together(s, "p1", "p0", "p3"));
    expect(s.mushLedger[0]!.met).toEqual(["p0", "p3"]);
    s.cycle = config.cyclesPerDay; // the last cycle of day 1
    s = nextCycle(together(s, "p1", "p4"));
    expect(s.mushLedger.map((d) => [d.day, d.met])).toEqual([[1, ["p0", "p3", "p4"]], [2, []]]);

    const dead = together(apart(), "p1", "p0");
    player(dead, "p1").alive = false;
    expect(nextCycle(dead).mushLedger[0]!.met).toEqual([]);
  });

  it("counts a cycle once however many Mush share rooms, and none apart or dead", () => {
    const s = apart();
    expect(s.mushTogether).toBe(0);
    expect(nextCycle(s).mushTogether).toBe(0);
    for (const id of ["p3", "p4"]) player(s, id).role = "mush";
    together(together(s, "p1", "p2"), "p3", "p4");
    expect(nextCycle(s).mushTogether).toBe(1);
    expect(nextCycle(nextCycle(s)).mushTogether).toBe(2);
    player(s, "p2").alive = player(s, "p4").alive = false;
    expect(nextCycle(s).mushTogether).toBe(0);
  });

  it("leaves out patrol ships and the Icarus", () => {
    const s = apart();
    for (const id of ["p0", "p1", "p2"]) player(s, id).room = s.config.expedition.craft;
    const next = nextCycle(s);
    expect([next.mushLedger[0]!.met, next.mushTogether]).toEqual([[], 0]);
  });

  it("states neither before a day or a cycle has ended, nor the total in an older game, and keeps false numbers possible", () => {
    const statement = (id: string) => STATEMENTS.find((x) => x.id === id)!;
    const s = apart();
    for (const id of ["humans_met", "mush_together"]) expect(statement(id).available(s)).toBe(false);
    expect(statement("mush_together").available(nextCycle(s))).toBe(true);
    const old = ship();
    old.mushTogether = null;
    expect(statement("mush_together").available(old)).toBe(false);
    const t = ship();
    const counts = (id: string) => [...new Set(Array.from({ length: 400 }, () => statement(id).make(t, player(t, "p0"), false)!.params.count as number))].sort();
    expect(counts("mush_together")).toEqual([0, 2]); // two cycles counted as ended
    t.mushLedger = [{ ...DAYS[0]!, met: ["p0", "p2"] }];
    expect(counts("humans_met")).toEqual([0, 1, 3, 4]);
  });
});

describe("false numbers", () => {
  it("are near the real one, never it, never negative, and within the limit unless the real one is past it", () => {
    const holder = { rng: 1 };
    const rolls = (real: number, limit?: number) => [...new Set(Array.from({ length: 300 }, () => falseNumber(holder, real, 3, limit)))].sort((a, b) => a - b);
    expect(rolls(0)).toEqual([1, 2, 3]);
    expect(rolls(5)).toEqual([2, 3, 4, 6, 7, 8]);
    expect(rolls(4, 4)).toEqual([1, 2, 3]);
    expect(rolls(1, 2)).toEqual([0, 2]);
    expect(rolls(5, 4)).toEqual([2, 3, 4, 6]);
    expect(rolls(0, 0)).toEqual([1]);
  });
});

describe("the Mush's daily record", () => {
  const today = (s: GameState) => s.mushLedger.at(-1);

  it("counts spores pulled and used, and AP paid for Mush-only actions, not a Mush's other AP", () => {
    let s = createGame(makeSeats(5), config, 3);
    s.players.forEach((p, i) => (p.role = i === 1 ? "mush" : "human"));
    for (const p of s.players) p.room = "LABORATORY";
    const extract: Action = { type: "extract_spore" };
    s = mustApply(s, "p1", extract, extract, { type: "spike", target: "p2" }); // the first extraction is free
    expect(today(s)).toEqual({ day: 1, pulled: 2, used: 1, ap: config.spores.cost.ap + config.spike.cost.ap, actions: { extract_spore: 2, spike: 1 }, met: [] });
    const before = player(s, "p1").ap;
    s = mustApply(s, "p1", { type: "search" });
    expect(player(s, "p1").ap).toBeLessThan(before);
    expect(today(s)!.ap).toBe(config.spores.cost.ap + config.spike.cost.ap);
    s = nextDay(s);
    expect(s.mushLedger.map((d) => d.day)).toEqual([1, 2]);
    expect(today(s)).toEqual({ day: 2, pulled: 0, used: 0, ap: 0, actions: {}, met: [] });
  });

  it("skips days spent in pre-selection, but counts the one it ends on", () => {
    const small = { ...DEFAULT_CONFIG.preselection, seats: 6, endsOn: { day: 3, cycle: 4 }, inactiveKickFrom: { day: 9, cycle: 1 }, mushCount: 1, twoMushAbove: 8, minPlayers: 2 } as NonNullable<typeof DEFAULT_CONFIG.preselection>;
    let s = createGame([], noAlternates({ ...config, preselection: small }), 3);
    for (const seat of makeSeats(3)) s = must(joinShip(s, seat));
    s = nextDay(s);
    expect(s.preselection).toBe(true);
    expect(s.mushLedger).toEqual([]);
    expect(s.mushChat).toEqual([]);
    for (const seat of makeSeats(6).slice(3)) s = must(joinShip(s, seat)); // full: the Mush are chosen on day 2
    expect(s.preselection).toBe(false);
    expect(s.cycle).toBeLessThan(preselectionDeadline(s, small));
    expect(s.mushLedger.map((d) => d.day)).toEqual([2]);
    expect(s.mushChat).toEqual([{ cycle: s.cycle, sent: 0 }]);
    expect(nextDay(s).mushLedger.map((d) => d.day)).toEqual([2, 3]);
  });

  it("knows which actions are Mush-only", () => {
    const mushOnly = Object.entries(ACTIONS).filter(([, def]) => def.mushOnly).map(([type]) => type).sort();
    expect(mushOnly).toEqual(["become_ninja", "become_normal", "body_transfer", "consume_spore", "contaminate", "delog", "demoralize", "eject", "enter_nimble", "exit_nimble", "extract_spore", "fungal_cuisine", "give_disease", "green_jelly", "grow_fairy_ring", "hide_symptoms", "ignite", "mass_mouldering", "mush_caress", "neron_depress", "nightmare", "radio_piracy", "radio_piracy_item", "radio_piracy_room", "reset_skills", "sabotage", "sabotage_door", "sabotage_expedition", "show_symptoms", "sneaky_shower", "spike", "spoil_research", "tap_fairy_ring", "trap_room"]);
  });
});
