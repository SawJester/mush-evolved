import { addSignal, CHAT_PAGE, DEFAULT_CONFIG, ITRACKIE_ITEM, SHIP_ROOMS, applyAction, applyInput, breakDoor, doorId, doorRooms, legalIn, pushChat, newCycle, shortestPath, startGame, viewFor, type Action, type CharacterId, type GameState, type PlayerView, type ProjectId, rebelCalls } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import { GOAL_MAX_ACTIONS, GoalBot } from "../src/bots.ts";
import { astro, chooseDestination, judgePlanet } from "../src/bots/goals/astro.ts";
import { CANCEL_HOLD_LINE, HOLD_JUMP_LINE, JUMP_NOW_LINE, crewAboard, formatPlanetShare, holdStartCycle, isHoldingJump, isJumpDue, newJumpMemory, parseJumpHold, parsePlanetShare } from "../src/bots/planetShare.ts";
import { canAfford, goTo, roomsWith, travelAp } from "../src/bots/goals/blocks.ts";
import { commsOfficer } from "../src/bots/goals/commsOfficer.ts";
import { contactSol } from "../src/bots/goals/contactSol.ts";
import { expeditionLaunch } from "../src/bots/goals/expeditionLaunch.ts";
import { EXPEDITION_CHANNEL_NAME, expeditionPlan } from "../src/bots/goals/expeditionPlan.ts";
import { ICARUS_BOARD_WAIT_CYCLES, expeditionPrep, isFitForExpedition, isPriorityExpeditionClaimant, requiredExpeditionGear } from "../src/bots/goals/expeditionPrep.ts";
import { activeSharedPlanet } from "../src/bots/planetShare.ts";
import { SOLO_GOALS } from "../src/bots/goals/index.ts";
import { ISOLATE_ROOM, isolate } from "../src/bots/goals/isolate.ts";
import { leaveIcarus } from "../src/bots/goals/leaveIcarus.ts";
import { repairDoor } from "../src/bots/goals/repairDoor.ts";
import { repairHull } from "../src/bots/goals/repairHull.ts";
import { LEAVE_SHRINK_BEDS_MORALE, observeBeds, rest } from "../src/bots/goals/rest.ts";
import { SELF_CARE_MORALE, SELF_CARE_UNTIL, selfCare } from "../src/bots/goals/selfCare.ts";
import { research } from "../src/bots/goals/research.ts";
import { BOT_PROJECT_ORDER, pickProject, project, projectOptions } from "../src/bots/goals/project.ts";
import { SHRINK_DESK_WORK_WITHIN } from "../src/bots/goals/work.ts";
import { onlyAsteroids, shotOrder } from "../src/bots/goals/hunterTargets.ts";
import { patrolShootHunters } from "../src/bots/goals/patrolShootHunters.ts";
import { crewShootHunters, shootHunters } from "../src/bots/goals/shootHunters.ts";
import { shower } from "../src/bots/goals/shower.ts";
import { DORMS, shrinkDorm } from "../src/bots/goals/shrinkDorm.ts";
import { snoop } from "../src/bots/goals/snoop.ts";
import { BOT_EAT_AFTER_CYCLES, eat } from "../src/bots/goals/eat.ts";
import { COFFEE_DRINKER, COFFEE_DROP_ROOM, coffeeReflex, coffeeRun, deliverCoffee } from "../src/bots/goals/coffee.ts";
import { tendPlants } from "../src/bots/goals/tendPlants.ts";
import { sowHere } from "../src/bots/goals/sow.ts";
import { POT_STORAGES, setOutPots, storageCheckedKey } from "../src/bots/goals/setOutPots.ts";
import { FUEL_WAIT_CYCLES, HOLD_HUNTER_TRIGGER, HOLD_MAX_DAYS, JUMP_WAIT_CYCLES, combustionReading, jumpDueByChat, sharedDestination, targetJump, travel, turnsTo } from "../src/bots/goals/travel.ts";
import { helpGoal, helpTasks } from "../src/bots/goals/help.ts";
import type { BotMemory, GoalDef } from "../src/bots/goals/types.ts";
import { BOT_MEMORY_VERSION } from "../src/bots/memoryStore.ts";
import { formatFireLine, newFireMemory, observeFires, parseFireLine } from "../src/bots/fireShare.ts";
import { EXPEDITION_NO_ICARUS_LINE, formatExpeditionDone, newExpeditionEndMemory, observeExpeditionEnd } from "../src/bots/expeditionShare.ts";
import { COMFORTS_PER_REQUEST, MORALE_LOW_LINE, newMoraleMemory, observeMorale } from "../src/bots/moraleShare.ts";
import { comfort } from "../src/bots/goals/comfort.ts";
import { FIERY_SPEECH_AUDIENCE, fierySpeech } from "../src/bots/goals/fierySpeech.ts";
import { isMachineLine } from "../src/bots/machineLines.ts";
import { formatTankLine, newTankMemory, observeTanks, parseTankLine } from "../src/bots/tankShare.ts";
import { extinguish } from "../src/bots/goals/extinguish.ts";
import { repairOxygen } from "../src/bots/goals/repairOxygen.ts";
import { formatItemLine, newItemMemory, observeItems, parseItemLine, roomsHolding } from "../src/bots/itemShare.ts";
import { FUEL_LOADING_LINE, formatFuelNeed, formatFuelReport, newFuelMemory, observeFuel, parseFuelLine } from "../src/bots/fuelShare.ts";
import { askableRoom, bedTier, formatBedAsk, formatShrinkLine, knownShrinkRooms, newBedMemory, observeBedAsks, parseBedLine, parseShrinkLine, shouldYieldBed } from "../src/bots/bedShare.ts";
import { loadFuel } from "../src/bots/goals/loadFuel.ts";
import { chooseSkill } from "../src/bots/skillChoice.ts";
import { seats } from "../src/testing/fakes.ts";

// End cycle on, as on the dev server, so a bot with nothing to do ends its cycle instead of waiting for the clock.
const config = { ...DEFAULT_CONFIG, manualCycles: true, startBrokenEquipment: [], startBrokenDoors: 0, hunters: { ...DEFAULT_CONFIG.hunters, openingWave: 0 } };
const ICARUS_BAY = DEFAULT_CONFIG.expedition.room;
/** No random incidents (fires, breakdowns), so a test's outcome doesn't depend on the seed's rolls. */
const noIncidents = <C extends GameState["config"]>(cfg: C): C => ({ ...cfg, incidents: { ...cfg.incidents, rollPoints: Number.MAX_SAFE_INTEGER } });
/** No hunter waves, so the only hunters are the ones a test places. */
const noHunters = <C extends GameState["config"]>(cfg: C): C => ({ ...cfg, hunters: { ...cfg.hunters, waveChance: 0, openingWave: 0 } });
/** The game with the first spacesuit on the ship moved into `id`'s hands. */
function suited(game: GameState, id: string): GameState {
  const suit = game.items.find((i) => i.type === "space_suit")!;
  return { ...game, items: game.items.map((i) => (i === suit ? { ...i, at: { kind: "player" as const, id } } : i)) };
}
/** A new cycle that must succeed (summons from an earlier cycle no longer hold the launch). */
function newCycleOk(game: GameState): GameState {
  const next = newCycle(game);
  if (!next.ok) throw new Error("newCycle failed");
  return next.state;
}

/** A fresh game and a human seat in it (one seat is Mush). */
function setup(seed = 1, cfg: typeof config = config): { game: GameState; id: string } {
  const game = startGame({ seats: seats(0), config: cfg, seed, rulesVersion: "test" });
  return { game, id: game.players.find((p) => p.role === "human")!.id };
}

/** The game with one player's state changed. */
function edit(game: GameState, id: string, change: (p: GameState["players"][number]) => void): GameState {
  const next = structuredClone(game);
  change(next.players.find((p) => p.id === id)!);
  return next;
}

function plainEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => plainEqual(v, b[i]));
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const keysA = Object.keys(ra).filter((k) => ra[k] !== undefined);
  const keysB = Object.keys(rb).filter((k) => rb[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => Object.hasOwn(rb, k) && plainEqual(ra[k], rb[k]));
}

const isLegal = (view: PlayerView, action: Action) => legalIn(view).some((a) => plainEqual(a, action));

/**
 * Plays one bot for `turns` turns: each action it returns must be legal and is applied; `ready` or null starts a new
 * cycle. Returns the final state and every action taken.
 */
async function play(game: GameState, id: string, bot: GoalBot, turns: number, stop?: (game: GameState) => boolean): Promise<{ game: GameState; taken: Action[] }> {
  const taken: Action[] = [];
  for (let t = 0; t < turns; t++) {
    const me = game.players.find((p) => p.id === id)!;
    if (game.phase !== "playing" || !me.alive || stop?.(game)) break;
    const view = viewFor(game, id);
    const action = await bot.decideAction(view);
    const social = bot.takeSocial();
    if (social) {
      const r = applyInput(game, { ...social, by: id });
      expect(r.ok, JSON.stringify(social)).toBe(true);
      if (r.ok) game = r.state;
      continue;
    }
    if (action === null || action.type === "ready") {
      const next = newCycle(game);
      if (!next.ok) break;
      game = next.state;
      continue;
    }
    expect(isLegal(view, action), JSON.stringify(action)).toBe(true);
    const result = applyAction(game, id, action);
    expect(result.ok).toBe(true);
    if (result.ok) game = result.state;
    taken.push(action);
  }
  return { game, taken };
}

/**
 * Stands in for a helper answering the Commander's latest `Fuel: need <N>` (the fuel relay, Run A2c): fills the
 * chamber to N and posts the report from another living seat, as a Technician's `loadFuel` would.
 */
function answerFuel(game: GameState, commander: string): GameState {
  const need = [...game.chat].reverse().find((m) => m.channel === "global" && m.from === commander && m.text.startsWith("Fuel: need "));
  if (!need) throw new Error("no fuel request");
  const level = Number(need.text.slice("Fuel: need ".length));
  const helper = game.players.find((p) => p.id !== commander && p.alive)!.id;
  const r = applyInput({ ...game, ship: { ...game.ship, combustion: level } }, { type: "chat", channel: "global", text: formatFuelReport(level), by: helper });
  if (!r.ok) throw new Error("report refused");
  return r.state;
}

const roll0 = () => 0;
const memory = (scripted = true) => ({
  reserve: 2,
  scripted,
  language: "en" as const,
  ended: new Set<string>(),
  today: new Set<string>(),
  once: new Set<string>(),
  visited: new Set<string>(),
  shrinks: new Set<string>(),
  fullBeds: new Map(),
  beds: newBedMemory(),
  lastExpedition: null as "oxygen" | "fuel" | null,
  asteroidsOnly: null as number | null,
  items: newItemMemory(),
  fires: newFireMemory(),
  tanks: newTankMemory(),
  morale: newMoraleMemory(),
  expeditionEnd: newExpeditionEndMemory(),
  fuel: newFuelMemory(),
  combustion: null as number | null,
  holdSince: null as number | null,
  jump: newJumpMemory(),
  heading: null as GameState["navigation"]["heading"] | null,
  cancelHold: false,
  justJumped: false,
  failedReason: null as string | null,
  expeditionPrep: null,
  roll: roll0,
});

/** Plays one bot until it ends its cycle (or 60 turns), every action legal and applied. */
async function untilReady(game: GameState, id: string, bot: GoalBot): Promise<{ game: GameState; taken: Action[] }> {
  const taken: Action[] = [];
  for (let t = 0; t < 60; t++) {
    const view = viewFor(game, id);
    const action = await bot.decideAction(view);
    const social = bot.takeSocial();
    if (social) {
      const r = applyInput(game, { ...social, by: id });
      expect(r.ok, JSON.stringify(social)).toBe(true);
      if (r.ok) game = r.state;
      continue;
    }
    if (action === null || action.type === "ready") break;
    expect(isLegal(view, action), JSON.stringify(action)).toBe(true);
    const result = applyAction(game, id, action);
    expect(result.ok).toBe(true);
    if (result.ok) game = result.state;
    taken.push(action);
  }
  return { game, taken };
}

describe("chooseSkill", () => {
  const pick = (character: CharacterId, have: string[] = [], offered?: string[]) =>
    chooseSkill(character, offered ?? allOf(character).filter((s) => !have.includes(s)), have, roll0);
  const allOf = (character: CharacterId): string[] => {
    const lists: Partial<Record<CharacterId, string[]>> = {
      jinsu: ["leadership", "pilot", "cold_blood", "gunman", "logistics", "space_tactics"],
      paola: ["radio_expert", "logistics", "gunman", "biologist", "rebel", "gunner"],
      terrence: ["robotics", "engineer", "pilot", "gunman", "computer", "metaliciste"],
      frieda: ["astrophysician", "pilot", "survival", "computer", "radio_expert", "antic_perfume"],
      gioele: ["sturdy", "paranoid", "caffeinomaniac", "astrophysician", "panic", "juge"],
      kuanti: ["designer", "optimistic", "astrophysician", "engineer", "leadership", "politician"],
      ian: ["botanic", "biologist", "mycologist", "green_thumb", "fireman", "frugivore"],
    };
    return lists[character]!;
  };

  it("takes Logistics Expert first, then Pilot, then Shooter once a pilot", () => {
    expect(pick("jinsu")).toBe("logistics");
    expect(pick("jinsu", ["logistics"])).toBe("pilot");
    expect(pick("jinsu", ["logistics", "pilot"])).toBe("gunman");
  });

  it("never takes Shooter without Pilot, even at random", () => {
    expect(pick("paola")).toBe("logistics");
    expect(pick("paola", ["logistics"])).not.toBe("gunman");
    expect(chooseSkill("paola", ["gunman", "rebel"], ["logistics"], () => 0)).toBe("rebel");
    expect(chooseSkill("paola", ["gunman", "rebel"], ["logistics"], (n) => n - 1)).toBe("rebel");
  });

  it("only prefers Pilot for Frieda and Terrence, after their musts", () => {
    expect(pick("terrence")).toBe("engineer");
    expect(pick("terrence", ["engineer"])).toBe("metaliciste");
    expect(pick("terrence", ["engineer", "metaliciste"])).toBe("pilot");
    expect(pick("terrence", ["engineer", "metaliciste", "pilot"])).toBe("gunman");
    expect(pick("frieda")).toBe("astrophysician");
    expect(pick("frieda", ["astrophysician"])).toBe("computer");
    expect(pick("frieda", ["astrophysician", "computer"])).toBe("pilot");
  });

  it("keeps character-only skills to their characters", () => {
    // Astrophysicist: Frieda and Gioele (owner, 2026-11-18), not Kuan Ti.
    expect(pick("gioele")).toBe("astrophysician");
    expect(pick("gioele", ["astrophysician"])).toBe("caffeinomaniac");
    expect(pick("gioele", ["astrophysician", "caffeinomaniac"])).toBe("paranoid");
    expect(pick("kuanti")).toBe("leadership");
    expect(pick("kuanti", ["leadership"])).toBe("engineer");
    expect(pick("kuanti", ["leadership", "engineer"])).toBe("designer");
    expect(pick("ian")).toBe("botanic");
    expect(pick("ian", ["botanic"])).toBe("green_thumb");
  });

  it("falls back to a seeded random skill, and never a Mush skill", () => {
    expect(chooseSkill("stephen", ["cook", "sturdy"], [], () => 1)).toBe("sturdy");
    expect(chooseSkill("stephen", ["anonymous_mush_skill"], [], roll0)).toBeNull();
  });
});

describe("goal building blocks", () => {
  const { game, id } = setup();
  const view = viewFor(game, id);

  it("walks the shortest path one move at a time", () => {
    const far = roomsWith(view, ["PILGRED"])[0]!;
    const step = goTo(view, far);
    expect(step?.kind).toBe("act");
    expect(goTo(view, view.you.room)).toBeNull();
  });

  it("prices a walk in AP only once the MP runs out", () => {
    const room = roomsWith(view, ["PILGRED"])[0]!;
    const noMp = { ...view, you: { ...view.you, mp: 0 } };
    expect(travelAp(view, view.you.room)).toBe(0);
    expect(travelAp(noMp, room)).toBeGreaterThan(0);
    expect(canAfford(noMp, room, 0, noMp.you.ap, memory())).toBe(false);
  });
});

describe("GoalBot", () => {
  it("only ever returns legal actions, for every character, over many cycles", async () => {
    for (let seed = 1; seed <= 2; seed++) {
      let { game, id } = setup(seed);
      for (const character of ["jinsu", "frieda", "ian", "raluca"] as CharacterId[]) {
        game = edit(game, id, (p) => (p.character = character));
        await play(game, id, new GoalBot(seed), 150);
      }
    }
    // Two seeds: four took about 6s alone and 13s under the full suite. Still past the 5s default under load.
  }, 60_000);

  it("picks its skills first, in the owner's order", async () => {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.character = "jinsu";
      p.skills = [];
    });
    const { taken } = await play(game, id, new GoalBot(1), 3);
    expect(taken).toEqual([
      { type: "pick_skill", skill: "logistics" },
      { type: "pick_skill", skill: "pilot" },
      { type: "pick_skill", skill: "gunman" },
    ]);
  });

  it("researches down to the 2 AP reserve, then stops", async () => {
    const { game: start, id } = setup();
    const lab = roomsWith(viewFor(start, id), ["RESEARCH_LAB"])[0]!;
    const game = edit(start, id, (p) => {
      p.room = lab;
      p.ap = 5;
      p.resources.comp = 0;
      p.statuses = p.statuses.filter((s) => s !== "dirty");
    });
    const bot = new GoalBot(1, 2, [research]);
    const view = viewFor(game, id);
    const first = await bot.decideAction(view);
    expect(first?.type).toBe("research");
    const after = applyAction(game, id, first!);
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    const me = after.state.players.find((p) => p.id === id)!;
    // 5 - 2 = 3 left; another round would leave 1, under the reserve.
    expect(me.ap).toBe(3);
    expect(await bot.decideAction(viewFor(after.state, id))).toEqual({ type: "ready" });
  });

  it("walks to a bed, lies down, and stays down across cycles until its AP is full", async () => {
    const { game: start, id } = setup();
    let game = edit(start, id, (p) => (p.ap = 1));
    const bot = new GoalBot(1, 2, [rest]);
    let lay = false;
    for (let t = 0; t < 30 && !lay; t++) {
      const action = await bot.decideAction(viewFor(game, id));
      expect(action).not.toBeNull();
      const r = applyAction(game, id, action!);
      expect(r.ok).toBe(true);
      if (r.ok) game = r.state;
      lay = action!.type === "lie_down";
    }
    expect(lay).toBe(true);
    expect(bot.current).toMatch(/^rest:/);
    expect(await bot.decideAction(viewFor(game, id))).toEqual({ type: "ready" });
    const next = newCycle(game);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(await bot.decideAction(viewFor(next.state, id))).toEqual({ type: "ready" });
    expect(bot.current).toMatch(/^rest:/);
    expect(next.state.players.find((p) => p.id === id)!.lyingIn).toBeDefined();
  });

  it("leaves PILGRED alone in single player, where the human is the Mush", () => {
    expect(SOLO_GOALS.map((g) => g.id)).not.toContain("repairPilgred");
  });

  it("patches the hull only below 50, and doesn't shower while it could", () => {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.statuses = [...p.statuses.filter((s) => s !== "dirty"), "dirty"];
      p.ap = 10;
    });
    const view = viewFor(game, id);
    const memory = { reserve: 2, scripted: true, language: "en" as const, ended: new Set<string>(), today: new Set<string>(), visited: new Set<string>(), holdSince: null, jump: newJumpMemory(), roll: roll0 };
    const patch = { action: { type: "repair_hull" as const, item: "scrap" }, cost: { ap: 1, mp: 0 }, chance: 0.25, tags: [], lacks: [] };
    const withHull = (hull: number): PlayerView => ({ ...view, ship: { ...view.ship, hull }, actions: [...view.actions, patch] });
    expect(repairHull.options(withHull(50), memory)).toEqual([]);
    expect(shower.options(withHull(50), memory)).toHaveLength(1);
    expect(repairHull.options(withHull(49), memory)).toHaveLength(1);
    expect(shower.options(withHull(49), memory)).toEqual([]);
  });

  it("doesn't shower with skin inflammation, which hurts in the shower", () => {
    const { game: start, id } = setup();
    const dirty = (extra: string[]) =>
      edit(start, id, (p) => {
        p.statuses = [...p.statuses.filter((s) => s !== "dirty"), "dirty", ...extra];
        p.ap = 10;
      });
    const memory = { reserve: 2, scripted: true, language: "en" as const, ended: new Set<string>(), today: new Set<string>(), visited: new Set<string>(), holdSince: null, jump: newJumpMemory(), roll: roll0 };
    expect(shower.options(viewFor(dirty([]), id), memory)).toHaveLength(1);
    expect(shower.options(viewFor(dirty(["skin_inflammation_disease"]), id), memory)).toEqual([]);
  });

  it("can rest in the same bed again later in the cycle", async () => {
    const { game: start, id } = setup();
    const bed = roomsWith(viewFor(start, id), ["BED"])[0]!;
    const game = edit(start, id, (p) => {
      p.room = bed;
      p.ap = 3;
    });
    const bot = new GoalBot(1, 2, [rest]);
    const view = viewFor(game, id);
    expect((await bot.decideAction(view))?.type).toBe("lie_down");
    await bot.decideAction({ ...view, you: { ...view.you, ap: view.maxAp } });
    expect((await bot.decideAction(view))?.type).toBe("lie_down");
  });

  it("eats when hungry: food at hand, or a coffee from the dispenser", async () => {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.satiety = 0;
      p.satietyZeroSince = start.cycle - 100;
    });
    expect(viewFor(game, id).statuses).toContain("hungry");
    const { taken } = await play(game, id, new GoalBot(1, 2, SOLO_GOALS.filter((g) => g.id === "eat")), 25);
    expect(taken.some((a) => a.type === "consume")).toBe(true);
  });

  it("snoops once as a Scrapper in a storage room, and not elsewhere", async () => {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.skills = ["metaliciste"];
      p.room = "STORAGE_FRONT";
    });
    const { game: after, taken } = await play(game, id, new GoalBot(1, 2, [snoop]), 8);
    expect(taken).toEqual([{ type: "snoop" }]);
    const mine = (g: typeof game) => g.items.filter((i) => i.at.kind === "player" && i.at.id === id).length;
    expect(mine(after)).toBe(mine(game) + 1);
    const elsewhere = edit(start, id, (p) => {
      p.skills = ["metaliciste"];
      p.room = "LABORATORY";
    });
    expect(await new GoalBot(1, 2, [snoop]).decideAction(viewFor(elsewhere, id))).toEqual({ type: "ready" });
  });

  it("doesn't choose a failed goal again this cycle, and does next cycle", async () => {
    const { game, id } = setup();
    let tries = 0;
    const always: GoalDef = { id: "stuck", priority: 1, options: () => [{ id: "stuck", key: "stuck", label: "test", step: () => (tries++, { kind: "failed", reason: "test" }) }] };
    const bot = new GoalBot(1, 2, [always]);
    const view = viewFor(game, id);
    expect(await bot.decideAction(view)).toEqual({ type: "ready" });
    expect(await bot.decideAction(view)).toEqual({ type: "ready" });
    expect(tries).toBe(1);
    await bot.decideAction({ ...view, cycle: view.cycle + 1 });
    expect(tries).toBe(2);
  });

  it("never sends an action its view doesn't offer, and gives the goal up instead", async () => {
    const { game, id } = setup();
    const bogus: GoalDef = {
      id: "bogus",
      priority: 1,
      options: () => [{ id: "bogus", key: "bogus", label: "test", step: () => ({ kind: "act", action: { type: "move", to: "NOWHERE" } }) }],
    };
    const bot = new GoalBot(1, 2, [bogus]);
    expect(await bot.decideAction(viewFor(game, id))).toEqual({ type: "ready" });
  });

  it("gives a goal up after too many actions", async () => {
    const { game, id } = setup();
    const view = viewFor(game, id);
    const move = legalIn(view).find((a) => a.type === "move")!;
    const forever: GoalDef = { id: "forever", priority: 1, options: () => [{ id: "forever", key: "forever", label: "test", step: () => ({ kind: "act", action: move }) }] };
    const bot = new GoalBot(1, 2, [forever]);
    for (let i = 0; i < GOAL_MAX_ACTIONS; i++) expect(await bot.decideAction(view)).toEqual(move);
    expect(await bot.decideAction(view)).toEqual({ type: "ready" });
  });

  it("drops a goal the room refused, and chooses again", async () => {
    const { game, id } = setup();
    const view = viewFor(game, id);
    const move = legalIn(view).find((a) => a.type === "move")!;
    const once: GoalDef = { id: "once", priority: 1, options: () => [{ id: "once", key: "once", label: "test", step: () => ({ kind: "act", action: move }) }] };
    const bot = new GoalBot(1, 2, [once]);
    expect(await bot.decideAction(view)).toEqual(move);
    bot.refused();
    expect(await bot.decideAction(view)).toEqual({ type: "ready" });
  });

  it("thinks again when it loses HP, or a new cycle starts", async () => {
    const { game, id } = setup();
    const view = viewFor(game, id);
    const move = legalIn(view).find((a) => a.type === "move")!;
    let chosen = 0;
    const counting: GoalDef = {
      id: "count",
      priority: 1,
      options: () => [{ id: "count", key: `count:${++chosen}`, label: "test", step: () => ({ kind: "act", action: move }) }],
    };
    const bot = new GoalBot(1, 2, [counting]);
    await bot.decideAction(view);
    await bot.decideAction(view);
    expect(chosen).toBe(1);
    await bot.decideAction({ ...view, you: { ...view.you, hp: view.you.hp - 1 } });
    expect(chosen).toBe(2);
    await bot.decideAction({ ...view, cycle: view.cycle + 1, you: { ...view.you, hp: view.you.hp - 1 } });
    expect(chosen).toBe(3);
  });
});

describe("shootHunters", () => {
  /** A game where hunters attack: two weak and one strong, with a Gunner bot given plenty of AP. */
  function attacked(skill: "gunman" | "gunner" | null = "gunner"): { game: GameState; id: string } {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.ap = 10;
      p.mp = 12;
      p.skills = skill ? [skill] : [];
      p.resources.shoot = 0;
    });
    game.hunters.list = [
      { id: "h1", hp: 6, hitChance: 0, target: null, type: "hunter", countdown: null },
      { id: "h2", hp: 2, hitChance: 0, target: null, type: "hunter", countdown: null },
    ];
    return { game, id };
  }

  it("isn't offered while no hunter attacks, or without Shooter or Gunner", () => {
    const { game: start, id } = setup();
    expect(shootHunters.options(viewFor(edit(start, id, (p) => (p.skills = ["gunner"])), id), memory())).toEqual([]);
    const noSkill = attacked(null);
    expect(shootHunters.options(viewFor(noSkill.game, noSkill.id), memory())).toEqual([]);
    const shooter = attacked("gunman");
    expect(shootHunters.options(viewFor(shooter.game, shooter.id), memory())).toHaveLength(1);
    const gunner = attacked("gunner");
    expect(shootHunters.options(viewFor(gunner.game, gunner.id), memory())).toHaveLength(1);
  });

  it("has a bot with no shooting skill shoot too, after its own jobs and before research and projects", async () => {
    const noSkill = attacked(null);
    const view = viewFor(noSkill.game, noSkill.id);
    expect(crewShootHunters.options(view, memory()).map((g) => g.id)).toEqual(["crewShootHunters"]);
    // Not at 4 AP, not with no hunters, and never for a bot the skilled goal already covers.
    expect(crewShootHunters.options(viewFor(edit(noSkill.game, noSkill.id, (p) => (p.ap = 4)), noSkill.id), memory())).toEqual([]);
    const gunner = attacked("gunner");
    expect(crewShootHunters.options(viewFor(gunner.game, gunner.id), memory())).toEqual([]);
    // Nor for a Pilot, who saves its AP for a sortie.
    expect(crewShootHunters.options(viewFor(edit(noSkill.game, noSkill.id, (p) => (p.skills = ["pilot"])), noSkill.id), memory())).toEqual([]);
    const { game: quiet, id } = setup();
    expect(crewShootHunters.options(viewFor(edit(quiet, id, (p) => (p.ap = 10)), id), memory())).toEqual([]);
    const rank = (id: string): number => SOLO_GOALS.find((g) => g.id === id)!.priority;
    for (const job of ["commsOfficer", "tendPlants", "setOutPots", "contactSol", "astro", "travel"]) expect(rank(job)).toBeGreaterThan(rank("crewShootHunters"));
    for (const desk of ["research", "project"]) expect(rank("crewShootHunters")).toBeGreaterThan(rank(desk));
    for (const t of Object.values(noSkill.game.equipment).flat().filter((e) => e.type === "TURRET_COMMAND")) noSkill.game.turrets[t.id] = 20;
    const { taken } = await untilReady(noSkill.game, noSkill.id, new GoalBot(1, 2, [crewShootHunters, research, project]));
    expect(taken.some((a) => a.type === "turret_attack")).toBe(true);
    expect(taken.some((a) => a.type === "research" || a.type === "project")).toBe(false);
  });

  it("walks to the nearest turret and shoots the weakest hunter, spending all its AP, the reserve too", async () => {
    const { game: start, id } = attacked();
    for (const t of Object.values(start.equipment).flat().filter((e) => e.type === "TURRET_COMMAND")) start.turrets[t.id] = 20;
    start.hunters.list[0]!.hp = 99;
    start.hunters.list[1]!.hp = 99;
    start.hunters.list.push({ id: "h3", hp: 1, hitChance: 0, target: null, type: "hunter", countdown: null });
    const { game: end, taken } = await untilReady(start, id, new GoalBot(1, 2, [shootHunters]));
    const shots = taken.filter((a) => a.type === "turret_attack");
    expect(shots[0]).toMatchObject({ hunter: "h3" });
    expect(taken.slice(0, taken.indexOf(shots[0]!)).every((a) => a.type === "move")).toBe(true);
    expect(end.players.find((p) => p.id === id)!.ap).toBe(0);
  });

  it("is offered to a scripted bot only at 5 AP or more, to a model whenever it can afford a shot", () => {
    const { game: start, id } = attacked();
    const turretRoom = roomsWith(viewFor(start, id), ["TURRET_COMMAND"])[0]!;
    const game = edit(start, id, (p) => {
      p.room = turretRoom;
      p.ap = 4;
    });
    expect(shootHunters.options(viewFor(game, id), memory(true))).toEqual([]);
    expect(shootHunters.options(viewFor(game, id), memory(false))).toHaveLength(1);
    expect(shootHunters.options(viewFor(edit(game, id, (p) => (p.ap = 5)), id), memory(true))).toHaveLength(1);
  });

  it("gets a resting bot up when hunters attack and it has 5 AP, and leaves it in bed with 4", async () => {
    const { game: start, id } = setup();
    const bed = roomsWith(viewFor(start, id), ["BED"])[0]!;
    let game = edit(start, id, (p) => {
      p.room = bed;
      p.ap = 1;
      p.skills = ["gunner"];
    });
    const bot = new GoalBot(1, 2, [shootHunters, rest]);
    const lie = await bot.decideAction(viewFor(game, id));
    expect(lie?.type).toBe("lie_down");
    const r = applyAction(game, id, lie!);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    game = r.state;
    game.hunters.list = [{ id: "h1", hp: 6, hitChance: 0, target: null, type: "hunter", countdown: null }];
    let cycles = 0;
    const nextCycle = (ap: number): PlayerView => {
      const view = viewFor(edit(game, id, (p) => (p.ap = ap)), id);
      return { ...view, cycle: view.cycle + ++cycles };
    };
    expect(await bot.decideAction(nextCycle(4))).toEqual({ type: "ready" });
    expect(bot.current).toMatch(/^rest:/);
    expect((await bot.decideAction(nextCycle(5)))?.type).not.toBe("ready");
    expect(bot.current).toMatch(/^shootHunters:/);
  });

  it("fails at a turret room with no charges left, and the next turret room is offered", () => {
    const { game: start, id } = attacked();
    const turretRoom = roomsWith(viewFor(start, id), ["TURRET_COMMAND"])[0]!;
    const game = edit(start, id, (p) => {
      p.room = turretRoom;
    });
    for (const t of game.equipment[turretRoom]!.filter((e) => e.type === "TURRET_COMMAND")) game.turrets[t.id] = 0;
    const view = viewFor(game, id);
    const m = memory();
    const [goal] = shootHunters.options(view, m);
    expect(goal!.key).toBe(`shootHunters:${turretRoom}`);
    expect(goal!.step(view, m)).toEqual({ kind: "failed", reason: "no_charges" });
    m.ended.add(goal!.key);
    expect(shootHunters.options(view, m)[0]!.key).not.toBe(goal!.key);
  });
});

describe("patrolShootHunters", () => {
  const BAY = "SPACESHIP_BAY_A";
  /** A Pilot in bay A while two tough hunters attack. */
  function pilot(ap: number, room = BAY): { game: GameState; id: string } {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.room = room;
      p.ap = ap;
      p.mp = 12;
      if (!p.skills.includes("pilot")) p.skills.push("pilot");
      p.resources.shoot = 0;
    });
    game.hunters.list = [
      { id: "h1", hp: 99, hitChance: 0, target: null, type: "hunter", countdown: null },
      { id: "h2", hp: 99, hitChance: 0, target: null, type: "hunter", countdown: null },
    ];
    return { game, id };
  }

  it("is offered to a scripted Pilot at 9 AP, not at 8, and never to someone who can't fly", () => {
    expect(patrolShootHunters.options(viewFor(pilot(8).game, pilot(8).id), memory())).toEqual([]);
    const { game, id } = pilot(9);
    expect(patrolShootHunters.options(viewFor(game, id), memory())[0]!.key).toBe(`patrolShootHunters:${BAY}`);
    expect(patrolShootHunters.options(viewFor(edit(game, id, (p) => (p.skills = [])), id), memory())).toEqual([]);
    // A model may take off as soon as one sortie (takeoff, a shot, the landing) is paid for.
    expect(patrolShootHunters.options(viewFor(pilot(5).game, pilot(5).id), memory(false))).toHaveLength(1);
  });

  it("takes off, shoots until only the AP to land is left, and lands", async () => {
    const { game, id } = pilot(9);
    const { game: end, taken } = await untilReady(game, id, new GoalBot(1, 2, [patrolShootHunters]));
    // 9 AP: 2 to take off, 5 shots of 1, 2 to land.
    expect(taken.map((a) => a.type)).toEqual(["takeoff", ...Array(5).fill("patrol_attack"), "land"]);
    const me = end.players.find((p) => p.id === id)!;
    expect(me.room).toBe(BAY);
    expect(me.ap).toBe(0);
  });

  it("never takes out the Pasiphae", () => {
    const { game, id } = pilot(9, "SPACESHIP_BAY_AA");
    game.patrolShips["PATROL_SHIP_AA_0"]!.out = true;
    const view = viewFor(game, id);
    const [goal] = patrolShootHunters.options(view, memory());
    expect(goal!.step(view, memory())).toEqual({ kind: "failed", reason: "no_ship" });
  });

  it("aboard, is the only goal offered, and lands once the hunters are gone", async () => {
    const { game, id } = pilot(6, "PATROL_SHIP_A_0");
    game.patrolShips["PATROL_SHIP_A_0"]!.out = true;
    game.hunters.list = [];
    const bot = new GoalBot(1);
    expect(await bot.decideAction(viewFor(game, id))).toEqual({ type: "land", equipment: "PATROL_SHIP_A_0:PATROL_COMMAND" });
    expect(bot.current).toBe("patrolShootHunters:aboard");
  });

  it("shoots an Arack first, never an asteroid, and lands when only asteroids are left", async () => {
    const { game, id } = pilot(9, "PATROL_SHIP_A_0");
    game.patrolShips["PATROL_SHIP_A_0"]!.out = true;
    game.hunters.list = [
      { id: "h1", hp: 1, hitChance: 0, target: null, type: "asteroid", countdown: 3 },
      { id: "h2", hp: 2, hitChance: 0, target: null, type: "hunter", countdown: null },
      { id: "h3", hp: 6, hitChance: 0, target: null, type: "spider", countdown: null },
    ];
    expect(await new GoalBot(1).decideAction(viewFor(game, id))).toMatchObject({ type: "patrol_attack", hunter: "h3" });
    game.hunters.list = [game.hunters.list[0]!];
    expect(await new GoalBot(1).decideAction(viewFor(game, id))).toMatchObject({ type: "land" });
  });
});

describe("hunter targets", () => {
  const h = (id: string, type: "hunter" | "spider" | "asteroid", hp: number) => ({ id, type, hp, countdown: type === "asteroid" ? 3 : null });
  const shot = (hunter: string) => ({ action: { hunter } });

  it("orders Aracks first, then by hp, and drops asteroids and unseen hunters", () => {
    const list = [h("a", "asteroid", 1), h("b", "hunter", 2), h("c", "spider", 6), h("d", "hunter", 1)];
    expect(shotOrder([shot("a"), shot("b"), shot("c"), shot("d"), shot("x")], list).map((o) => o.action.hunter)).toEqual(["c", "d", "b"]);
  });

  it("remembers an asteroid-only sky while the public count stays the same", () => {
    const { game, id } = setup();
    const m = memory();
    const view = viewFor(game, id);
    const sky = (count: number, list: ReturnType<typeof h>[] | null) => ({ ...view, hunters: { ...view.hunters, count, list } });
    expect(onlyAsteroids(sky(2, [h("a", "asteroid", 20), h("b", "asteroid", 20)]), m)).toBe(true);
    expect(onlyAsteroids(sky(2, null), m)).toBe(true);
    expect(onlyAsteroids(sky(3, null), m)).toBe(false);
    expect(onlyAsteroids(sky(2, [h("a", "asteroid", 20), h("b", "hunter", 6)]), m)).toBe(false);
    expect(onlyAsteroids(sky(2, null), m)).toBe(false);
  });

  it("keeps a Gunner away from the turrets once it has seen only asteroids there", () => {
    const { game: start, id } = setup();
    const turretRoom = roomsWith(viewFor(start, id), ["TURRET_COMMAND"])[0]!;
    const game = edit(start, id, (p) => {
      p.room = turretRoom;
      p.ap = 10;
      p.skills = ["gunner"];
    });
    game.hunters.list = [{ id: "h1", hp: 20, hitChance: 0, target: null, type: "asteroid", countdown: 3 }];
    const m = memory();
    expect(shootHunters.options(viewFor(game, id), m)).toEqual([]);
    const away = edit(game, id, (p) => (p.room = start.players.find((q) => q.id === id)!.room));
    expect(shootHunters.options(viewFor(away, id), m)).toEqual([]);
  });
});

describe("eat", () => {
  /** A human with satiety at 0 for `cycles` cycles and plenty of AP. */
  const starving = (cycles: number, ap = 10) => {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.satiety = 0;
      p.satietyZeroSince = start.cycle - cycles;
      p.ap = ap;
    });
    return { game, id };
  };

  it(`goes for food after ${BOT_EAT_AFTER_CYCLES} cycles at 0 satiety, not before`, () => {
    const early = starving(BOT_EAT_AFTER_CYCLES - 1);
    expect(eat.options(viewFor(early.game, early.id), memory())).toEqual([]);
    const due = starving(BOT_EAT_AFTER_CYCLES);
    expect(viewFor(due.game, due.id).statuses).not.toContain("hungry");
    expect(eat.options(viewFor(due.game, due.id), memory())).toHaveLength(1);
  });

  it("walks to the refectory, cooks a ration, and eats it", async () => {
    const { game, id } = starving(BOT_EAT_AFTER_CYCLES);
    const { taken } = await play(game, id, new GoalBot(1, 2, [eat]), 30);
    const cook = taken.findIndex((a) => a.type === "cook");
    expect(cook).toBeGreaterThanOrEqual(0);
    expect(taken[cook + 1]).toEqual({ type: "consume", item: (taken[cook] as { item: string }).item });
  });

  it("eats a ration raw when cooking would dip into the AP reserve", async () => {
    const { game: start, id } = starving(BOT_EAT_AFTER_CYCLES, 2);
    const game = edit(start, id, (p) => (p.room = "REFECTORY"));
    game.items = game.items.filter((i) => i.at.kind !== "room" || i.at.id !== "REFECTORY" || i.type === "uncooked_ration");
    const bot = new GoalBot(1, 2, [eat]);
    expect((await bot.decideAction(viewFor(game, id)))?.type).toBe("consume");
  });

  it("tries the garden once the refectory has failed", () => {
    const { game, id } = starving(BOT_EAT_AFTER_CYCLES);
    const view = viewFor(game, id);
    const m = memory();
    for (const room of roomsWith(view, ["KITCHEN", "COFFEE_DISPENSER"])) m.ended.add(`eat:${room}`);
    expect(eat.options(view, m).map((g) => g.key)).toEqual([`eat:${view.config.gardenRoom}`]);
  });

  it("eats a banana it finds in the garden", async () => {
    const { game: start, id } = starving(BOT_EAT_AFTER_CYCLES);
    const game = edit(start, id, (p) => (p.room = start.config.botany.gardenRoom));
    game.items = game.items.filter((i) => !(i.type === "tree_pot" && !i.plant));
    game.items.push({ id: "test-banana", type: "fruit_banana", at: { kind: "room", id: game.config.botany.gardenRoom } });
    expect(await new GoalBot(1, 2, [eat]).decideAction(viewFor(game, id))).toEqual({ type: "consume", item: "test-banana" });
  });

  it("leaves a banana for sowing while an empty pot is in the garden, unless Hungry", async () => {
    const { game: start, id } = starving(BOT_EAT_AFTER_CYCLES);
    const game = edit(start, id, (p) => (p.room = start.config.botany.gardenRoom));
    game.items.push({ id: "test-banana", type: "fruit_banana", at: { kind: "room", id: game.config.botany.gardenRoom } });
    expect(await new GoalBot(1, 2, [eat, sowHere]).decideAction(viewFor(game, id))).toMatchObject({ type: "sow", item: "test-banana" });
    const hungry = edit(game, id, (p) => p.statuses.push("hungry" as never));
    expect(await new GoalBot(1, 2, [eat, sowHere]).decideAction(viewFor(hungry, id))).toEqual({ type: "consume", item: "test-banana" });
  });
});

describe("the coffee relay (owner, 2026-11-18)", () => {
  const coffeeGoals = [deliverCoffee, coffeeRun];
  /** The ship with no coffee lying about, Gioele's id, and another crewmate's, both with AP to spare. */
  function ship() {
    const { game: start } = setup(1, noIncidents(config));
    let game = start;
    const gioele = game.players.find((p) => p.character === COFFEE_DRINKER)!.id;
    const crew = game.players.find((p) => p.character !== COFFEE_DRINKER && p.alive && p.role === "human")!.id;
    for (const id of [gioele, crew]) game = edit(game, id, (p) => ((p.ap = 6), (p.satiety = 0)));
    game.items = game.items.filter((i) => i.type !== "coffee");
    return { game, gioele, crew };
  }
  const coffeeLine = (game: GameState, room: string): GameState => {
    const next = structuredClone(game);
    pushChat(next, "global", { from: null, isBot: true, text: formatItemLine({ type: "coffee", room, present: true }) });
    return next;
  };

  it("a crewmate in the refectory pulls the coffee in passing and leaves it in the Center Corridor", async () => {
    const { game: start, crew } = ship();
    const game = edit(start, crew, (p) => (p.room = "REFECTORY"));
    const { game: after, taken } = await play(game, crew, new GoalBot(1, 2, coffeeGoals), 30);
    expect(taken[0]?.type).toBe("dispense");
    expect(taken.map((a) => a.type)).toContain("drop");
    expect(after.items.find((i) => i.type === "coffee")?.at).toEqual({ kind: "room", id: COFFEE_DROP_ROOM });
    expect(after.chat.some((m) => m.text === formatItemLine({ type: "coffee", room: COFFEE_DROP_ROOM, present: true }))).toBe(true);
  });

  it("nobody pulls it for a dead Gioele, and other bots leave coffee alone while he lives", async () => {
    const { game: start, gioele, crew } = ship();
    const here = edit(start, crew, (p) => (p.room = "REFECTORY"));
    expect(coffeeReflex(viewFor(edit(here, gioele, (p) => (p.alive = false)), crew), memory())).toBeNull();
    // Hungry, in the Center Corridor with a coffee and nothing else to eat: it walks off instead of drinking it.
    const hungry = edit(start, crew, (p) => ((p.room = COFFEE_DROP_ROOM), (p.satietyZeroSince = start.cycle - BOT_EAT_AFTER_CYCLES)));
    hungry.items.push({ id: "test-coffee", type: "coffee", at: { kind: "room", id: COFFEE_DROP_ROOM } });
    expect(await new GoalBot(1, 2, [eat]).decideAction(viewFor(hungry, crew))).not.toEqual({ type: "consume", item: "test-coffee" });
  });

  it("Gioele drinks a coffee reported today when he passes through, but not an unreported one", async () => {
    const { game: start, gioele } = ship();
    const game = edit(start, gioele, (p) => (p.room = COFFEE_DROP_ROOM));
    game.items.push({ id: "test-coffee", type: "coffee", at: { kind: "room", id: COFFEE_DROP_ROOM } });
    expect(coffeeReflex(viewFor(game, gioele), memory())).toBeNull();
    const m = memory();
    expect(coffeeReflex(viewFor(coffeeLine(game, COFFEE_DROP_ROOM), gioele), m)).toEqual({ type: "consume", item: "test-coffee" });
    expect(m.today.has("coffee:drunk")).toBe(true);
  });

  it("in the last cycle of the day Gioele pulls the machine's coffee himself if nobody reported one, and drinks it", async () => {
    const { game: start, gioele } = ship();
    const early = viewFor(start, gioele);
    expect(coffeeRun.options(early, memory())).toEqual([]);
    const late = structuredClone(start);
    late.cycle += late.config.cyclesPerDay - early.cycleOfDay;
    const options = coffeeRun.options(viewFor(late, gioele), memory());
    expect(options.map((g) => g.key)).toEqual(["coffeeRun:REFECTORY"]);
    const { taken } = await play(late, gioele, new GoalBot(1, 2, coffeeGoals), 30);
    const pull = taken.findIndex((a) => a.type === "dispense");
    expect(pull).toBeGreaterThanOrEqual(0);
    expect(taken[pull + 1]?.type).toBe("consume");
    // A coffee reported today is where he goes instead.
    expect(coffeeRun.options(viewFor(coffeeLine(late, COFFEE_DROP_ROOM), gioele), memory()).map((g) => g.key)).toEqual([`coffeeRun:${COFFEE_DROP_ROOM}`]);
  });
});

/** Plays one bot until it ends its cycle (no new cycle, so no fresh plant sickness or thirst). */
async function oneCycle(game: GameState, id: string, bot: GoalBot): Promise<{ game: GameState; taken: Action[] }> {
  const taken: Action[] = [];
  for (let t = 0; t < 40; t++) {
    const action = await bot.decideAction(viewFor(game, id));
    // A message that isn't an action (an item line, itemShare.ts) is sent as the room sends it; that turn has no action.
    const social = bot.takeSocial();
    if (social) {
      const said = applyInput(game, { ...social, by: id });
      expect(said.ok, JSON.stringify(social)).toBe(true);
      if (said.ok) game = said.state;
      continue;
    }
    if (!action || action.type === "ready") break;
    const r = applyAction(game, id, action);
    expect(r.ok, JSON.stringify(action)).toBe(true);
    if (r.ok) game = r.state;
    taken.push(action);
  }
  return { game, taken };
}

describe("tendPlants", () => {
  /** A bot with the given skills, plenty of AP, no garden points, and every garden plant thirsty. */
  const gardener = (skills: string[]) => {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.skills = skills as typeof p.skills;
      p.ap = 10;
      p.resources.garden = 0;
    });
    for (const pot of game.items) if (pot.plant) pot.plant.thirst = 1;
    return { game, id };
  };

  it("is only for the Botanist role", () => {
    const other = gardener(["pilot"]);
    expect(tendPlants.options(viewFor(other.game, other.id), memory())).toEqual([]);
    for (const skill of ["botanic", "skilful"]) {
      const g = gardener([skill]);
      expect(tendPlants.options(viewFor(g.game, g.id), memory())).toHaveLength(1);
    }
  });

  it("walks to the garden, sows a banana from the floor, then waters every thirsty plant and treats a sick one", async () => {
    const { game, id } = gardener(["botanic"]);
    const garden = game.config.botany.gardenRoom;
    const sick = game.items.find((i) => i.plant && i.at.kind === "room" && i.at.id === garden)!;
    sick.plant!.sick = true;
    game.items.push({ id: "test-banana", type: "fruit_banana", at: { kind: "room", id: garden } });
    const bot = new GoalBot(1, 2, [tendPlants]);
    const { game: after, taken } = await oneCycle(game, id, bot);
    const pots = after.items.filter((i) => i.type === "tree_pot" && i.at.kind === "room" && i.at.id === garden);
    expect(pots.every((p) => p.plant && p.plant.thirst === 0)).toBe(true);
    expect(pots.some((p) => p.plant?.sick)).toBe(false);
    expect(taken.map((a) => a.type).filter((t) => t !== "move")).toEqual(["sow", "water", "water", "treat"]);
    expect(after.items.some((i) => i.id === "test-banana")).toBe(false);
  });

  it("goes once a day: not again after tending, until the day changes", async () => {
    const { game, id } = gardener(["botanic"]);
    const bot = new GoalBot(1, 2, [tendPlants]);
    const { game: g } = await oneCycle(game, id, bot);
    // Step away from the garden (to an empty room so item-sharing doesn't take the turn): nothing more today.
    const away = edit(g, id, (p) => (p.room = "REFECTORY"));
    away.items = away.items.filter((i) => i.at.kind !== "room" || i.at.id !== "REFECTORY");
    expect(await bot.decideAction(viewFor(away, id))).toEqual({ type: "ready" });
    const tomorrow = edit(away, id, () => {});
    tomorrow.cycle += tomorrow.config.cyclesPerDay;
    expect((await bot.decideAction(viewFor(tomorrow, id)))?.type).toBe("move");
  });

  it("keeps the AP reserve, and garden points pay in the garden", () => {
    const { game: start, id } = gardener(["botanic"]);
    const garden = start.config.botany.gardenRoom;
    const broke = edit(start, id, (p) => {
      p.room = garden;
      p.ap = 2;
    });
    expect(tendPlants.options(viewFor(broke, id), memory())).toEqual([]);
    const points = edit(broke, id, (p) => (p.resources.garden = 2));
    expect(tendPlants.options(viewFor(points, id), memory())).toHaveLength(1);
  });

  it("marks today only once the garden jobs are done, so an interrupted Botanist comes back", () => {
    const { game: start, id } = gardener(["botanic"]);
    const garden = start.config.botany.gardenRoom;
    const inGarden = edit(start, id, (p) => (p.room = garden));
    const m = memory();
    const [goal] = tendPlants.options(viewFor(inGarden, id), m);
    expect(goal!.step(viewFor(inGarden, id), m).kind).toBe("act");
    expect(m.today.has(`tendPlants:${garden}`)).toBe(false);
  });
});

describe("sowHere and setOutPots", () => {
  const garden = DEFAULT_CONFIG.botany.gardenRoom;
  const onFloor = (g: GameState, room: string) => g.items.filter((i) => i.at.kind === "room" && i.at.id === room);

  it("any bot in the garden sows a floor banana into the empty pot, not into a pot it carries", async () => {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.skills = ["pilot"] as typeof p.skills;
      p.room = garden;
      p.ap = 10;
    });
    game.items.push({ id: "test-banana", type: "fruit_banana", at: { kind: "room", id: garden } });
    game.items.push({ id: "test-pot", type: "tree_pot", at: { kind: "player", id } });
    const { game: after, taken } = await oneCycle(game, id, new GoalBot(1, 2, [sowHere]));
    expect(taken.map((a) => a.type)).toEqual(["sow"]);
    expect(after.items.find((i) => i.id === "test-pot")!.plant).toBeUndefined();
    expect(onFloor(after, garden).filter((i) => i.type === "tree_pot").every((p) => p.plant)).toBe(true);
  });

  it("isn't offered outside the garden, or without a banana", () => {
    const { game: start, id } = setup();
    const inGarden = edit(start, id, (p) => (p.room = garden));
    expect(sowHere.options(viewFor(inGarden, id), memory())).toEqual([]);
    const elsewhere = edit(start, id, (p) => (p.room = POT_STORAGES[0] as typeof p.room));
    elsewhere.items.push({ id: "test-banana", type: "fruit_banana", at: { kind: "player", id } });
    expect(sowHere.options(viewFor(elsewhere, id), memory())).toEqual([]);
  });

  it("a Green Thumb Botanist with a full inventory sets out its pots, fetches the storage's, and sows the banana first", async () => {
    const { game: start, id } = setup();
    let game = edit(start, id, (p) => {
      p.skills = ["botanic", "green_thumb"] as typeof p.skills;
      p.room = garden;
      p.ap = 12;
      p.mp = 12;
      p.resources.garden = 0;
    });
    game.items = game.items.filter((i) => i.at.kind !== "player" || i.at.id !== id);
    game.items.push({ id: "test-talky", type: "super_talky", at: { kind: "player", id } });
    game.items.push({ id: "gt-1", type: "tree_pot", at: { kind: "player", id } }, { id: "gt-2", type: "tree_pot", at: { kind: "player", id } });
    game.items.push({ id: "test-banana", type: "fruit_banana", at: { kind: "room", id: garden } });
    for (const pot of game.items) if (pot.plant) pot.plant.thirst = 1;
    // The garden's pots, the two carried and every pot in the storages it fetches from.
    const potsHere = (r: string) => onFloor(game, r).filter((i) => i.type === "tree_pot").length;
    const expected = potsHere(garden) + 2 + POT_STORAGES.reduce((n, r) => n + potsHere(r), 0);
    const bot = new GoalBot(1, 2, [sowHere, setOutPots, tendPlants]);
    const allTaken: Action[] = [];
    for (let c = 0; c < 4; c++) {
      const { game: next, taken } = await oneCycle(game, id, bot);
      allTaken.push(...taken);
      game = edit(next, id, (p) => {
        p.ap = 12;
        p.mp = 12;
      });
      // A new cycle (in the same day), so a goal that hit its action cap is open again.
      game.cycle = (game.cycle % game.config.cyclesPerDay) + 1;
      if (onFloor(game, garden).filter((i) => i.type === "tree_pot").length === expected && allTaken.some((a) => a.type === "water")) break;
    }
    const kinds = allTaken.map((a) => a.type).filter((t) => t !== "move");
    // The banana first (sown straight from the floor), then the carried pots, storage pots, and watering.
    expect(kinds[0]).toBe("sow");
    expect(kinds.slice(1, 3)).toEqual(["drop", "drop"]);
    expect(kinds).toContain("take");
    expect(kinds).toContain("water");
    expect(POT_STORAGES.some((r) => onFloor(game, r).some((i) => i.type === "tree_pot"))).toBe(false);
    expect(onFloor(game, garden).filter((i) => i.type === "tree_pot")).toHaveLength(expected);
    expect(game.items.some((i) => i.id === "test-banana")).toBe(false);
  });

  it("checks each storage once a game", () => {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => (p.skills = ["botanic"] as typeof p.skills));
    const m = memory();
    expect(setOutPots.options(viewFor(game, id), m)).toHaveLength(1);
    for (const r of POT_STORAGES) m.once.add(storageCheckedKey(r));
    expect(setOutPots.options(viewFor(game, id), m)).toEqual([]);
    const other = edit(start, id, (p) => (p.skills = ["pilot"] as typeof p.skills));
    expect(setOutPots.options(viewFor(other, id), memory())).toEqual([]);
  });

  it("shares empty non-garden pots via itemShare and fetches them straight from a reported room", async () => {
    const { game: start, id } = setup();
    const potRoom = "STORAGE_B_1";
    const other = start.players.find((p) => p.id !== id)!.id;
    let game = edit(start, id, (p) => {
      p.skills = ["botanic"] as typeof p.skills;
      p.room = garden;
      p.ap = 12;
      p.mp = 12;
    });
    game.items = game.items.filter((i) => i.type !== "tree_pot" || i.at.kind !== "room" || i.at.id === garden);
    game.items = game.items.filter((i) => i.at.kind !== "room" || i.at.id !== potRoom);
    game.items.push({ id: "sp-remote", type: "tree_pot", at: { kind: "room", id: potRoom } });
    game = edit(game, other, (p) => (p.room = potRoom));
    const spotterMem = memory();
    const post = observeItems(viewFor(game, other), spotterMem);
    expect(post?.text).toBe(`Item: tree_pot in ${potRoom}`);
    // Garden pots (empty or planted) are not shared as fetchable items.
    const inGardenMem = memory();
    expect(observeItems(viewFor(game, id), inGardenMem)).toBeNull();
    // Botanist reads the report and goes straight to potRoom, then drops the pot in the garden.
    const bot = new GoalBot(1, 2, [setOutPots]);
    const said = applyInput(game, { ...post!, by: other });
    expect(said.ok).toBe(true);
    if (!said.ok) return;
    const { game: after, taken } = await oneCycle(said.state, id, bot);
    expect(taken.some((a) => a.type === "take" && a.item === "sp-remote")).toBe(true);
    expect(onFloor(after, garden).some((i) => i.id === "sp-remote")).toBe(true);
  });
});

describe("selfCare (#452)", () => {
  /** A bot at `morale` in the refectory, and a Shrink (another seat) standing in Bedroom A. */
  const crew = (morale: number, shrinkRoom = "BEDROOM_A") => {
    const { game: start, id } = setup();
    const shrink = start.players.find((p) => p.id !== id)!.id;
    let game = edit(start, id, (p) => {
      p.skills = [];
      p.morale = morale;
      p.room = "REFECTORY";
      p.ap = 6;
    });
    game = edit(game, shrink, (p) => {
      p.skills = ["shrink"];
      p.room = shrinkRoom;
    });
    for (const p of game.players) if (p.id !== id && p.id !== shrink) p.skills = p.skills.filter((s) => s !== "shrink");
    game.bios.actopi = true;
    const m = memory();
    m.shrinks.add(shrink);
    return { game, id, shrink, m };
  };

  it("is offered at morale 5 or less, toward the room ACTOPI shows the known Shrink in", () => {
    const low = crew(SELF_CARE_MORALE);
    expect(selfCare.options(viewFor(low.game, low.id), low.m).map((g) => g.key)).toEqual(["selfCare:BEDROOM_A"]);
    const fine = crew(SELF_CARE_MORALE + 1);
    expect(selfCare.options(viewFor(fine.game, fine.id), fine.m)).toEqual([]);
  });

  it("needs a known Shrink in a room with a bed, and isn't for a Shrink", () => {
    const unknown = crew(3);
    expect(selfCare.options(viewFor(unknown.game, unknown.id), memory())).toEqual([]);
    const noBed = crew(3, "BRIDGE");
    expect(selfCare.options(viewFor(noBed.game, noBed.id), noBed.m)).toEqual([]);
    const self = crew(3);
    const game = edit(self.game, self.id, (p) => (p.skills = ["shrink"]));
    expect(selfCare.options(viewFor(game, self.id), self.m)).toEqual([]);
  });

  it("walks to the Shrink's room, lies down, and stays across a cycle until its morale recovers", async () => {
    const { game, id, m } = crew(3);
    const [goal] = selfCare.options(viewFor(game, id), m);
    let g = game;
    let lay = false;
    for (let t = 0; t < 20 && !lay; t++) {
      const step = goal!.step(viewFor(g, id), m);
      expect(step.kind).toBe("act");
      if (step.kind !== "act") return;
      const r = applyAction(g, id, step.action);
      expect(r.ok).toBe(true);
      if (r.ok) g = r.state;
      lay = step.action.type === "lie_down";
    }
    expect(lay).toBe(true);
    expect(goal!.step(viewFor(g, id), m).kind).toBe("wait");
    expect(goal!.keepAcrossCycle!(viewFor(g, id), m, false, [rest])).toBe(true);
    const better = edit(g, id, (p) => (p.morale = SELF_CARE_UNTIL));
    expect(goal!.step(viewFor(better, id), m).kind).toBe("done");
    expect(goal!.keepAcrossCycle!(viewFor(better, id), m, false, [rest])).toBe(false);
  });

  it("gets up for a fire or a broken tank, and when the Shrink leaves", () => {
    const { game, id, shrink, m } = crew(3);
    const inBed = edit(game, id, (p) => (p.room = "BEDROOM_A"));
    const [goal] = selfCare.options(viewFor(inBed, id), m);
    const fire: GoalDef = { id: "extinguish", priority: 78, options: () => [{ id: "extinguish", key: "x", label: "", step: () => ({ kind: "wait" }) }] };
    expect(goal!.keepAcrossCycle!(viewFor(inBed, id), m, false, [fire])).toBe(false);
    const gone = edit(inBed, shrink, (p) => (p.room = "BRIDGE"));
    expect(goal!.keepAcrossCycle!(viewFor(gone, id), m, false, [])).toBe(false);
    expect(goal!.step(viewFor(gone, id), m).kind).toBe("done");
  });
});

describe("Morale: low and the Shrink's comfort (#452)", () => {
  it("a bot posts the line once when its morale drops to 5 or less, and again only after recovering", () => {
    const { game: start, id } = setup();
    const m = memory();
    expect(observeMorale(viewFor(edit(start, id, (p) => (p.morale = SELF_CARE_MORALE + 1)), id), m)).toBeNull();
    const low = edit(start, id, (p) => (p.morale = SELF_CARE_MORALE));
    expect(observeMorale(viewFor(low, id), m)).toEqual({ type: "chat", channel: "global", text: MORALE_LOW_LINE });
    expect(observeMorale(viewFor(low, id), m)).toBeNull();
    observeMorale(viewFor(edit(start, id, (p) => (p.morale = 9)), id), m);
    expect(observeMorale(viewFor(low, id), m)?.text).toBe(MORALE_LOW_LINE);
    expect(isMachineLine(MORALE_LOW_LINE)).toBe(true);
  });

  it("the Shrink walks to whoever asked, comforts them twice keeping its AP reserve, and stops", async () => {
    const { game: start, id } = setup();
    const asker = start.players.find((p) => p.id !== id)!.id;
    let game = edit(start, id, (p) => {
      p.skills = ["shrink"];
      p.ap = 8;
      p.room = "REFECTORY";
    });
    game = edit(game, asker, (p) => {
      p.room = "BEDROOM_A";
      p.morale = 4;
    });
    game.bios.actopi = true;
    const said = applyInput(game, { type: "chat", channel: "global", text: MORALE_LOW_LINE, by: asker });
    expect(said.ok).toBe(true);
    if (!said.ok) return;
    game = said.state;
    const other = edit(game, id, (p) => (p.skills = []));
    const m0 = memory();
    observeMorale(viewFor(other, id), m0);
    expect(comfort.options(viewFor(other, id), m0)).toEqual([]);

    const bot = new GoalBot(1, 2, [comfort]);
    const { game: after, taken } = await oneCycle(game, id, bot);
    expect(taken.filter((a) => a.type === "comfort")).toEqual(Array(COMFORTS_PER_REQUEST).fill({ type: "comfort", target: asker }));
    expect(after.players.find((p) => p.id === asker)!.morale).toBe(4 + 2 * COMFORTS_PER_REQUEST);
    expect(after.players.find((p) => p.id === id)!.ap).toBeGreaterThanOrEqual(2);
  });
});

describe("fierySpeech (#452)", () => {
  /** A Leader in the refectory with `others` living crewmates beside it. */
  const crew = (others: number, skills = ["leadership"]) => {
    const { game: start, id } = setup();
    let game = edit(start, id, (p) => {
      p.skills = skills as typeof p.skills;
      p.ap = 8;
      p.room = "REFECTORY";
    });
    const rest = game.players.filter((p) => p.id !== id);
    rest.forEach((p, i) => (game = edit(game, p.id, (q) => (q.room = i < others ? "REFECTORY" : "BRIDGE"))));
    return { game, id };
  };

  it("speaks once a day where it stands, with at least 3 others in the room", async () => {
    expect(fierySpeech.options(viewFor(crew(FIERY_SPEECH_AUDIENCE - 1).game, crew(0).id), memory())).toEqual([]);
    expect(fierySpeech.options(viewFor(crew(5, []).game, crew(0).id), memory())).toEqual([]);
    const { game, id } = crew(FIERY_SPEECH_AUDIENCE);
    const bot = new GoalBot(1, 2, [fierySpeech]);
    const { taken } = await oneCycle(game, id, bot);
    expect(taken).toEqual([{ type: "fiery_speech" }]);
    const m = memory();
    m.today.add("fierySpeech");
    expect(fierySpeech.options(viewFor(game, id), m)).toEqual([]);
  });

  it("bots pick Leadership right after Shrink", () => {
    expect(chooseSkill("jinsu", ["leadership", "cold_blood"], [], () => 0)).toBe("leadership");
    expect(chooseSkill("kuanti", ["leadership", "shrink"], [], () => 0)).toBe("shrink");
  });
});

describe("rest around a Shrink (#452)", () => {
  it("a Shrink rests in the bed room with the most people, says so, and lies in a free bed there (Run A4)", async () => {
    const { game: start, id } = setup();
    const beds = roomsWith(viewFor(start, id), ["BED"]);
    const busy = beds.at(-1)!;
    let game = edit(start, id, (p) => {
      p.skills = ["shrink"];
      p.ap = 3;
    });
    for (const p of game.players.filter((q) => q.id !== id).slice(0, 2)) game = edit(game, p.id, (q) => (q.room = busy));
    game.bios.actopi = true;
    const [goal] = rest.options(viewFor(game, id), memory());
    expect(goal!.key).toBe(`rest:${busy}`);
    const { game: after, taken } = await oneCycle(game, id, new GoalBot(1, 2, [rest]));
    expect(taken.at(-1)!.type).toBe("lie_down");
    expect(after.players.find((p) => p.id === id)!.room).toBe(busy);
    expect(after.players.find((p) => p.id === id)!.lyingIn).toBeDefined();
    expect(after.chat.filter((l) => l.from === id).map((l) => l.text)).toEqual([formatShrinkLine(busy)]);
  });

  it("a Shrink leaves a free bed to someone standing there who asked for one, and stands instead (Run A4)", async () => {
    const { game: start, id } = setup();
    const room = "BEDROOM_A";
    const asker = start.players.find((p) => p.id !== id)!.id;
    let game = edit(start, id, (p) => {
      p.skills = ["shrink"];
      p.room = room;
      p.ap = 3;
    });
    game = edit(game, asker, (p) => (p.room = room));
    const said = applyInput(game, { type: "chat", channel: "global", text: formatBedAsk(room), by: asker });
    if (!said.ok) throw new Error(said.error);
    const { game: after, taken } = await oneCycle(said.state, id, new GoalBot(1, 2, [rest]));
    expect(taken.some((a) => a.type === "lie_down")).toBe(false);
    expect(after.players.find((p) => p.id === id)!.room).toBe(room);
  });

  it("a Shrink lying in a bed is the last tier: it gets up for anyone who asks (Run A4)", async () => {
    const { game: start, id } = setup();
    const room = "BEDROOM_A";
    const beds = start.equipment[room]!.filter((e) => e.type === "BED");
    const others = start.players.filter((p) => p.id !== id);
    let game = start;
    // The Shrink (`id`) and two others in the three beds, all without a tier-1 or tier-2 skill.
    [id, others[0]!.id, others[1]!.id].forEach((pid, i) => {
      game = edit(game, pid, (q) => {
        q.skills = pid === id ? ["shrink"] : [];
        q.room = room;
        q.lyingIn = beds[i]!.id;
        q.modifiers.push("lying_down");
        q.ap = 3;
      });
    });
    const asker = others[2]!.id;
    game = edit(game, asker, (p) => {
      p.skills = [];
      p.room = room;
    });
    game.titles.commander = null;
    expect(bedTier(["shrink", "pilot"], ["commander"])).toBe(4);
    const said = applyInput(game, { type: "chat", channel: "global", text: formatBedAsk(room), by: asker });
    if (!said.ok) throw new Error(said.error);
    const m = memory();
    observeBedAsks(viewFor(said.state, id), m);
    expect(shouldYieldBed(viewFor(said.state, id), m)).toBe(true);
    // A tier-3 sleeper doesn't: the Shrink lies there, lower.
    const m2 = memory();
    observeBedAsks(viewFor(said.state, others[0]!.id), m2);
    expect(shouldYieldBed(viewFor(said.state, others[0]!.id), m2)).toBe(false);
    // It says where it is first (that turn has no action), then gets up.
    const bot = new GoalBot(1, 2, [rest]);
    let action = await bot.decideAction(viewFor(said.state, id));
    if (bot.takeSocial()) action = await bot.decideAction(viewFor(said.state, id));
    expect(action).toEqual({ type: "get_up" });
  });

  it("other bots learn the Shrink's room from its line, without seeing it, and forget it on seeing it elsewhere (Run A4)", () => {
    expect(parseShrinkLine(formatShrinkLine("BEDROOM_B"))).toBe("BEDROOM_B");
    expect(parseShrinkLine("Shrink: in NOWHERE")).toBeNull();
    expect(isMachineLine(formatShrinkLine("BEDROOM_B"))).toBe(true);
    const { game: start, id } = setup();
    const shrink = start.players.find((p) => p.id !== id)!.id;
    let game = edit(start, shrink, (p) => {
      p.skills = ["shrink"];
      p.room = "BEDROOM_B";
    });
    game = edit(game, id, (p) => (p.room = "REFECTORY"));
    const said = applyInput(game, { type: "chat", channel: "global", text: formatShrinkLine("BEDROOM_B"), by: shrink });
    if (!said.ok) throw new Error(said.error);
    // Without ACTOPI, the Shrink's room isn't in the view: only the line says it.
    const blind = (g: GameState): PlayerView => {
      const v = viewFor(g, id);
      return { ...v, players: v.players.map((p) => (p.id === shrink ? { ...p, room: undefined } : p)) };
    };
    const m = memory();
    observeBedAsks(blind(said.state), m);
    expect(m.shrinks.has(shrink)).toBe(true);
    expect([...knownShrinkRooms(blind(said.state), m)]).toEqual(["BEDROOM_B"]);
    // Below the morale threshold, resting goes to the Shrink's room first.
    const low = edit(said.state, id, (p) => {
      p.ap = 3;
      p.morale = LEAVE_SHRINK_BEDS_MORALE - 1;
    });
    expect(rest.options(blind(low), m)[0]!.key).toBe("rest:BEDROOM_B");
    // Seen elsewhere: forgotten.
    const moved = edit(said.state, shrink, (p) => (p.room = "BRIDGE"));
    moved.bios.actopi = true;
    observeBedAsks(viewFor(moved, id), m);
    expect(m.beds.shrinkRooms.size).toBe(0);
  });

  it(`at morale ${LEAVE_SHRINK_BEDS_MORALE} or more, leaves the Shrink's beds to others unless no other bed is in reach`, () => {
    const { game: start, id } = setup();
    const shrink = start.players.find((p) => p.id !== id)!.id;
    const view0 = viewFor(start, id);
    const first = roomsWith(view0, ["BED"])[0]!;
    let game = edit(start, shrink, (p) => {
      p.skills = ["shrink"];
      p.room = first;
    });
    game = edit(game, id, (p) => {
      p.skills = [];
      p.ap = 3;
      p.morale = LEAVE_SHRINK_BEDS_MORALE;
    });
    const m = memory();
    m.shrinks.add(shrink);
    game.bios.actopi = true;
    expect(rest.options(viewFor(game, id), m)[0]!.key).not.toBe(`rest:${first}`);
    const low = edit(game, id, (p) => (p.morale = LEAVE_SHRINK_BEDS_MORALE - 1));
    expect(rest.options(viewFor(low, id), m)[0]!.key).toBe(`rest:${first}`);
    for (const r of roomsWith(view0, ["BED"])) if (r !== first) m.ended.add(`rest:${r}`);
    expect(rest.options(viewFor(game, id), m)[0]!.key).toBe(`rest:${first}`);
  });
});

describe("full bedrooms (oxygen plan Run A2)", () => {
  /** Every bed in `room` taken by another player lying in it; returns the game and the sleepers' ids. */
  function fillBeds(game: GameState, id: string, room: string, skip = 0): { game: GameState; sleepers: string[] } {
    const beds = game.equipment[room]!.filter((e) => e.type === "BED");
    const others = game.players.filter((p) => p.id !== id).slice(skip, skip + beds.length);
    others.forEach((p, i) => {
      game = edit(game, p.id, (q) => {
        q.room = room;
        q.lyingIn = beds[i]!.id;
        q.modifiers.push("lying_down");
      });
    });
    return { game, sleepers: others.map((p) => p.id) };
  }
  const getUp = (q: GameState["players"][number]): void => {
    q.lyingIn = undefined;
    q.modifiers = q.modifiers.filter((x) => x !== "lying_down");
  };

  it("remembers a full bedroom across cycles and doesn't offer it again", () => {
    const { game: start, id } = setup();
    const [first] = roomsWith(viewFor(start, id), ["BED"]);
    let { game } = fillBeds(start, id, first!);
    game = edit(game, id, (p) => {
      p.room = first!;
      p.ap = 3;
    });
    const m = memory();
    // Standing in it, the full bedroom is the nearest: offered until the bot has looked.
    expect(rest.options(viewFor(game, id), m)[0]!.key).toBe(`rest:${first}`);
    observeBeds(viewFor(game, id), m.fullBeds);
    expect(m.fullBeds.has(first!)).toBe(true);
    // A new cycle clears `ended`, not the full bedroom.
    m.ended.clear();
    const [next] = rest.options(viewFor(game, id), m);
    expect(next!.key).toMatch(/^rest:/);
    expect(next!.key).not.toBe(`rest:${first}`);
  });

  it("forgets a full bedroom on seeing a free bed there, or a sleeper elsewhere", () => {
    const { game: start, id } = setup();
    const [first] = roomsWith(viewFor(start, id), ["BED"]);
    const filled = fillBeds(start, id, first!);
    const game = edit(filled.game, id, (p) => (p.room = first!));
    const m = memory();
    observeBeds(viewFor(game, id), m.fullBeds);
    // One sleeper got up and left; the bot sees it in a corridor.
    const away = edit(edit(game, id, (p) => (p.room = "CORRIDOR_A")), filled.sleepers[0]!, (q) => {
      getUp(q);
      q.room = "CORRIDOR_A";
    });
    observeBeds(viewFor(away, id), m.fullBeds);
    expect(m.fullBeds.has(first!)).toBe(false);
    // Seeing a free bed there forgets it too.
    observeBeds(viewFor(game, id), m.fullBeds);
    expect(m.fullBeds.has(first!)).toBe(true);
    observeBeds(viewFor(edit(game, filled.sleepers[0]!, getUp), id), m.fullBeds);
    expect(m.fullBeds.has(first!)).toBe(false);
  });

  it("offers no rest once every bed in reach is remembered as full, and keeps the memory in its snapshot", async () => {
    const { game: start, id } = setup();
    const rooms = roomsWith(viewFor(start, id), ["BED"]);
    let game = edit(start, id, (p) => {
      p.ap = 3;
      p.skills = [];
    });
    // Of the lowest bed tier, so no full bedroom is worth asking in (Run A3).
    for (const t of Object.keys(game.titles) as (keyof GameState["titles"])[]) game.titles[t] = null;
    const m = memory();
    const bot = new GoalBot(1, 2, [rest]);
    let skip = 0;
    for (const room of rooms) {
      const filled = fillBeds(game, id, room, skip);
      skip += filled.sleepers.length;
      game = edit(filled.game, id, (p) => (p.room = room));
      observeBeds(viewFor(game, id), m.fullBeds);
      await bot.decideAction(viewFor(game, id));
    }
    expect(rest.options(viewFor(game, id), m)).toEqual([]);
    expect(await bot.decideAction(viewFor(game, id))).toEqual({ type: "ready" });
    expect(bot.snapshot().fullBeds.map(([r]) => r).sort()).toEqual([...rooms].sort());
    const revived = new GoalBot(1, 2, [rest]);
    expect(revived.restore(bot.snapshot())).toBe(true);
    expect(revived.snapshot().fullBeds).toEqual(bot.snapshot().fullBeds);
  });

  describe("bed tiers (oxygen plan Run A3)", () => {
    it("ranks Pilots and the Commander first, then the Astrophysicist, Gunner and Comms Officer, then everyone else", () => {
      expect(bedTier(["pilot"], [])).toBe(1);
      expect(bedTier([], ["commander"])).toBe(1);
      expect(bedTier(["astrophysician"], [])).toBe(2);
      expect(bedTier(["gunner"], [])).toBe(2);
      expect(bedTier([], ["comms_officer"])).toBe(2);
      expect(bedTier(["gunman", "botanic"], ["neron_admin"])).toBe(3);
      expect(parseBedLine(formatBedAsk("BEDROOM_A"))).toBe("BEDROOM_A");
      expect(parseBedLine("Bed: waiting in NOWHERE")).toBeNull();
      expect(isMachineLine(formatBedAsk("BEDROOM_B"))).toBe(true);
    });

    /** A Pilot (`id`) standing in a full `room` whose sleepers have the given skills. */
    function fullRoom(sleeperSkills: string[]) {
      const { game: start, id } = setup();
      const room = "BEDROOM_A"; // three beds
      const filled = fillBeds(start, id, room);
      let game = filled.game;
      for (const s of filled.sleepers) game = edit(game, s, (q) => (q.skills = sleeperSkills as typeof q.skills));
      game = edit(game, id, (p) => {
        p.skills = ["pilot"];
        p.room = room;
        p.ap = 3;
      });
      game.titles.commander = null;
      return { game, id, room, sleepers: filled.sleepers };
    }

    it("asks once for a bed where someone of a lower tier lies, waits, and gives the room up if nobody answers by the next cycle", () => {
      const { game, id, room } = fullRoom([]);
      const m = memory();
      observeBeds(viewFor(game, id), m.fullBeds);
      observeBedAsks(viewFor(game, id), m);
      expect(askableRoom(viewFor(game, id), m, room)).toBe(true);
      // Standing in it before looking, the full bedroom is the nearest.
      const goal = rest.options(viewFor(game, id), memory()).find((g) => g.key === `rest:${room}`)!;
      expect(goal.step(viewFor(game, id), m)).toEqual({ kind: "social", message: { type: "chat", channel: "global", text: formatBedAsk(room) } });
      expect(goal.step(viewFor(game, id), m)).toEqual({ kind: "wait" });
      // Next cycle: it holds (without ending its cycle) while a sleeper still has its turn, then gives the room up.
      const next = { ...game, cycle: game.cycle + 1 };
      expect(goal.step(viewFor(next, id), m)).toEqual({ kind: "hold" });
      const done = structuredClone(next);
      for (const p of done.players) if (p.id !== id) p.ready = true;
      expect(goal.step(viewFor(done, id), m)).toEqual({ kind: "failed", reason: "bed_unanswered" });
      expect(askableRoom(viewFor(next, id), m, room)).toBe(false);
    });

    it("doesn't ask when everyone lying there is of its tier or higher", () => {
      const { game, id, room } = fullRoom(["pilot"]);
      const m = memory();
      observeBeds(viewFor(game, id), m.fullBeds);
      observeBedAsks(viewFor(game, id), m);
      expect(askableRoom(viewFor(game, id), m, room)).toBe(false);
      const goal = rest.options(viewFor(game, id), memory()).find((g) => g.key === `rest:${room}`)!;
      expect(goal.step(viewFor(game, id), m)).toEqual({ kind: "failed", reason: "bed_taken" });
    });

    it("gets up for a higher-tier asker in its room when it is of the lowest tier lying there", async () => {
      const { game: full, id: asker, room, sleepers } = fullRoom([]);
      const said = applyInput(full, { type: "chat", channel: "global", text: formatBedAsk(room), by: asker });
      if (!said.ok) throw new Error(said.error);
      const sleeper = sleepers[0]!;
      const m = memory();
      observeBedAsks(viewFor(said.state, sleeper), m);
      expect(shouldYieldBed(viewFor(said.state, sleeper), m)).toBe(true);
      // Another sleeper of a lower tier lies here: it goes first.
      const notLowest = edit(said.state, sleeper, (q) => (q.skills = ["gunner"]));
      const m2 = memory();
      observeBedAsks(viewFor(notLowest, sleeper), m2);
      expect(shouldYieldBed(viewFor(notLowest, sleeper), m2)).toBe(false);
      // A bed already free: nobody else gets up.
      const freed = edit(said.state, sleepers[1]!, getUp);
      const m3 = memory();
      observeBedAsks(viewFor(freed, sleeper), m3);
      expect(shouldYieldBed(viewFor(freed, sleeper), m3)).toBe(false);
      // The asker gone from the room: no yield.
      const left = edit(said.state, asker, (p) => (p.room = "CORRIDOR_A"));
      const m4 = memory();
      observeBedAsks(viewFor(left, sleeper), m4);
      expect(shouldYieldBed(viewFor(left, sleeper), m4)).toBe(false);
      // The request stands into the next cycle, when a sleeper that had ended its cycle can act; not the one after.
      const later = (n: number): GameState => ({ ...said.state, cycle: said.state.cycle + n });
      const m5 = memory();
      observeBedAsks(viewFor(later(1), sleeper), m5);
      expect(shouldYieldBed(viewFor(later(1), sleeper), m5)).toBe(true);
      observeBedAsks(viewFor(later(2), sleeper), m5);
      expect(shouldYieldBed(viewFor(later(2), sleeper), m5)).toBe(false);
      // A resting bot does it: get up, then rest elsewhere.
      const resting = edit(said.state, sleeper, (q) => (q.ap = 3));
      const bot = new GoalBot(1, 2, [rest]);
      expect(await bot.decideAction(viewFor(resting, sleeper))).toEqual({ type: "get_up" });
    });
  });
});

describe("shrinkDorm", () => {
  /** A bot with the given skills and AP, standing in the refectory on `day`. */
  const crew = (skills: string[], ap = 4, day = 1) => {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.skills = skills as typeof p.skills;
      p.ap = ap;
      p.room = "REFECTORY";
    });
    game.cycle = (day - 1) * game.config.cyclesPerDay + 1;
    return { game, id };
  };
  const room = (game: GameState, id: string) => game.players.find((p) => p.id === id)!.room;

  it("is only for a Shrink, and alternates between the two dorms by day", () => {
    const other = crew(["pilot"]);
    expect(shrinkDorm.options(viewFor(other.game, other.id), memory())).toEqual([]);
    const keys = [1, 2, 3].map((day) => {
      const s = crew(["shrink"], 4, day);
      const view = viewFor(s.game, s.id);
      expect(view.day).toBe(day);
      return shrinkDorm.options(view, memory())[0]?.key;
    });
    expect(new Set(keys).size).toBe(2);
    expect(keys[0]).toBe(keys[2]);
    expect(keys.map((k) => k?.split(":")[1]).every((r) => DORMS.includes(r!))).toBe(true);
  });

  it("walks to today's dorm, says so, takes a free bed and stays until the cycle ends (#452, changed by Run A4)", async () => {
    const { game, id } = crew(["shrink"]);
    const dorm = shrinkDorm.options(viewFor(game, id), memory())[0]!.key.split(":")[1]!;
    const bot = new GoalBot(1, 2, [shrinkDorm, rest]);
    const { game: after, taken } = await oneCycle(game, id, bot);
    expect(room(after, id)).toBe(dorm);
    expect(taken.map((a) => a.type).filter((t) => t !== "move")).toEqual(["lie_down"]);
    expect(after.chat.filter((l) => l.from === id).map((l) => l.text)).toEqual([formatShrinkLine(dorm)]);
    expect(await bot.decideAction(viewFor(after, id))).toEqual({ type: "ready" });
  });

  it("goes once a day, stays across cycles on the same day, and comes back if interrupted before the cycle ends", async () => {
    const { game, id } = crew(["shrink"]);
    const m = memory();
    const [walking] = shrinkDorm.options(viewFor(game, id), m);
    expect(walking!.step(viewFor(game, id), m).kind).toBe("act");
    expect(m.today.has("shrinkDorm")).toBe(false);

    const bot = new GoalBot(1, 2, [shrinkDorm]);
    const { game: g } = await oneCycle(game, id, bot);
    expect(bot.current).toMatch(/^shrinkDorm:/);
    // Still in the dorm on the next cycle of the same day: keeps the goal across the cycle boundary.
    const nextCycleSameDay = edit(g, id, () => {});
    nextCycleSameDay.cycle += 1;
    expect(await bot.decideAction(viewFor(nextCycleSameDay, id))).toEqual({ type: "ready" });
    expect(bot.current).toMatch(/^shrinkDorm:/);

    // If hurt in the dorm before the cycle ended, today is cleared so the Shrink can return once safe.
    const hurt = edit(nextCycleSameDay, id, (p) => {
      p.hp -= 1;
      p.room = "REFECTORY";
      p.lyingIn = undefined;
    });
    expect((await bot.decideAction(viewFor(hurt, id)))?.type).toBe("move");

    const { game: g2 } = await oneCycle(hurt, id, bot);
    const away = edit(g2, id, (p) => {
      p.room = "REFECTORY";
      p.lyingIn = undefined;
    });
    away.cycle += 1;
    expect(await bot.decideAction(viewFor(away, id))).toEqual({ type: "ready" });
    away.cycle += away.config.cyclesPerDay;
    expect((await bot.decideAction(viewFor(away, id)))?.type).toBe("move");
  });

  it("holds off on sending ready while a living human player is not yet ready", async () => {
    const { game: start, id } = crew(["shrink"]);
    const human = start.players.find((p) => p.id !== id && p.alive)!;
    const withHuman = edit(start, human.id, (p) => {
      p.isBot = false;
      p.ready = false;
    });
    const bot = new GoalBot(1, 2, []);
    expect(await bot.decideAction(viewFor(withHuman, id))).toBeNull();
    const humanReady = edit(withHuman, human.id, (p) => (p.ready = true));
    expect(await bot.decideAction(viewFor(humanReady, id))).toEqual({ type: "ready" });
  });
});

describe("a Shrink holds its AP", () => {
  /**
   * A bot with `skills` and `ap`, standing in the lab, clean and with no free points. Research never soils it: a dirty
   * Shrink stops researching, which these tests don't measure.
   */
  const inLab = (skills: string[], ap: number) => {
    const { game: start, id } = setup(1, { ...config, research: { ...config.research, dirtyChance: 0 } });
    const lab = roomsWith(viewFor(start, id), ["RESEARCH_LAB"])[0]!;
    const game = edit(start, id, (p) => {
      p.skills = skills as typeof p.skills;
      p.ap = ap;
      p.room = lab;
      p.resources.comp = 0;
      p.resources.core = 0;
    });
    return { game, id };
  };
  const ap = (game: GameState, id: string) => game.players.find((p) => p.id === id)!.ap;

  it("researches and works on projects only within 4 AP of its max", () => {
    const max = viewFor(setup().game, setup().id).maxAp;
    const line = max - SHRINK_DESK_WORK_WITHIN;
    const cost = DEFAULT_CONFIG.research.cost.ap;
    for (const goal of [research, project]) {
      const held = inLab(["shrink"], line + cost - 1);
      expect(goal.options(viewFor(held.game, held.id), memory()), goal.id).toEqual([]);
      const other = inLab(["pilot"], line + cost - 1);
      expect(goal.options(viewFor(other.game, other.id), memory()).length, goal.id).toBeGreaterThan(0);
    }
    const full = inLab(["shrink"], max);
    expect(research.options(viewFor(full.game, full.id), memory())).toHaveLength(1);
    const dirtyShrink = edit(inLab(["shrink"], line + cost).game, inLab(["shrink"], line + cost).id, (p) => p.statuses.push("dirty"));
    expect(shower.options(viewFor(dirtyShrink, inLab(["shrink"], line + cost).id), memory())).toEqual([]);
    const dirtyFull = edit(full.game, full.id, (p) => p.statuses.push("dirty"));
    expect(shower.options(viewFor(dirtyFull, full.id), memory())).toHaveLength(1);
  });

  it("near the cap, works only down to the line", async () => {
    const max = viewFor(setup().game, setup().id).maxAp;
    const { game, id } = inLab(["shrink"], max);
    const { game: after, taken } = await oneCycle(game, id, new GoalBot(1, 2, [research]));
    expect(taken.some((a) => a.type === "research")).toBe(true);
    expect(ap(after, id)).toBeGreaterThanOrEqual(max - SHRINK_DESK_WORK_WITHIN);
    expect(ap(after, id)).toBeLessThan(max - SHRINK_DESK_WORK_WITHIN + DEFAULT_CONFIG.research.cost.ap);
  });
});

describe("project order (#428)", () => {
  /** A human at the NERON core with AP, offered `deck` (dealt first), with `progress` already on the ship's projects. */
  function atCore(progress: Record<string, number> = {}, deck: ProjectId[] = ["PATROL_SHIP_LAUNCHER", "FIRE_SENSOR", "PLASMA_SHIELD"]) {
    const { game: start, id } = setup();
    const core = "NEXUS_ROOM";
    const game = edit(start, id, (p) => {
      p.room = core;
      p.ap = 10;
    });
    Object.assign(game.projects, progress);
    game.projectDeck = [...deck, ...game.projectDeck.filter((p) => !deck.includes(p))];
    return { game, id };
  }
  const chosen = (game: GameState, id: string) => {
    const option = pickProject(viewFor(game, id));
    return option?.action.type === "project" ? option.action.project : undefined;
  };

  it("works on Fire Detector ahead of unimplemented projects at 0%", () => {
    expect(BOT_PROJECT_ORDER[0]).toBe("FIRE_SENSOR");
    const { game, id } = atCore();
    expect(chosen(game, id)).toBe("FIRE_SENSOR");
  });

  it("works on Fire Detector ahead of a project someone (a Mush) already started", () => {
    const { game, id } = atCore({ PATROL_SHIP_LAUNCHER: 40 });
    expect(chosen(game, id)).toBe("FIRE_SENSOR");
  });

  it("falls back to the most advanced once Fire Detector is done", () => {
    const { game, id } = atCore({ FIRE_SENSOR: 100, PLASMA_SHIELD: 20 });
    expect(chosen(game, id)).toBe("PLASMA_SHIELD");
  });

  it("falls back to the most advanced when Fire Detector isn't offered", () => {
    const { game, id } = atCore({ PLASMA_SHIELD: 20 }, ["PATROL_SHIP_LAUNCHER", "PLASMA_SHIELD", "BRIC_BROC"]);
    expect(viewFor(game, id).actions.some((o) => o.action.type === "project" && o.action.project === "FIRE_SENSOR")).toBe(false);
    expect(chosen(game, id)).toBe("PLASMA_SHIELD");
  });
});

describe("help", () => {
  const name = (id: string) => id;
  /** The bot and another human, both in `room`. */
  function pair(room: string, change: (p: GameState["players"][number]) => void = () => {}) {
    const { game: start, id } = setup();
    const other = start.players.find((p) => p.id !== id && p.alive)!.id;
    let game = edit(start, id, (p) => {
      p.room = room;
      p.ap = 10;
      change(p);
    });
    game = edit(game, other, (p) => (p.room = room));
    return { game, id, other };
  }
  /** Steps a goal to the end, applying each action; returns the actions and how it ended. */
  function run(game: GameState, id: string, goal: ReturnType<typeof helpGoal>) {
    const taken: Action[] = [];
    const m = memory(false);
    for (let i = 0; i < 30; i++) {
      const view = viewFor(game, id);
      const step = goal.step(view, m);
      if (step.kind !== "act") return { game, taken, end: step };
      expect(isLegal(view, step.action), JSON.stringify(step.action)).toBe(true);
      const r = applyAction(game, id, step.action);
      expect(r.ok).toBe(true);
      if (r.ok) game = r.state;
      taken.push(step.action);
    }
    throw new Error("didn't end");
  }

  it("offers healing to anyone, comforting to a Shrink, a speech to a Leader", () => {
    const { game, id } = setup();
    expect(helpTasks(viewFor(game, id))).toEqual(["heal"]);
    expect(helpTasks(viewFor(edit(game, id, (p) => (p.skills = ["shrink", "leadership"])), id))).toEqual(["heal", "comfort", "fiery_speech"]);
  });

  it("walks to the room it was told, then heals the person there", () => {
    const { game: g, id, other } = pair("SICK_BAY");
    const game = edit(g, id, (p) => (p.room = "REFECTORY"));
    const { taken, end } = run(game, id, helpGoal({ task: "heal", target: other, room: "SICK_BAY", times: 1, spendReserve: false }, name));
    expect(taken.length).toBeGreaterThan(1);
    expect(taken.slice(0, -1).every((a) => a.type === "move")).toBe(true);
    expect(taken.at(-1)).toEqual({ type: "heal", target: other });
    expect(end.kind).toBe("done");
  });

  it("fails on arrival when the person isn't there", () => {
    const { game: g, id, other } = pair("SICK_BAY");
    const game = edit(g, other, (p) => (p.room = "BRIDGE"));
    expect(run(game, id, helpGoal({ task: "heal", target: other, room: "SICK_BAY", times: 1, spendReserve: false }, name)).end).toEqual({ kind: "failed", reason: "not_here" });
  });

  it("comforts as many times as asked, keeping the reserve unless told it may spend it", () => {
    const shrink = (ap: number) => pair("LABORATORY", (p) => ((p.skills = ["shrink"]), (p.ap = ap)));
    const comfort = (other: string, times: number, spendReserve: boolean) => helpGoal({ task: "comfort", target: other, room: "LABORATORY", times, spendReserve }, name);
    const a = shrink(10);
    expect(run(a.game, a.id, comfort(a.other, 3, false)).taken).toHaveLength(3);
    const b = shrink(4);
    expect(run(b.game, b.id, comfort(b.other, 5, false)).taken).toHaveLength(2);
    const c = shrink(4);
    expect(run(c.game, c.id, comfort(c.other, 5, true)).taken).toHaveLength(4);
  });
});

describe("astro (#222, #417)", () => {
  const stargazer = (skills: string[], ap = 6) => {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.skills = skills as typeof p.skills;
      p.ap = ap;
      p.mp = 12;
    });
    return { game, id };
  };
  type Sector = { tag: string; known: boolean };
  const known = (...tags: string[]): Sector[] => tags.map((tag) => ({ tag, known: true }));
  const planet = (id: string, name: string, distance: number, sectors: Sector[]) =>
    ({ id, name, direction: "north", distance, size: sectors.length, sectors }) as GameState["planets"][string][number];

  /** Like `oneCycle`, but also sends what the bot shares, as the room would. */
  async function astroCycle(game: GameState, id: string, bot: GoalBot): Promise<{ game: GameState; taken: string[] }> {
    const taken: string[] = [];
    for (let t = 0; t < 40; t++) {
      const action = await bot.decideAction(viewFor(game, id));
      const social = bot.takeSocial();
      if (social) {
        const r = applyInput(game, { ...social, by: id });
        expect(r.ok, JSON.stringify(social)).toBe(true);
        if (r.ok) game = r.state;
        taken.push(social.type);
        continue;
      }
      if (!action || action.type === "ready") break;
      const r = applyAction(game, id, action);
      expect(r.ok, JSON.stringify(action)).toBe(true);
      if (r.ok) game = r.state;
      taken.push(action.type);
    }
    return { game, taken };
  }

  it("formats and parses the bots' share text, and rejects anything else", () => {
    const text = formatPlanetShare({ name: "Kaxor", direction: "west", distance: 4, sectors: ["OXYGEN", null, "CAVE"] });
    expect(text).toBe("Planet: Kaxor\nPosition: west, 4 fuel\nSectors: OXYGEN, ?, CAVE");
    expect(parsePlanetShare(text)).toEqual({ name: "Kaxor", direction: "west", distance: 4, sectors: ["OXYGEN", null, "CAVE"] });
    expect(parsePlanetShare("Kaxor is great, go north")).toBeNull();
    expect(parsePlanetShare(text.replace("west", "up"))).toBeNull();
    expect(parsePlanetShare(text.replace("CAVE", "CANDY"))).toBeNull();
  });

  it("judges planets: deadly, too far or useless ones go; one is ready once an oxygen or fuel sector shows", () => {
    const { game, id } = stargazer(["astrophysician"]);
    const view = (sectors: Sector[], distance = 3) => {
      game.planets[id] = [planet("pl-1", "Alpha", distance, sectors)];
      const v = viewFor(game, id);
      return [v, v.planets[0]!] as const;
    };
    expect(judgePlanet(...view(known("OXYGEN", "MANKAROG")))).toBe("delete");
    expect(judgePlanet(...view([{ tag: "VOLCANIC_ACTIVITY", known: true }, { tag: "OXYGEN", known: false }]))).toBe("delete");
    expect(judgePlanet(...view(known("OXYGEN"), game.ship.fuel + 1))).toBe("delete");
    expect(judgePlanet(...view(known("FOREST", "DESERT")))).toBe("delete");
    // Ready on the first oxygen or fuel sector, without a full analysis (owner, 2026-11-18).
    expect(judgePlanet(...view([{ tag: "OXYGEN", known: true }, { tag: "FOREST", known: false }]))).toBe("ready");
    expect(judgePlanet(...view([{ tag: "FOREST", known: true }, { tag: "OXYGEN", known: false }]))).toBe("analyze");
    expect(judgePlanet(...view(known("OXYGEN", "FOREST")))).toBe("ready");
    expect(judgePlanet(...view(known("HYDROCARBON")))).toBe("ready");
  });

  it("is only for an Astrophysicist, and has nothing to do once its destination is shared and it holds maxPlanets", async () => {
    const other = stargazer(["pilot"]);
    expect(astro.options(viewFor(other.game, other.id), memory())).toEqual([]);
    const { game, id } = stargazer(["astrophysician"]);
    expect(astro.options(viewFor(game, id), memory())).toHaveLength(1);
    game.planets[id] = [planet("pl-1", "Alpha", 3, known("OXYGEN")), planet("pl-2", "Beta", 4, known("HYDROCARBON"))];
    const { game: after, taken } = await astroCycle(game, id, new GoalBot(1, 2, [astro]));
    expect(taken.filter((a) => a !== "move" && a !== "chat")).toEqual(["sharePlanet"]);
    expect(after.sharedPlanets.map((e) => e.planet)).toEqual(["pl-1"]);
    expect(astro.options(viewFor(after, id), memory())).toEqual([]);
  });

  it("deletes useless planets, analyzes, then scans down to the AP reserve, every cycle", async () => {
    const { game, id } = stargazer(["astrophysician"], 6);
    game.planets[id] = [
      planet("pl-1", "Alpha", 3, [
        { tag: "OXYGEN", known: false },
        { tag: "HYDROCARBON", known: false },
      ]),
      planet("pl-2", "Beta", 3, known("FOREST", "DESERT")),
    ];
    const bot = new GoalBot(1, 2, [astro]);
    const { game: after, taken } = await astroCycle(game, id, bot);
    const work = taken.filter((a) => a !== "move" && a !== "chat");
    // Beta goes for free; 6 AP -> 2 AP reserve: analyze Alpha (2 sectors for the Astrophysicist), share it, scan (2 AP).
    expect(work).toEqual(["delete_planet", "analyze_planet", "sharePlanet", "scan_planet"]);
    expect(after.players.find((p) => p.id === id)!.ap).toBe(2);
    expect(parsePlanetShare(after.sharedPlanets[0]!.text)?.name).toBe("Alpha");
    // Not once a day any more (#417): more AP in the next cycle is spent on the search too.
    const next = newCycle(after);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const refilled = edit(next.state, id, (p) => (p.ap = 8));
    expect(await bot.decideAction(viewFor(refilled, id))).not.toEqual({ type: "ready" });
  });

  it("prefers a planet with something other than the last expedition's kind, then the nearest", () => {
    const { game, id } = stargazer(["astrophysician"]);
    game.planets[id] = [planet("pl-1", "Near", 2, known("OXYGEN")), planet("pl-2", "Far", 6, known("HYDROCARBON"))];
    const view = viewFor(game, id);
    expect(chooseDestination(view, null)?.name).toBe("Near");
    expect(chooseDestination(view, "fuel")?.name).toBe("Near");
    expect(chooseDestination(view, "oxygen")?.name).toBe("Far");
  });
});

describe("travel: the Commander (#417)", () => {
  type Planet = GameState["planets"][string][number];
  const planet = (id: string, name: string, direction: Planet["direction"], distance: number): Planet =>
    ({ id, name, direction, distance, size: 2, sectors: [{ tag: "OXYGEN", known: true }, { tag: "FOREST", known: true }] }) as Planet;

  /** A Commander with AP to spare, and `planets` found by someone else and shared in the bots' format (or `text`). */
  function commander(planets: Planet[], text?: (p: Planet) => string) {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.ap = 8;
      p.mp = 12;
    });
    const finder = game.players.find((p) => p.id !== id)!.id;
    game.titles.commander = id;
    game.planets[finder] = planets;
    game.sharedPlanets = planets.map((p, i) => ({ id: `sp-${i}`, planet: p.id, name: p.name, sectors: [], text: text?.(p) ?? formatPlanetShare({ ...p, sectors: ["OXYGEN", "FOREST"] }), by: finder, day: 1, cycleOfDay: 1, stale: false, reports: [] }));
    return { game, id };
  }

  it("turns the shorter way", () => {
    expect(turnsTo("north", "east")).toEqual({ left: 3, right: 1 });
    expect(turnsTo("north", "west")).toEqual({ left: 1, right: 3 });
    expect(turnsTo("south", "south")).toEqual({ left: 0, right: 0 });
  });

  it("goes to the latest applicable share in the bots' format that the fuel reaches", () => {
    const { game, id } = commander([planet("pl-1", "Old", "west", 3), planet("pl-2", "New", "east", 4)]);
    expect(sharedDestination(viewFor(game, id))?.name).toBe("New");
    game.sharedPlanets[1]!.stale = true;
    expect(sharedDestination(viewFor(game, id))?.name).toBe("Old");
    game.sharedPlanets[0]!.text = "Old is great, go west";
    expect(sharedDestination(viewFor(game, id))).toBeNull();
    const far = commander([planet("pl-1", "Far", "west", 5)]);
    far.game.ship.fuel = 4;
    expect(sharedDestination(viewFor(far.game, far.id))).toBeNull();
  });

  it("is only for the Commander, and not while traveling or in orbit", () => {
    const { game, id } = commander([planet("pl-1", "Kaxor", "east", 3)]);
    expect(travel.options(viewFor(game, id), memory())).toHaveLength(1);
    expect(travel.options(viewFor({ ...game, titles: { ...game.titles, commander: null } }, id), memory())).toEqual([]);
    // In orbit only the request for the fuel to leave (fuel relay), once.
    expect(travel.options(viewFor({ ...game, navigation: { ...game.navigation, orbit: "pl-9" } }, id), memory()).map((g) => g.key)).toEqual(["fuelRequest:1"]);
    const askedInOrbit = memory();
    askedInOrbit.fuel.request = { level: 1, orbit: true, by: id, cycle: game.cycle, seq: 0 };
    expect(travel.options(viewFor({ ...game, navigation: { ...game.navigation, orbit: "pl-9" } }, id), askedInOrbit)).toEqual([]);
    expect(travel.options(viewFor({ ...game, navigation: { ...game.navigation, arriving: { planet: null } } }, id), memory())).toEqual([]);
  });

  it("asks for the fuel, turns, and after FUEL_WAIT_CYCLES without a report loads exactly the distance itself and travels", async () => {
    const { game, id } = commander([planet("pl-1", "Kaxor", "east", 3)]);
    const fuel = game.ship.fuel;
    const { game: after, taken } = await play(game, id, new GoalBot(1, 2, [travel]), 80, (g) => g.navigation.orbit !== null);
    expect(after.chat.filter((m) => m.from === id && m.text.startsWith("Fuel:")).map((m) => m.text)[0]).toBe(formatFuelNeed(3)); // then "Fuel: need 1" in orbit
    // Nothing from the tanks in the cycles it waits.
    let waiting = game;
    const waitBot = new GoalBot(1, 2, [travel]);
    for (let c = 0; c < FUEL_WAIT_CYCLES; c++) {
      const r = await untilReady(waiting, id, waitBot);
      expect(r.taken.map((a) => a.type).filter((t) => t.includes("fuel") || t === "check_combustion")).toEqual([]);
      waiting = newCycleOk(r.game);
    }
    const work = taken.map((a) => a.type).filter((t) => t !== "move" && !t.startsWith("report_"));
    expect(work.slice(0, 2)).toEqual(["turn_ship", "check_combustion"]);
    expect(work.filter((t) => t === "take_fuel")).toHaveLength(3);
    expect(work.filter((t) => t === "load_fuel")).toHaveLength(3);
    // North to east: one right turn.
    expect(taken.filter((a) => a.type === "turn_ship")).toEqual([expect.objectContaining({ side: "right" })]);
    expect(work.at(-1)).toBe("travel");
    expect(after.ship.fuel).toBe(fuel - 3);
    expect(after.ship.combustion).toBe(0);
    expect(after.navigation.orbit ?? after.navigation.arriving?.planet).toBe("pl-1");
    expect(after.phase).toBe("playing");
    expect(combustionReading(viewFor(after, id), memory())).toBeNull();
  });

  it("unloads what the chamber holds beyond the distance", async () => {
    const { game, id } = commander([planet("pl-1", "Kaxor", "north", 2)]);
    game.ship.combustion = 4;
    const { game: after, taken } = await play(game, id, new GoalBot(1, 2, [travel]), 60);
    const work = taken.map((a) => a.type).filter((t) => t !== "move" && !t.startsWith("report_"));
    expect(work).toEqual(["check_combustion", "unload_fuel", "unload_fuel", "travel"]);
    expect(after.navigation.orbit ?? after.navigation.arriving?.planet).toBe("pl-1");
  });

  it("fetches fuel from the other tank when the nearest one is broken", async () => {
    const { game, id } = commander([planet("pl-1", "Kaxor", "north", 2)]);
    game.equipment.STORAGE_A_1 = game.equipment.STORAGE_A_1!.map((e) => (e.type === "FUEL_TANK" ? { ...e, broken: true } : e));
    const { game: after, taken } = await play(game, id, new GoalBot(1, 2, [travel]), 80, (g) => g.navigation.orbit !== null);
    expect(taken.filter((a) => a.type === "take_fuel").map((a) => (a as { equipment: string }).equipment)).toEqual(["STORAGE_B_1:FUEL_TANK", "STORAGE_B_1:FUEL_TANK"]);
    expect(after.navigation.orbit ?? after.navigation.arriving?.planet).toBe("pl-1");
  });

  it("turns the long way round when the short way's reactor is broken", async () => {
    const { game, id } = commander([planet("pl-1", "Kaxor", "east", 2)]);
    game.ship.combustion = 2;
    game.equipment.MOTOR_ROOM = game.equipment.MOTOR_ROOM!.map((e) => (e.id === "MOTOR_ROOM:reac_b" ? { ...e, broken: true } : e));
    const { taken } = await play(game, id, new GoalBot(1, 2, [travel]), 60);
    expect(taken.filter((a) => a.type === "turn_ship").map((a) => (a as { side: string }).side)).toEqual(["left", "left", "left"]);
    expect(taken.map((a) => a.type)).toContain("travel");
  });

  it("with a helper's report, only turns and travels: no tank, no Motor Room", async () => {
    const { game, id } = commander([planet("pl-1", "Kaxor", "east", 2)]);
    const bot = new GoalBot(1, 2, [travel]);
    const first = await untilReady(game, id, bot);
    expect(first.game.ship.combustion).toBe(0);
    let state = answerFuel(first.game, id);
    state.hunters.list = Array.from({ length: HOLD_HUNTER_TRIGGER }, (_, i) => ({ id: `h-${i}`, hp: 4, hitChance: 0, target: null, type: "hunter" as const, countdown: null }));
    state = newCycleOk(state);
    const { game: after, taken } = await untilReady(state, id, bot);
    const work = [...first.taken, ...taken].map((a) => a.type).filter((t) => t !== "move" && !t.startsWith("report_"));
    expect(work).toEqual(["turn_ship", "travel"]);
    expect(after.navigation.arriving?.planet).toBe("pl-1");
  });

  it("may spend the AP reserve: at 2 AP on the bridge, fuel loaded, it still turns and travels when a jump triggers", async () => {
    const { game: start, id } = commander([planet("pl-1", "Kaxor", "east", 2)]);
    const game = edit(start, id, (p) => {
      p.ap = 2;
      p.room = "COMMAND_CENTER";
    });
    game.ship.combustion = 2;
    game.hunters.list = Array.from({ length: HOLD_HUNTER_TRIGGER }, (_, i) => ({
      id: `h-${i}`,
      hp: 4,
      hitChance: 0,
      target: null,
      type: "hunter" as const,
      countdown: null,
    }));
    const { game: after, taken } = await play(game, id, new GoalBot(1, 2, [travel]), 40);
    expect(taken.map((a) => a.type).filter((t) => t !== "move" && !t.startsWith("report_"))).toEqual(["check_combustion", "turn_ship", "travel"]);
    expect(after.chat.find((m) => m.channel === "announcements" && m.system?.key === "shipMoving")?.cycle).toBe(game.cycle);
    expect(after.navigation.orbit ?? after.navigation.arriving?.planet).toBe("pl-1");
  });
});

describe("travel: the Commander leaves orbit (#417)", () => {
  /** A Commander in orbit around Orbis (2 sectors, shared in the bots' format) with AP to spare, the chamber empty. */
  function inOrbit() {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.ap = 8;
      p.mp = 12;
    });
    const finder = game.players.find((p) => p.id !== id)!.id;
    game.titles.commander = id;
    game.ship.combustion = 0;
    game.planets[finder] = [
      { id: "pl-1", name: "Orbis", direction: "north", distance: 2, size: 2, picture: 1, revealed: 2, sectors: [{ tag: "OXYGEN", known: true, explored: true }, { tag: "FOREST", known: true, explored: true }] },
    ] as GameState["planets"][string];
    game.navigation = { ...game.navigation, arriving: null, orbit: "pl-1" };
    game.sharedPlanets = [{ id: "sp-1", planet: "pl-1", name: "Orbis", sectors: [], text: formatPlanetShare({ name: "Orbis", direction: "north", distance: 2, sectors: ["OXYGEN", "FOREST"] }), by: finder, day: 1, cycleOfDay: 1, stale: false, reports: ["ex-1"] }];
    // Published under the planet's entry (#676): both sectors explored.
    game.expeditions = [{ id: "ex-1", members: [finder], crew: [game.players.find((p) => p.id === finder)!.character], planet: "Orbis", events: explored(["OXYGEN", "FOREST"]) }];
    return { game, id };
  }
  /** One expedition's events exploring `tags`, after its landing. */
  function explored(tags: string[]): GameState["expeditions"][number]["events"] {
    return [{ sector: "LANDING", kind: "nothing" }, ...tags.map((sector) => ({ sector, kind: "nothing" as const }))];
  }
  /** The orbited planet with only `tags` explored by its published reports. */
  const exploredOnly = (game: GameState, tags: string[]): GameState => ({ ...game, expeditions: [{ ...game.expeditions[0]!, events: explored(tags) }] });
  /** A memory that has read the Commander's request for the fuel to leave (fuel relay), so only leaving is offered. */
  const asked = () => {
    const m = memory();
    m.fuel.request = { level: 1, orbit: true, by: "x", cycle: 1, seq: 0 };
    return m;
  };

  it("waits while a sector is unexplored by the published reports, an expedition is out, or a ship is in flight", () => {
    const { game, id } = inOrbit();
    expect(travel.options(viewFor(game, id), asked())).toHaveLength(1);
    expect(travel.options(viewFor(exploredOnly(game, ["OXYGEN"]), id), asked())).toEqual([]);
    const flying = edit(game, game.players.find((p) => p.id !== id && p.alive)!.id, (p) => (p.room = "ICARUS_CRAFT"));
    expect(travel.options(viewFor(flying, id), asked())).toEqual([]);
    expect(travel.options(viewFor({ ...game, titles: { ...game.titles, commander: null } }, id), asked())).toEqual([]);
  });

  it("leaves once a bot in the bay said the planet is done or the Icarus lost, with no shared report (owner, 2026-11-19)", () => {
    const { game, id } = inOrbit();
    const noReports = exploredOnly(game, []);
    expect(travel.options(viewFor(noReports, id), asked())).toEqual([]);
    const done = asked();
    done.expeditionEnd.done.add("Orbis");
    expect(travel.options(viewFor(noReports, id), done)).toHaveLength(1);
    const elsewhere = asked();
    elsewhere.expeditionEnd.done.add("Elsewhere");
    expect(travel.options(viewFor(noReports, id), elsewhere)).toEqual([]);
    const lost = asked();
    lost.expeditionEnd.noIcarus = true;
    expect(travel.options(viewFor(noReports, id), lost)).toHaveLength(1);
    // The other conditions stay: nobody out in a ship.
    const flying = edit(noReports, noReports.players.find((p) => p.id !== id && p.alive)!.id, (p) => (p.room = "ICARUS_CRAFT"));
    expect(travel.options(viewFor(flying, id), done)).toEqual([]);
  });

  it("checks the chamber, loads 1 fuel, and leaves orbit from the bridge", async () => {
    const { game, id } = inOrbit();
    const fuel = game.ship.fuel;
    const bot = new GoalBot(1, 2, [travel]);
    let state = game;
    const work: string[] = [];
    for (let t = 0; t < 60 && !work.includes("leave_orbit"); t++) {
      const r = await play(state, id, bot, 1);
      state = r.game;
      work.push(...r.taken.map((a) => a.type).filter((type) => type !== "move" && !type.startsWith("report_")));
    }
    expect(work).toEqual(["check_combustion", "take_fuel", "load_fuel", "leave_orbit"]);
    expect(state.navigation.orbit).toBeNull();
    expect(state.chat.some((m) => m.channel === "announcements" && m.system?.key === "leftOrbit")).toBe(true);
    expect(state.ship.fuel).toBe(fuel - 1);
    expect(state.ship.combustion).toBe(0);
  });
});

describe("travel holds & escape jumps (#421)", () => {
  type Planet = GameState["planets"][string][number];
  const makeHunters = (n: number): GameState["hunters"]["list"] =>
    Array.from({ length: n }, (_, i) => ({ id: `h-${i}`, hp: 4, hitChance: 0, target: null, type: "hunter", countdown: null }));
  const planet = (id: string, name: string, direction: Planet["direction"], distance: number): Planet =>
    ({ id, name, direction, distance, size: 2, sectors: [{ tag: "OXYGEN", known: true }] }) as Planet;

  /** The Commander's first cycle of preparing (ask, walk, turn), then a helper's fuel report (the fuel relay). */
  const prepare = async (game: GameState, id: string, bot: GoalBot) => {
    const r = await untilReady(game, id, bot);
    const after = await untilReady(answerFuel(r.game, id), id, bot); // reads the report; holding, so nothing to do
    return { game: after.game, taken: [...r.taken, ...after.taken] };
  };

  function commander(planets: Planet[] = []) {
    const { game: start, id } = setup(1, noHunters(noIncidents(config)));
    const game = edit(start, id, (p) => {
      p.ap = 8;
      p.mp = 12;
    });
    const finder = game.players.find((p) => p.id !== id)!.id;
    game.titles.commander = id;
    game.planets[finder] = planets;
    game.sharedPlanets = planets.map((p, i) => ({
      id: `sp-${i}`,
      planet: p.id,
      name: p.name,
      sectors: [],
      text: formatPlanetShare({ ...p, sectors: ["OXYGEN"] }),
      by: finder,
      day: 1,
      cycleOfDay: 1,
      stale: false,
      reports: [],
    }));
    return { game, id };
  }

  it("parses and tracks the jump-hold chat lines cleanly", () => {
    expect(parseJumpHold(HOLD_JUMP_LINE)).toBe("hold");
    expect(parseJumpHold(JUMP_NOW_LINE)).toBe("now");
    expect(parseJumpHold(CANCEL_HOLD_LINE)).toBe("off");
    expect(parseJumpHold("Jump now!")).toBeNull();
    const { game, id } = commander();
    expect(isHoldingJump(viewFor(game, id), memory())).toBe(false);
    const held = applyInput(game, { type: "chat", channel: "global", text: HOLD_JUMP_LINE, by: id });
    expect(held.ok).toBe(true);
    if (!held.ok) return;
    expect(isHoldingJump(viewFor(held.state, id), memory())).toBe(true);
    expect(holdStartCycle(viewFor(held.state, id), memory())).toBe(held.state.cycle);
    const off = applyInput(held.state, { type: "chat", channel: "global", text: CANCEL_HOLD_LINE, by: id });
    expect(off.ok).toBe(true);
    if (!off.ok) return;
    expect(isHoldingJump(viewFor(off.state, id), memory())).toBe(false);
  });

  it("prepares and holds an escape jump with 'Jump: hold' until 5 hunters attack, then jumps and posts 'Jump: off'", async () => {
    const { game, id } = commander([]);
    const bot = new GoalBot(1, 2, [travel]);
    const { game: prepared, taken } = await prepare(game, id, bot);
    expect(taken.filter((a) => a.type === "travel")).toEqual([]);
    expect(prepared.ship.combustion).toBe(1);
    expect(prepared.players.find((p) => p.id === id)!.room).toBe("COMMAND_CENTER");
    expect(isHoldingJump(viewFor(prepared, id), memory())).toBe(true);

    // 4 hunters: still holds.
    prepared.hunters.list = makeHunters(HOLD_HUNTER_TRIGGER - 1);
    const next = newCycle(edit(prepared, id, (p) => (p.ap = 6)));
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const { game: stillHeld } = await untilReady(next.state, id, bot);
    expect(stillHeld.navigation.arriving).toBeNull();
    expect(isHoldingJump(viewFor(stillHeld, id), memory())).toBe(true);

    // 5 hunters: jumps and posts 'Jump: off'.
    stillHeld.hunters.list = makeHunters(HOLD_HUNTER_TRIGGER);
    const next2 = newCycle(stillHeld);
    expect(next2.ok).toBe(true);
    if (!next2.ok) return;
    const { game: jumped, taken: taken2 } = await untilReady(next2.state, id, bot);
    expect(taken2.map((a) => a.type)).toContain("travel");
    expect(jumped.navigation.arriving).toEqual({ planet: null });
    expect(isHoldingJump(viewFor(jumped, id), memory())).toBe(false);
  });

  it("with someone out in a patrol ship at the trigger, posts 'Jump: now' and jumps only once the minimap shows them aboard", async () => {
    const { game, id } = commander([]);
    const bot = new GoalBot(1, 2, [travel]);
    const { game: held } = await prepare(game, id, bot);
    expect(held.ship.combustion).toBe(1);

    const pilotId = held.players.find((p) => p.id !== id && p.alive)!.id;
    let out = edit(held, pilotId, (p) => (p.room = "PATROL_SHIP_A_0"));
    out.patrolShips["PATROL_SHIP_A_0"]!.out = true;
    out.hunters.list = makeHunters(HOLD_HUNTER_TRIGGER);
    expect(crewAboard(viewFor(out, id))).toBe(false);
    const next = newCycle(out);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    out = next.state;
    const { game: waiting, taken } = await untilReady(out, id, bot);
    expect(taken.map((a) => a.type)).not.toContain("travel");
    expect(isJumpDue(viewFor(waiting, id), memory())).toBe(true);
    expect(waiting.navigation.arriving).toBeNull();

    // Back aboard: the decision stands even if the count fell below the trigger, and the ship jumps.
    let landed = edit(waiting, pilotId, (p) => (p.room = "SPACESHIP_BAY_A"));
    landed.patrolShips["PATROL_SHIP_A_0"]!.out = false;
    landed.hunters.list = makeHunters(HOLD_HUNTER_TRIGGER - 2);
    expect(crewAboard(viewFor(landed, id))).toBe(true);
    const { game: jumped, taken: taken2 } = await untilReady(landed, id, bot);
    expect(taken2.map((a) => a.type)).toContain("travel");
    expect(jumped.navigation.arriving).toEqual({ planet: null });
    expect(isHoldingJump(viewFor(jumped, id), memory())).toBe(false);
  });

  it("jumps anyway 2 cycles after 'Jump: now' if someone is still out", async () => {
    const { game, id } = commander([]);
    const bot = new GoalBot(1, 2, [travel]);
    const { game: held } = await prepare(game, id, bot);
    const pilotId = held.players.find((p) => p.id !== id && p.alive)!.id;
    let state = edit(held, pilotId, (p) => (p.room = "PATROL_SHIP_A_0"));
    state.patrolShips["PATROL_SHIP_A_0"]!.out = true;
    state.hunters.list = makeHunters(HOLD_HUNTER_TRIGGER);
    for (let i = 0; i <= JUMP_WAIT_CYCLES; i++) {
      const next = newCycle(state);
      expect(next.ok).toBe(true);
      if (!next.ok) return;
      const { game: after, taken } = await untilReady(next.state, id, bot);
      state = after;
      if (i < JUMP_WAIT_CYCLES) {
        expect(taken.map((a) => a.type)).not.toContain("travel");
        state.players.find((p) => p.id === pilotId)!.room = "PATROL_SHIP_A_0"; // still out
      } else expect(taken.map((a) => a.type)).toContain("travel");
    }
    expect(state.navigation.arriving).toEqual({ planet: null });
  });

  it("prepares a 1-fuel escape jump when no destination is shared (and never runs for a human Commander)", async () => {
    const { game, id } = commander([]);
    expect(targetJump(viewFor({ ...game, titles: { ...game.titles, commander: null } }, id), 0)).not.toBeNull();
    expect(travel.options(viewFor({ ...game, titles: { ...game.titles, commander: null } }, id), memory())).toEqual([]);

    const bot = new GoalBot(1, 2, [travel]);
    const { game: held } = await prepare(game, id, bot);
    expect(held.ship.combustion).toBe(1);
    expect(isHoldingJump(viewFor(held, id), memory())).toBe(true);

    held.hunters.list = makeHunters(HOLD_HUNTER_TRIGGER);
    const next = newCycle(held);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const { game: jumped, taken } = await untilReady(next.state, id, bot);
    expect(taken.map((a) => a.type)).toContain("travel");
    expect(jumped.navigation.arriving).toEqual({ planet: null });
    expect(isHoldingJump(viewFor(jumped, id), memory())).toBe(false);
  });

  it("keeps holding an escape jump at low oxygen (Run D: empty space brings no oxygen)", async () => {
    const { game, id } = commander([]);
    const bot = new GoalBot(1, 2, [travel]);
    const { game: held } = await prepare(game, id, bot);
    expect(isHoldingJump(viewFor(held, id), memory())).toBe(true);
    held.ship.oxygen = 4;
    const next = newCycle(held);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    next.state.hunters.list = [];
    next.state.hunters.points = 0;
    const { game: still, taken } = await untilReady(next.state, id, bot);
    expect(taken.map((a) => a.type)).not.toContain("travel");
    expect(still.navigation.arriving).toBeNull();
    expect(isHoldingJump(viewFor(still, id), memory())).toBe(true);
  });

  it("upgrades a held 1-fuel escape jump when an Astrophysicist shares a planet mid-hold", async () => {
    const { game, id } = commander([]);
    const bot = new GoalBot(1, 2, [travel]);
    const { game: held } = await prepare(game, id, bot);
    expect(held.ship.combustion).toBe(1);
    expect(isHoldingJump(viewFor(held, id), memory())).toBe(true);

    const finder = held.players.find((p) => p.id !== id)!.id;
    const pl = planet("pl-2", "Boreas", "west", 3);
    held.planets[finder] = [pl];
    held.sharedPlanets.push({
      id: "sp-late",
      planet: pl.id,
      name: pl.name,
      sectors: [],
      text: formatPlanetShare({ ...pl, sectors: ["OXYGEN"] }),
      by: finder,
      day: held.day,
      cycleOfDay: ((held.cycle - 1) % DEFAULT_CONFIG.cyclesPerDay) + 1,
      stale: false,
      reports: [],
    });
    const next = newCycle(edit(held, id, (p) => (p.ap = 8)));
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const { game: asked } = await untilReady(next.state, id, bot);
    expect(asked.chat.at(-1)?.text).toBe(formatFuelNeed(3)); // the relay: asks for the new distance, turns, waits
    expect(asked.navigation.heading).toBe("west");
    const upgraded = answerFuel(asked, id);
    expect(upgraded.ship.combustion).toBe(3);
    expect(upgraded.navigation.arriving).toBeNull();
  });

  it("jumps to a shared planet as soon as it is prepared: 'Jump: hold', 'Jump: now', then the jump, with no hunters (Run B)", async () => {
    const { game, id } = commander([planet("pl-1", "Kaxor", "north", 2)]);
    game.ship.oxygen = 30;
    game.hunters.list = [];
    game.hunters.points = 0;
    const bot = new GoalBot(1, 2, [travel]);
    const { game: prepared, taken } = await prepare(game, id, bot); // the fuel relay's report
    expect(taken.map((a) => a.type)).not.toContain("travel");
    const { game: jumped, taken: next } = await untilReady(newCycleOk(prepared), id, bot); // no hunters, no hold: it goes
    expect(next.map((a) => a.type)).toContain("travel");
    expect(jumped.navigation.arriving?.planet).toBe("pl-1");
    const lines = jumped.chat.filter((m) => m.from === id && parseJumpHold(m.text) !== null).map((m) => m.text);
    expect(lines).toEqual([HOLD_JUMP_LINE, JUMP_NOW_LINE, CANCEL_HOLD_LINE]);
    // A pilot reading the hold line with a planet shared stays docked: the jump is due.
    const pilotId = game.players.find((p) => p.id !== id && p.alive)!.id;
    const posted = applyInput(game, { type: "chat", channel: "global", text: HOLD_JUMP_LINE, by: id });
    expect(posted.ok).toBe(true);
    if (!posted.ok) return;
    expect(jumpDueByChat(viewFor(posted.state, pilotId), memory())).toBe(true);
  });

  it("jumps after 4 days of holding an escape jump", async () => {
    // 4 days: backdate the hold (as the bot read it) rather than play 32 cycles (starvation and hull damage would end the game first).
    const { game: timeStart, id: timeId } = commander([]);
    timeStart.ship.combustion = 1;
    const timeBot = new GoalBot(1, 2, [travel]);
    const { game: timeHeld } = await untilReady(timeStart, timeId, timeBot);
    const holdLine = timeHeld.chat.find((m) => m.channel === "global" && m.text === HOLD_JUMP_LINE)!;
    const waitCycles = HOLD_MAX_DAYS * DEFAULT_CONFIG.cyclesPerDay;
    holdLine.cycle = timeHeld.cycle + 1 - (waitCycles - 1);
    memoryOf(timeBot).jump.since = memoryOf(timeBot).holdSince = holdLine.cycle;
    timeHeld.hunters.points = 0;
    const almost = newCycle(timeHeld);
    expect(almost.ok).toBe(true);
    if (!almost.ok) return;
    almost.state.hunters.list = [];
    almost.state.hunters.points = 0;
    const { game: stillHolding } = await untilReady(almost.state, timeId, timeBot);
    expect(stillHolding.navigation.arriving).toBeNull();
    expect(isHoldingJump(viewFor(stillHolding, timeId), memory())).toBe(true);
    const last = newCycle(stillHolding);
    expect(last.ok).toBe(true);
    if (!last.ok) return;
    last.state.hunters.list = [];
    const { game: timedOut } = await untilReady(last.state, timeId, timeBot);
    expect(timedOut.navigation.arriving).toEqual({ planet: null });
    expect(isHoldingJump(viewFor(timedOut, timeId), memory())).toBe(false);
  });

  it("keeps 1 AP and bridge reach while running other goals during a hold, and wakes from rest on jump trigger", async () => {
    const { game: start, id } = commander([]);
    start.ship.combustion = 1;
    const bot = new GoalBot(1, 2, SOLO_GOALS);
    const { game: initialHold } = await untilReady(start, id, bot);
    expect(isHoldingJump(viewFor(initialHold, id), memory())).toBe(true);

    // At 1 AP, 0 MP on the bridge with other goals available, the Commander keeps that 1 AP and bridge reach.
    const atBridge = edit(initialHold, id, (p) => {
      p.room = "COMMAND_CENTER";
      p.ap = 1;
      p.mp = 0;
    });
    const { game: held } = await untilReady(atBridge, id, bot);
    expect(held.players.find((p) => p.id === id)!.ap).toBeGreaterThanOrEqual(1);
    expect(canAfford(viewFor(held, id), "MEDBAY", 0, 0, memory())).toBe(false);
    // With 1 AP and enough MP for the round trip to BEDROOM_A, can afford a 0-AP goal there, but not a 1-AP goal.
    const roundTripMp = 8;
    const spareMp = edit(held, id, (p) => {
      p.room = "COMMAND_CENTER";
      p.ap = 1;
      p.mp = roundTripMp;
    });
    expect(canAfford(viewFor(spareMp, id), "BEDROOM_A", 0, 0, memory())).toBe(true);
    expect(canAfford(viewFor(spareMp, id), "BEDROOM_A", 1, 0, memory())).toBe(false);

    // Put Commander to rest on the ship while holding, then wake at 5 hunters to jump.
    const resting = edit(held, id, (p) => {
      p.room = "BEDROOM_A";
      p.ap = 2;
      p.mp = 12;
      p.lyingIn = held.equipment.BEDROOM_A!.find((e) => e.type === "BED")!.id;
      p.modifiers.push("lying_down");
    });
    const sleepBot = bot; // keeps its chamber reading in memory (the log line stays in the chamber room)
    const s1 = await sleepBot.decideAction(viewFor(resting, id));
    expect(s1).toEqual({ type: "ready" });
    expect(sleepBot.current).toMatch(/^rest:/);
    resting.hunters.list = makeHunters(HOLD_HUNTER_TRIGGER);
    const woken = newCycle(resting);
    expect(woken.ok).toBe(true);
    if (!woken.ok) return;
    const { game: jumped, taken } = await untilReady(woken.state, id, sleepBot);
    expect(taken.map((a) => a.type)).toContain("travel");
    expect(jumped.navigation.arriving).toEqual({ planet: null });
  });

  /** Pushes enough unrelated global lines that every earlier page leaves the state (#427). */
  const scrollGlobal = (game: GameState, by: string): void => {
    for (let i = 0; i <= 2 * CHAT_PAGE; i++) pushChat(game, "global", { from: by, isBot: false, text: `filler ${i}` });
  };
  const memoryOf = (bot: GoalBot) => (bot as unknown as { memory: ReturnType<typeof memory> }).memory;

  it("keeps a hold through chat pagination: no re-post, and the clock runs from the first line (#427)", async () => {
    const { game: start, id } = commander([]);
    start.ship.combustion = 1;
    const bot = new GoalBot(1, 2, [travel]);
    const { game: held } = await prepare(start, id, bot);
    const since = holdStartCycle(viewFor(held, id), memory())!;
    scrollGlobal(held, held.players.find((p) => p.id !== id)!.id);
    expect(viewFor(held, id).chat.some((m) => m.text === HOLD_JUMP_LINE)).toBe(false);
    held.hunters.points = 0;
    const next = newCycle(held);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    next.state.hunters.list = [];
    const { game: again, taken } = await untilReady(next.state, id, bot);
    expect(taken.map((a) => a.type)).not.toContain("travel");
    expect(again.chat.some((m) => m.text === HOLD_JUMP_LINE)).toBe(false); // not posted again
    expect(memoryOf(bot).holdSince).toBe(since);
    expect(memoryOf(bot).jump.since).toBe(since);

    // The trigger still fires off the remembered hold: the ship jumps and posts "Jump: off".
    again.hunters.list = makeHunters(HOLD_HUNTER_TRIGGER);
    const { game: jumped, taken: taken2 } = await untilReady(again, id, bot);
    expect(taken2.map((a) => a.type)).toContain("travel");
    expect(jumped.chat.at(-1)?.text).toBe(CANCEL_HOLD_LINE);
    await bot.decideAction(viewFor(jumped, id));
    expect(memoryOf(bot).holdSince).toBeNull();
    expect(memoryOf(bot).jump.since).toBeNull();
  });

  it("keeps a hold across a room restart: no second 'Jump: hold', and the same holdSince (#440)", async () => {
    const { game: start, id } = commander([]);
    start.ship.combustion = 1;
    const before = new GoalBot(1, 2, [travel]);
    const { game: held } = await untilReady(start, id, before);
    const since = holdStartCycle(viewFor(held, id), memory())!;
    scrollGlobal(held, held.players.find((p) => p.id !== id)!.id);
    held.hunters.points = 0;
    const next = newCycle(held);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    next.state.hunters.list = [];
    // Stored as Durable Object storage does (structured clone), then read back by the bot the restarted room makes.
    const stored = structuredClone(before.snapshot());
    const fresh = new GoalBot(2, 2, [travel]);
    const { game: unrestored } = await untilReady(structuredClone(next.state), id, fresh);
    expect(unrestored.chat.some((m) => m.text === HOLD_JUMP_LINE)).toBe(true); // what a restart did before
    const bot = new GoalBot(2, 2, [travel]);
    expect(bot.restore(stored)).toBe(true);
    const { game: again, taken } = await untilReady(next.state, id, bot);
    expect(taken.map((a) => a.type)).not.toContain("travel");
    expect(again.chat.some((m) => m.text === HOLD_JUMP_LINE)).toBe(false);
    expect(memoryOf(bot).holdSince).toBe(since);
    expect(memoryOf(bot).jump.since).toBe(since);
  });

  it("restores every remembered fact, drops another version's snapshot, and fills fields added since (#440)", async () => {
    const { game, id } = commander([]);
    const bot = new GoalBot(1, 2, []);
    await bot.decideAction(viewFor(game, id));
    const full = (b: GoalBot) => (b as unknown as { memory: BotMemory }).memory;
    const m = full(bot);
    m.shrinks.add(id); // a Shrink that has announced itself
    m.once.add("setOutPots");
    m.today.add("tendPlants");
    m.items.rooms.set("extinguisher", new Set(["LABORATORY"]));
    m.fires.burning.add("FRONT_CORRIDOR");
    m.cancelHold = true;
    m.heading = "east";
    const stored = structuredClone(bot.snapshot());

    const restored = new GoalBot(7, 2, []);
    expect(restored.restore(stored)).toBe(true);
    expect(restored.snapshot()).toEqual(bot.snapshot());
    const r = full(restored);
    expect(r.shrinks.has(id)).toBe(true);
    expect(r.items.rooms.get("extinguisher")?.has("LABORATORY")).toBe(true);
    expect(r.fires.burning.has("FRONT_CORRIDOR")).toBe(true);

    const other = new GoalBot(7, 2, []);
    expect(other.restore({ ...stored, version: BOT_MEMORY_VERSION + 1 })).toBe(false);
    expect(other.restore(undefined)).toBe(false);
    expect(memoryOf(other).shrinks.size).toBe(0);
    expect(other.snapshot()).toEqual(new GoalBot(7, 2, []).snapshot());

    // A field this build has and the stored snapshot lacks comes out at a fresh bot's value.
    const { heading: _, ...older } = stored;
    const filled = new GoalBot(7, 2, []);
    expect(filled.restore(older)).toBe(true);
    expect(full(filled).heading).toBeNull();
    expect(memoryOf(filled).shrinks.has(id)).toBe(true);
  });

  it("lets a pilot remember a due jump after its line scrolls out of chat (#427)", () => {
    const { game: start, id: commanderId } = commander([]);
    const pilotId = start.players.find((p) => p.id !== commanderId)!.id;
    const game = edit(start, pilotId, (p) => {
      p.room = "SPACESHIP_BAY_A";
      p.ap = 10;
      p.mp = 12;
      p.skills = ["pilot"];
      p.resources.shoot = 0;
    });
    game.hunters.list = makeHunters(3);
    const nowRes = applyInput(game, { type: "chat", channel: "global", text: JUMP_NOW_LINE, by: commanderId });
    expect(nowRes.ok).toBe(true);
    if (!nowRes.ok) return;
    const pilotMemory = memory();
    expect(patrolShootHunters.options(viewFor(nowRes.state, pilotId), pilotMemory)).toEqual([]);
    scrollGlobal(nowRes.state, commanderId);
    const view = viewFor(nowRes.state, pilotId);
    expect(view.chat.some((m) => m.text === JUMP_NOW_LINE)).toBe(false);
    // A fresh reader has lost the line; the pilot that read it still stays docked.
    expect(patrolShootHunters.options(view, memory())).toHaveLength(1);
    expect(patrolShootHunters.options(view, pilotMemory)).toEqual([]);
    expect(isJumpDue(view, pilotMemory)).toBe(true);
  });

  it("clears holdSince when 'Jump: off' is read (#427)", async () => {
    const { game, id: commanderId } = commander([]);
    const other = game.players.find((p) => p.id !== commanderId)!.id;
    const bot = new GoalBot(1, 2, []);
    const held = applyInput(game, { type: "chat", channel: "global", text: HOLD_JUMP_LINE, by: commanderId });
    expect(held.ok).toBe(true);
    if (!held.ok) return;
    await bot.decideAction(viewFor(held.state, other));
    expect(memoryOf(bot).holdSince).toBe(held.state.cycle);
    const off = applyInput(held.state, { type: "chat", channel: "global", text: CANCEL_HOLD_LINE, by: commanderId });
    expect(off.ok).toBe(true);
    if (!off.ok) return;
    await bot.decideAction(viewFor(off.state, other));
    expect(memoryOf(bot).holdSince).toBeNull();
    expect(isHoldingJump(viewFor(off.state, other), memoryOf(bot))).toBe(false);
  });

  it("keeps turret gunners shooting but patrol pilots docked (landing if airborne) while a jump hold is active in chat", async () => {
    const { game: start, id: commanderId } = commander([]);
    const turret = start.players.find((p) => p.id !== commanderId)!;
    const pilot = start.players.find((p) => p.id !== commanderId && p.id !== turret.id)!;
    const turretRoom = roomsWith(viewFor(start, turret.id), ["TURRET_COMMAND"])[0]!;
    const bayRoom = roomsWith(viewFor(start, pilot.id), ["PATROL_INTERFACE"])[0]!;
    let game = edit(start, turret.id, (p) => {
      p.room = turretRoom;
      p.ap = 8;
      p.skills = ["gunman"];
      p.resources.shoot = 0;
    });
    game = edit(game, pilot.id, (p) => {
      p.room = bayRoom;
      p.ap = 10;
      p.skills = ["pilot"];
      p.resources.shoot = 0;
    });
    game.hunters.list = makeHunters(3);
    for (const t of Object.values(game.equipment).flat().filter((e) => e.type === "TURRET_COMMAND")) game.turrets[t.id] = 10;

    // Without hold, gunner and pilot want to shoot.
    expect(shootHunters.options(viewFor(game, turret.id), memory())).toHaveLength(1);
    expect(patrolShootHunters.options(viewFor(game, pilot.id), memory())).toHaveLength(1);

    // A held jump changes nothing: both still fight.
    const heldRes = applyInput(game, { type: "chat", channel: "global", text: HOLD_JUMP_LINE, by: commanderId });
    expect(heldRes.ok).toBe(true);
    if (!heldRes.ok) return;
    expect(shootHunters.options(viewFor(heldRes.state, turret.id), memory())).toHaveLength(1);
    expect(patrolShootHunters.options(viewFor(heldRes.state, pilot.id), memory())).toHaveLength(1);
    // ...until its public trigger is met: the jump is due, so the pilot stays docked before any "Jump: now".
    const triggered = structuredClone(heldRes.state);
    triggered.hunters.list = makeHunters(HOLD_HUNTER_TRIGGER);
    expect(patrolShootHunters.options(viewFor(triggered, pilot.id), memory())).toEqual([]);

    // 'Jump: now': the gunner still shoots; the pilot stays docked, and lands without shooting if airborne.
    const nowRes = applyInput(heldRes.state, { type: "chat", channel: "global", text: JUMP_NOW_LINE, by: commanderId });
    expect(nowRes.ok).toBe(true);
    if (!nowRes.ok) return;
    game = nowRes.state;
    expect(isJumpDue(viewFor(game, pilot.id), memory())).toBe(true);
    expect(holdStartCycle(viewFor(game, pilot.id), memory())).toBe(heldRes.state.cycle);
    expect(shootHunters.options(viewFor(game, turret.id), memory())).toHaveLength(1);
    expect(patrolShootHunters.options(viewFor(game, pilot.id), memory())).toEqual([]);

    const airborne = edit(game, pilot.id, (p) => {
      p.room = "PATROL_SHIP_A_0";
    });
    airborne.patrolShips["PATROL_SHIP_A_0"]!.out = true;
    expect(await new GoalBot(1, 2, [patrolShootHunters]).decideAction(viewFor(airborne, pilot.id))).toEqual({
      type: "land",
      equipment: "PATROL_SHIP_A_0:PATROL_COMMAND",
    });

    // After 'Jump: off', both resume fighting.
    const offRes = applyInput(game, { type: "chat", channel: "global", text: CANCEL_HOLD_LINE, by: commanderId });
    expect(offRes.ok).toBe(true);
    if (!offRes.ok) return;
    expect(shootHunters.options(viewFor(offRes.state, turret.id), memory())).toHaveLength(1);
    expect(patrolShootHunters.options(viewFor(offRes.state, pilot.id), memory())).toHaveLength(1);
  });
});

describe("contactSol and commsOfficer (#222)", () => {
  it("Radio Expert tries contact_sol once a day while the link is down", async () => {
    const { game: start, id } = setup();
    expect(contactSol.options(viewFor(edit(start, id, (p) => (p.skills = ["pilot"])), id), memory())).toEqual([]);
    const game = edit(start, id, (p) => {
      p.skills = ["radio_expert"];
      p.ap = 6;
      p.mp = 12;
    });
    const bot = new GoalBot(1, 2, [contactSol]);
    const { game: after, taken } = await oneCycle(game, id, bot);
    const tries = taken.filter((a) => a.type === "contact_sol");
    expect(tries).toHaveLength(1);
    after.comms.linked = true;
    expect(contactSol.options(viewFor(after, id), memory())).toEqual([]);
  });

  it("Comms Officer decodes open rebel calls first, then contacts Xyloph, then updates NERON while linked", async () => {
    const { game: start, id } = setup();
    start.comms.linked = true;
    // Not the Comms Officer -> not offered.
    start.titles.comms_officer = start.players.find((p) => p.id !== id)!.id;
    expect(commsOfficer.options(viewFor(start, id), memory())).toEqual([]);

    start.titles.comms_officer = id;
    start.signals.list = start.signals.list.filter((sig) => sig.kind !== "rebel");
    addSignal(start, "rebel", start.cycle + 10, { rebel: { base: "WOLF", progress: 95 } });
    const game = edit(start, id, (p) => {
      p.room = "COMMAND_CENTER";
      p.ap = 8;
      p.resources.comp = 0;
    });
    const m = memory();
    const [goal] = commsOfficer.options(viewFor(game, id), m);
    expect(goal).toBeDefined();
    // 1. Open rebel call -> decode_rebel
    const step1 = goal!.step(viewFor(game, id), m);
    expect(step1).toMatchObject({ kind: "act", action: { type: "decode_rebel", base: "WOLF" } });
    // 2. Once rebel call is contacted, Xyloph entries remain -> contact_xyloph
    rebelCalls(game)[0]!.rebel!.progress = 100;
    const step2 = goal!.step(viewFor(game, id), m);
    expect(step2).toMatchObject({ kind: "act", action: { type: "contact_xyloph" } });
    // 3. Once all Xyloph entries are found -> update_neron
    game.comms.xyloph = [
      "NOTHING",
      "SNOW_CRASH",
      "WIREFLESS_INFIDELITY",
      "MUSH_GENOME_DATA",
      "LOST_ANALYSIS",
      "NILS_CARLSSON_CONTACT",
      "NERON_BOOST",
      "KIVANC_TERZI_CONTACT",
      "COOK_BIBLE",
      "ZONG_CHUN_SAMPLE",
      "SCHOOL_MANUALS",
      "WORKSHOP_MANUALS",
    ];
    const step3 = goal!.step(viewFor(game, id), m);
    expect(step3).toMatchObject({ kind: "act", action: { type: "update_neron" } });
  });
});

describe("item sharing (itemShare.ts) and walking to scrap", () => {
  /** A game with every metal scrap in one room, and a bot placed in `room` (default: with the scrap). */
  function scrapGame(at: "with" | "away" = "with"): { game: GameState; id: string; scrapRoom: string; other: string } {
    const { game: start, id } = setup();
    const scrapRoom = "CORRIDOR_A";
    start.items = start.items.filter((i) => i.at.kind !== "room" || i.at.id !== scrapRoom);
    for (let k = 0; k < 4; k++) {
      start.items.push({ id: `test-scrap-${k}`, type: "metal_scraps", at: { kind: "room", id: scrapRoom } });
    }
    // Only scrap is reported here (extinguishers are too, #429).
    start.items = start.items.filter((i) => i.type !== "extinguisher");
    const other = start.players.find((p) => p.id !== id && p.role === "human")!.id;
    const far = SHIP_ROOMS.map((r) => r.id).find((r) => r !== scrapRoom && (shortestPath(start.config.rooms, r, scrapRoom)?.length ?? 0) === 2)!;
    const game = edit(start, id, (p) => {
      p.room = at === "with" ? scrapRoom : far;
      p.ap = 10;
      p.mp = 12;
    });
    return { game, id, scrapRoom, other };
  }

  it("reads only its own format, a shared type and a real room", () => {
    const line = { type: "metal_scraps" as const, room: "CORRIDOR_A", present: true };
    expect(parseItemLine(formatItemLine(line))).toEqual(line);
    expect(parseItemLine(formatItemLine({ ...line, present: false }))).toEqual({ ...line, present: false });
    for (const text of ["Item: gold in CORRIDOR_A", "Item: metal_scraps in NOWHERE", "item: metal_scraps in CORRIDOR_A", "Item: metal_scraps in CORRIDOR_A please"]) expect(parseItemLine(text)).toBeNull();
  });

  it("says once where it sees scrap, and another bot learns the room from the line", () => {
    const { game, id, scrapRoom, other } = scrapGame();
    const m = memory();
    const post = observeItems(viewFor(game, id), m);
    expect(post).toEqual({ type: "chat", channel: "global", text: `Item: metal_scraps in ${scrapRoom}` });
    expect(roomsHolding(m, "metal_scraps")).toEqual([scrapRoom]);
    const said = applyInput(game, { ...post!, by: id });
    expect(said.ok).toBe(true);
    if (!said.ok) return;
    // Nobody repeats it: not the bot that said it, not another bot standing there.
    expect(observeItems(viewFor(said.state, id), m)).toBeNull();
    const elsewhere = edit(said.state, other, (p) => (p.room = SHIP_ROOMS.map((r) => r.id).find((r) => r !== scrapRoom)!));
    const theirs = memory();
    expect(observeItems(viewFor(elsewhere, other), theirs)).toBeNull();
    expect(roomsHolding(theirs, "metal_scraps")).toEqual([scrapRoom]);
    // The scrap is gone: the first bot to stand there says so, and the room is forgotten.
    const gone = structuredClone(said.state);
    gone.items = gone.items.filter((i) => i.type !== "metal_scraps");
    expect(observeItems(viewFor(gone, id), m)?.text).toBe(`Item: no metal_scraps in ${scrapRoom}`);
    expect(roomsHolding(m, "metal_scraps")).toEqual([]);
  });

  it("walks to a room it knows holds scrap and patches the hull there, only below 50", async () => {
    const { game: start, id, scrapRoom } = scrapGame("away");
    start.ship.hull = 40;
    const m = memory();
    expect(repairHull.options(viewFor(start, id), m)).toEqual([]);
    m.items.rooms.set("metal_scraps", new Set([scrapRoom]));
    expect(repairHull.options(viewFor(start, id), m).map((g) => g.key)).toEqual([`repairHull:${scrapRoom}`]);
    start.ship.hull = 50;
    expect(repairHull.options(viewFor(start, id), m)).toEqual([]);
    // End to end: told by a line in chat, the bot walks there and tries until the AP reserve.
    start.ship.hull = 40;
    // Every repair fails (and never dirties or injures), so the hull stays below 50 and it keeps trying to the reserve.
    start.config = { ...start.config, hullRepair: { ...start.config.hullRepair, chance: 0, dirtyChance: 0, injuryChance: 0 } };
    const told = applyInput(start, { type: "chat", channel: "global", text: formatItemLine({ type: "metal_scraps", room: scrapRoom, present: true }), by: id });
    expect(told.ok).toBe(true);
    if (!told.ok) return;
    const { game: end, taken } = await untilReady(told.state, id, new GoalBot(1, 2, [repairHull]));
    expect(taken.filter((a) => a.type === "move")).toHaveLength(2);
    expect(taken.filter((a) => a.type === "repair_hull").length).toBeGreaterThan(0);
    const me = end.players.find((p) => p.id === id)!;
    expect(me.room).toBe(scrapRoom);
    expect(me.ap).toBe(2);
  });
});

describe("fires (fireShare.ts, extinguish goal, #429)", () => {
  /** A game where `room` has just caught fire, announced by NERON as the rules do (fire.ts `startFire`). */
  function ignite(game: GameState, room: string): GameState {
    const next = structuredClone(game);
    next.fires.push(room);
    pushChat(next, "announcements", { from: null, isBot: false, text: "", system: { key: "fireStarted" } });
    return next;
  }
  /** A bot with 10 AP and 0 MP standing in `room`. */
  function at(room: string, ap = 10): { game: GameState; id: string } {
    const { game, id } = setup();
    return {
      game: edit(game, id, (p) => {
        p.room = room;
        p.ap = ap;
        p.mp = 0;
      }),
      id,
    };
  }
  const fire = "LABORATORY";

  it("reads only its own format and a real room", () => {
    expect(parseFireLine(formatFireLine({ room: "CORRIDOR_A" }))).toEqual({ room: "CORRIDOR_A" });
    for (const text of ["Fire: clear in NOWHERE", "fire: clear in CORRIDOR_A", "Fire: in CORRIDOR_A", "Fire: clear in CORRIDOR_A now"]) expect(parseFireLine(text)).toBeNull();
  });

  it("counts fires from the alert bar, says a searched room is clear, and learns burning rooms from reports (#444)", () => {
    const { game: start, id } = at("CORRIDOR_A");
    const game = ignite(start, fire);
    const m = memory();
    const seen = observeFires(viewFor(game, id), m);
    expect(seen.news).toBe(true);
    expect(seen.post?.text).toBe("Fire: clear in CORRIDOR_A");
    expect(m.fires.active).toBe(1);
    // Another bot reads the clear line and skips that room.
    const said = applyInput(game, { ...seen.post!, by: id });
    expect(said.ok).toBe(true);
    if (!said.ok) return;
    const other = said.state.players.find((p) => p.id !== id && p.alive)!.id;
    const theirs = memory();
    observeFires(viewFor(edit(said.state, other, (p) => (p.room = "CORRIDOR_C")), other), theirs);
    expect(theirs.fires.checked.has("CORRIDOR_A")).toBe(true);
    // In the burning room: it knows at once, posts nothing, and the reflex reports it.
    const there = edit(said.state, id, (p) => (p.room = fire));
    const found = observeFires(viewFor(there, id), m);
    expect(found.post).toBeNull();
    expect([...m.fires.burning]).toEqual([fire]);
    const reported = applyInput(there, { type: "action", by: id, action: { type: "report_fire" } });
    expect(reported.ok).toBe(true);
    if (!reported.ok) return;
    // The other bot learns it from the report.
    observeFires(viewFor(edit(reported.state, other, (p) => (p.room = "CORRIDOR_C")), other), theirs);
    expect([...theirs.fires.burning]).toEqual([fire]);
    // Put out: every count drops.
    const out = structuredClone(reported.state);
    out.fires = [];
    expect(observeFires(viewFor(out, id), m).post).toBeNull();
    expect(m.fires.active).toBe(0);
    expect(m.fires.burning.size).toBe(0);
  });

  it("reports a fire and broken equipment it stands next to, before its goal (#444)", async () => {
    const { game: start, id } = at(fire);
    const game = ignite(start, fire);
    const broken = structuredClone(game);
    const equipment = broken.equipment[fire]!.find((e) => broken.config.repair.chance[e.type] !== undefined)!;
    equipment.broken = true;
    const bot = new GoalBot(1, 2, [extinguish]);
    const first = await bot.decideAction(viewFor(broken, id));
    expect(first?.type).toMatch(/^report_(fire|equipment)$/);
    const r1 = applyInput(broken, { type: "action", by: id, action: first! });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    const second = await bot.decideAction(viewFor(r1.state, id));
    expect(second?.type).toMatch(/^report_(fire|equipment)$/);
    expect(second?.type).not.toBe(first?.type);
    const r2 = applyInput(r1.state, { type: "action", by: id, action: second! });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.state.reports).toHaveLength(2);
    // Nothing left to report: it gets on with the fire.
    expect((await bot.decideAction(viewFor(r2.state, id)))?.type).not.toMatch(/^report_/);
  });

  it("with the Fire sensor, trusts it and posts nothing", () => {
    const { game: start, id } = at("CORRIDOR_A");
    const game = ignite(start, fire);
    game.projects.FIRE_SENSOR = 100;
    const m = memory();
    expect(observeFires(viewFor(game, id), m).post).toBeNull();
    expect([...m.fires.burning]).toEqual([fire]);
    expect(m.fires.active).toBe(1);
  });

  it("fetches an extinguisher it heard about, puts out a known fire (reserve included), and leaves it in a corridor", async () => {
    const { game: start, id } = at("CORRIDOR_A", 6);
    const game = ignite(start, fire);
    if (!game.items.some((i) => i.type === "extinguisher" && i.at.kind === "room" && i.at.id === "CORRIDOR_A")) {
      game.items.push({ id: "test-ext", type: "extinguisher", at: { kind: "room", id: "CORRIDOR_A" } });
    }
    // Someone reported the fire; the extinguisher in CORRIDOR_A it sees itself.
    game.reports.push({ kind: "fire", room: fire, by: game.players.find((p) => p.id !== id)!.id });
    // The first try fails and the second puts the fire out, whatever the seed: no fireman skill, odds of 0 until the
    // first try has spent its AP (6 - 1 to walk - 1 to try), then 1. No dirt or injury rolls.
    const odds = (g: GameState, chance: number): GameState => ({ ...g, config: { ...g.config, extinguish: { ...g.config.extinguish, chance, dirtyChance: 0, injuryChance: 0 } } });
    const unskilled = edit(game, id, (p) => (p.skills = p.skills.filter((s) => s !== "fireman")));
    const bot = new GoalBot(3, 2, [extinguish]);
    const first = await play(odds(unskilled, 0), id, bot, 40, (g) => g.players.find((p) => p.id === id)!.ap <= 4);
    // The rest of the cycle: only the first round is pinned down (later cycles end with the ship out of oxygen).
    const rest = await untilReady(odds(first.game, 1), id, bot);
    const end = rest.game;
    const taken = [...first.taken, ...rest.taken];
    expect(taken.some((a) => a.type === "take")).toBe(true);
    expect(taken.some((a) => a.type === "extinguish")).toBe(true);
    // Back in a corridor and dropped once the fire is out.
    expect(taken.slice(0, 6).map((a) => a.type)).toEqual(["take", "move", "extinguish", "extinguish", "move", "drop"]);
    expect(taken[4]).toEqual({ type: "move", to: "CORRIDOR_A" });
    expect(end.players.find((p) => p.id === id)!.alive).toBe(true);
  });

  it("searches only above the AP reserve", () => {
    const { game: start, id } = at("CORRIDOR_A", 2);
    const game = ignite(start, fire);
    const m = memory();
    observeFires(viewFor(game, id), m);
    expect(extinguish.options(viewFor(game, id), m)).toEqual([]);
    const rich = edit(game, id, (p) => (p.ap = 6));
    expect(extinguish.options(viewFor(rich, id), m).map((g) => g.key)).toEqual(["extinguish:search"]);
  });

  it("a fire heard about drops a lower goal", async () => {
    const { game: placed, id } = at("CORRIDOR_A");
    const start = edit(placed, id, (p) => (p.mp = 6)); // exploring walks on MP alone
    const bot = new GoalBot(1, 2, [extinguish, ...SOLO_GOALS.filter((g) => g.id === "explore")]);
    // The first turns post what it sees on the floor (itemShare.ts); then it explores.
    for (let i = 0; i < 4 && bot.current === null; i++) await bot.decideAction(viewFor(start, id));
    expect(bot.current).toMatch(/^explore:/);
    const burning = ignite(start, fire);
    // That turn it says CORRIDOR_A is clear; the next it searches.
    await bot.decideAction(viewFor(burning, id));
    expect(bot.current).toBeNull();
    await bot.decideAction(viewFor(burning, id));
    expect(bot.current).toBe("extinguish:search");
  });
});

describe("oxygen tanks (tankShare.ts, repairOxygen goal, #443)", () => {
  const FRONT = "STORAGE_A_0";
  const REAR = "STORAGE_B_0";
  /** A game where the tank in `room` has just broken, announced by NERON as the rules do (breakage.ts). */
  function breakTank(game: GameState, room: string): GameState {
    const next = structuredClone(game);
    next.equipment[room]!.find((e) => e.type === "OXYGEN_TANK")!.broken = true;
    pushChat(next, "announcements", { from: null, isBot: false, text: "", system: { key: "equipmentBroken", params: { equipment: "OXYGEN_TANK" } } });
    return next;
  }
  /** A bot with `ap` AP and 0 MP standing in `room`. */
  function at(room: string, ap = 10): { game: GameState; id: string } {
    const { game, id } = setup();
    return {
      game: edit(game, id, (p) => {
        p.room = room;
        p.ap = ap;
        p.mp = 0;
      }),
      id,
    };
  }

  it("reads only its own format and a tank room", () => {
    expect(parseTankLine(formatTankLine({ kind: "claim", room: FRONT }))).toEqual({ kind: "claim", room: FRONT });
    expect(parseTankLine(formatTankLine({ kind: "fine", room: REAR }))).toEqual({ kind: "fine", room: REAR });
    for (const text of ["Tank: going to CORRIDOR_A", "tank: going to STORAGE_A_0", "Tank: fine in NOWHERE", "Tank: going to STORAGE_A_0 now"]) expect(parseTankLine(text)).toBeNull();
  });

  it("suspects every tank room on NERON's notice, says a working one is fine, and learns the broken one from reports", () => {
    const { game: start, id } = at(FRONT);
    const game = breakTank(start, REAR);
    const m = memory();
    const seen = observeTanks(viewFor(game, id), m);
    expect(seen.news).toBe(true);
    expect(seen.post?.text).toBe(`Tank: fine in ${FRONT}`);
    expect([...m.tanks.suspect]).toEqual([REAR]);
    const said = applyInput(game, { ...seen.post!, by: id });
    expect(said.ok).toBe(true);
    if (!said.ok) return;
    // Another bot reads the line and suspects only the rear tank.
    const other = said.state.players.find((p) => p.id !== id && p.alive)!.id;
    const theirs = memory();
    observeTanks(viewFor(edit(said.state, other, (p) => (p.room = "CORRIDOR_A")), other), theirs);
    expect([...theirs.tanks.suspect]).toEqual([REAR]);
    // Reported: known broken, no longer a suspect.
    const reported = structuredClone(said.state);
    reported.reports.push({ kind: "equipment", equipment: reported.equipment[REAR]!.find((e) => e.type === "OXYGEN_TANK")!.id, by: id });
    observeTanks(viewFor(edit(reported, other, (p) => (p.room = "CORRIDOR_A")), other), theirs);
    expect([...theirs.tanks.broken]).toEqual([REAR]);
    expect(theirs.tanks.suspect.size).toBe(0);
  });

  it("with the Anomaly detector, searches nothing", () => {
    const { game: start, id } = at("CORRIDOR_A");
    const game = breakTank(start, REAR);
    game.projects.EQUIPMENT_SENSOR = 100;
    const m = memory();
    observeTanks(viewFor(game, id), m);
    expect([...m.tanks.broken]).toEqual([REAR]);
    expect(m.tanks.suspect.size).toBe(0);
  });

  it("claims a tank, walks there, reports it and repairs it", async () => {
    const { game: start, id } = at("CORRIDOR_A", 12);
    const game = breakTank(start, FRONT);
    game.config = { ...game.config, repair: { ...game.config.repair, dirtyChance: 0, injuryChance: 0, chance: { ...game.config.repair.chance, OXYGEN_TANK: 1 } } };
    const bot = new GoalBot(1, 2, [repairOxygen]);
    const { game: end, taken } = await play(game, id, bot, 20);
    expect(end.equipment[FRONT]!.find((e) => e.type === "OXYGEN_TANK")!.broken).toBeUndefined();
    expect(taken.map((a) => a.type)).toContain("report_equipment");
    expect(taken.some((a) => a.type === "repair")).toBe(true);
    expect(end.chat.some((c) => c.text === `Tank: going to ${FRONT}`)).toBe(true);
  });

  it("leaves a tank room another bot claimed this cycle", () => {
    const { game: start, id } = at("CORRIDOR_A");
    const broken = breakTank(start, FRONT);
    const other = broken.players.find((p) => p.id !== id && p.alive)!.id;
    const claimed = applyInput(broken, { type: "chat", channel: "global", text: formatTankLine({ kind: "claim", room: FRONT }), by: other });
    expect(claimed.ok).toBe(true);
    if (!claimed.ok) return;
    const m = memory();
    observeTanks(viewFor(claimed.state, id), m);
    // The rear tank is still a suspect nobody claimed; the front one is someone else's.
    expect(repairOxygen.options(viewFor(claimed.state, id), m).map((g) => g.key)).toEqual([`repairOxygen:go:${REAR}`]);
    const next = newCycle(claimed.state);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const view = viewFor(edit(next.state, id, (p) => (p.ap = 10)), id);
    observeTanks(view, m);
    expect(repairOxygen.options(view, m).map((g) => g.key)[0]).toMatch(/^repairOxygen:go:/);
    expect(m.tanks.claims.size).toBe(0);
  });
});

describe("expeditionPlan: Pilot creates channel & expedition plan on travel", () => {
  const pilotSetup = (largerBay = false) => {
    const { game: base, id } = setup();
    let game = edit(base, id, (p) => {
      p.skills = ["pilot"];
    });
    if (largerBay) {
      game = { ...game, projects: { ...game.projects, ICARUS_LARGER_BAY: 100 } };
    }
    const traveling = { ...game, navigation: { ...game.navigation, arriving: { planet: null, distance: 1 } } };
    return { game: traveling, id };
  };

  it("is only offered to a Pilot with an iTrackie while traveling", () => {
    const { game, id } = pilotSetup();
    const nonPilot = edit(game, id, (p) => (p.skills = []));
    expect(expeditionPlan.options(viewFor(nonPilot, id), memory())).toEqual([]);
    const notTraveling = { ...game, navigation: { ...game.navigation, arriving: null } };
    expect(expeditionPlan.options(viewFor(notTraveling, id), memory())).toEqual([]);
    const noITrackie = { ...game, items: game.items.filter((i) => !(i.at.kind === "player" && i.at.id === id && i.type === ITRACKIE_ITEM)) };
    expect(expeditionPlan.options(viewFor(noITrackie, id), memory())).toEqual([]);
    expect(expeditionPlan.options(viewFor(game, id), memory())).toHaveLength(1);
  });

  it("creates an Expedition channel and posts a plan for ICARUS with up to maxCrew onCall slots", async () => {
    const { game: start, id } = pilotSetup(false);
    const bot = new GoalBot(1, 2, [expeditionPlan]);
    const { game: after } = await play(start, id, bot, 2);
    const channel = after.channels.find((c) => c.name === EXPEDITION_CHANNEL_NAME && c.createdBy === id);
    expect(channel).toBeDefined();
    expect(channel!.members.length).toBeGreaterThan(1);
    const plan = after.plans.find((p) => p.channel === channel!.id && p.status === "open");
    expect(plan).toMatchObject({
      author: id,
      room: DEFAULT_CONFIG.expedition.room,
      purpose: "expedition",
    });
    expect(plan!.slots).toHaveLength(DEFAULT_CONFIG.expedition.maxCrew - 1);
    expect(plan!.slots.every((s) => s.kind === "onCall")).toBe(true);
    expect(expeditionPlan.options(viewFor(after, id), memory())).toEqual([]);
  });

  it("uses largerBayCrew (6) when ICARUS_LARGER_BAY is completed", async () => {
    const { game: start, id } = pilotSetup(true);
    const bot = new GoalBot(1, 2, [expeditionPlan]);
    const { game: after } = await play(start, id, bot, 2);
    const plan = after.plans.find((p) => p.purpose === "expedition" && p.status === "open");
    expect(plan).toBeDefined();
    expect(plan!.slots).toHaveLength(DEFAULT_CONFIG.expedition.largerBayCrew - 1);
  });

  it("cancels the open plan if the ship finishes traveling without orbiting, and reuses the channel on the next jump", async () => {
    const { game: start, id } = pilotSetup(false);
    const bot = new GoalBot(1, 2, [expeditionPlan]);
    const { game: posted } = await play(start, id, bot, 2);
    expect(posted.plans.filter((p) => p.status === "open")).toHaveLength(1);

    // Arrive in empty space (no orbit): newCycle clears traveling and orbit stays null.
    const next = newCycle(posted);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const { game: cancelled, taken } = await play(next.state, id, bot, 1);
    expect(taken).toContainEqual({ type: "cancel_plan", plan: posted.plans[0]!.id });
    expect(cancelled.plans.find((p) => p.id === posted.plans[0]!.id)!.status).toBe("cancelled");

    // Next jump: reuses the existing Expedition channel instead of creating a duplicate.
    const jump2 = { ...cancelled, navigation: { ...cancelled.navigation, arriving: { planet: null, distance: 1 } } };
    const { game: reposted } = await play(jump2, id, bot, 2);
    expect(reposted.channels.filter((c) => c.name === EXPEDITION_CHANNEL_NAME)).toHaveLength(1);
    expect(reposted.plans.filter((p) => p.status === "open")).toHaveLength(1);
  });
});

describe("expeditionPrep: priority claiming, gear rules, drop iTrackie, and ICARUS wait", () => {
  function prepSetup(sectors: string[] = ["HYDROCARBON", "FOREST", "INTELLIGENT", "CAVE", "MOUNTAIN"]) {
    const { game: base, id: pilot } = setup();
    const humans = base.players.filter((p) => p.alive && p.role === "human" && p.id !== pilot && !p.modifiers.includes("wheelchair"));
    const botA = humans[0]!.id;
    const botB = humans[1]!.id;
    // Share a planet in the bots' format and start traveling toward it.
    let game: GameState = {
      ...base,
      navigation: { ...base.navigation, arriving: { planet: "planet-1", distance: 2 } },
      sharedPlanets: [
        {
          id: "share-1",
          planet: "planet-1",
          name: "",
          sectors: [],
          by: pilot,
          day: 1,
          cycleOfDay: 1,
          stale: false,
          reports: [],
          text: formatPlanetShare({ name: "Testaria", direction: "north", distance: 2, sectors }),
        },
      ],
    };
    const chRes = applyInput(game, {
      type: "createChannel",
      by: pilot,
      name: EXPEDITION_CHANNEL_NAME,
      members: [botA, botB],
    });
    expect(chRes.ok).toBe(true);
    if (!chRes.ok) throw new Error("createChannel failed");
    game = chRes.state;
    const channelId = game.channels[game.channels.length - 1]!.id;
    const planRes = applyInput(game, {
      type: "postPlan",
      by: pilot,
      plan: {
        channel: channelId,
        room: DEFAULT_CONFIG.expedition.room,
        purpose: "expedition",
        slots: [{ kind: "onCall" }, { kind: "onCall" }],
      },
    });
    expect(planRes.ok).toBe(true);
    if (!planRes.ok) throw new Error("postPlan failed");
    return { game: planRes.state, pilot, botA, botB, planId: planRes.state.plans[0]!.id };
  }

  it("reads the active non-stale shared planet while traveling or orbiting", () => {
    const { game, botA } = prepSetup(["OXYGEN", "HYDROCARBON"]);
    const info = activeSharedPlanet(viewFor(game, botA));
    expect(info).toEqual({ name: "Testaria", direction: "north", distance: 2, sectors: ["OXYGEN", "HYDROCARBON"] });
    const staleOnly = { ...game, sharedPlanets: game.sharedPlanets.map((s) => ({ ...s, stale: true })) };
    expect(activeSharedPlanet(viewFor(staleOnly, botA))).toBeNull();
  });

  it("computes required gear from the planet's sectors and bot skills", () => {
    const { game, botA } = prepSetup();
    const plain = viewFor(edit(game, botA, (p) => (p.skills = [])), botA);
    expect(requiredExpeditionGear(["HYDROCARBON", "FOREST", "INTELLIGENT", "CAVE", "MOUNTAIN"], plain)).toEqual([
      "space_suit",
      "drill",
      "quad_compass",
      "white_flag",
      "rope",
    ]);
    // With OXYGEN, no space_suit; with only 1 rope tag, no rope; with diplomacy, no white_flag.
    const diplomat = viewFor(edit(game, botA, (p) => (p.skills = ["diplomacy"])), botA);
    expect(requiredExpeditionGear(["OXYGEN", "CAVE", "INTELLIGENT"], diplomat)).toEqual(["quad_compass"]);
    // Skilful also covers INTELLIGENT without white_flag; Polymath doesn't.
    const skilful = viewFor(edit(game, botA, (p) => (p.skills = ["skilful"])), botA);
    expect(requiredExpeditionGear(["OXYGEN", "INTELLIGENT"], skilful)).toEqual([]);
    const polymath = viewFor(edit(game, botA, (p) => (p.skills = ["polymath"])), botA);
    expect(requiredExpeditionGear(["OXYGEN", "INTELLIGENT"], polymath)).toEqual(["white_flag"]);
  });

  it("identifies priority claimants and unfit bots accurately", () => {
    const { game, botA } = prepSetup(["INTELLIGENT"]);
    expect(isPriorityExpeditionClaimant(viewFor(edit(game, botA, (p) => (p.skills = ["diplomacy"])), botA), ["INTELLIGENT"])).toBe(true);
    expect(isPriorityExpeditionClaimant(viewFor(edit(game, botA, (p) => (p.skills = ["diplomacy"])), botA), ["FOREST"])).toBe(false);
    expect(isPriorityExpeditionClaimant(viewFor(edit(game, botA, (p) => (p.skills = ["diplomacy"])), botA), ["PREDATOR"])).toBe(true);
    expect(isPriorityExpeditionClaimant(viewFor(edit(game, botA, (p) => (p.skills = ["sprint"])), botA), ["FOREST"])).toBe(true);
    expect(isPriorityExpeditionClaimant(viewFor(edit(game, botA, (p) => (p.skills = ["survival"])), botA), ["FOREST"])).toBe(true);
    expect(isPriorityExpeditionClaimant(viewFor(edit(game, botA, (p) => (p.skills = ["botanic"])), botA), ["FOREST"])).toBe(true);
    expect(isPriorityExpeditionClaimant(viewFor(edit(game, botA, (p) => (p.skills = ["skilful"])), botA), ["FOREST"])).toBe(true);
    expect(isPriorityExpeditionClaimant(viewFor(edit(game, botA, (p) => (p.skills = ["polymath"])), botA), ["INTELLIGENT"])).toBe(false);

    // Gunman only counts as priority when carrying a working gun.
    const gunmanNoGun = viewFor(edit(game, botA, (p) => (p.skills = ["gunman"])), botA);
    expect(isPriorityExpeditionClaimant(gunmanNoGun, ["FOREST"])).toBe(false);
    const withBlaster = {
      ...edit(game, botA, (p) => (p.skills = ["gunman"])),
      items: [...game.items, { id: "test-gun", type: "blaster", at: { kind: "player" as const, id: botA }, charges: 3 }],
    };
    expect(isPriorityExpeditionClaimant(viewFor(withBlaster, botA), ["FOREST"])).toBe(true);

    // Unfit checks.
    expect(isFitForExpedition(viewFor(edit(game, botA, (p) => (p.hp = 4)), botA))).toBe(false);
    expect(isFitForExpedition(viewFor(edit(game, botA, (p) => p.modifiers.push("wheelchair")), botA))).toBe(false);
    expect(isFitForExpedition(viewFor(edit(game, botA, (p) => { p.satiety = 0; p.satietyZeroSince = -30; }), botA))).toBe(false);
  });

  it("lets priority bots claim immediately and non-priority fit bots claim after a 1-cycle wait", async () => {
    const { game: start, botA, botB, planId } = prepSetup(["FOREST"]);
    let game = edit(start, botA, (p) => (p.skills = ["sprint"]));
    game = edit(game, botB, (p) => (p.skills = []));
    const memA = memory();
    const memB = memory();
    const goalBotB = new GoalBot(2, 2, [expeditionPrep]);

    // Cycle 0: priority botA is offered claim_slot immediately; non-priority botB waits.
    expect(expeditionPrep.options(viewFor(game, botA), memA)).toHaveLength(1);
    expect(expeditionPrep.options(viewFor(game, botB), memB)).toEqual([]);
    await goalBotB.decideAction(viewFor(game, botB));
    goalBotB.takeSocial();
    expect(game.plans.find((p) => p.id === planId)!.slots[0]!.holder).toBeNull();

    const { game: afterA } = await untilReady(game, botA, new GoalBot(1, 2, [expeditionPrep]));
    const planAfterA = afterA.plans.find((p) => p.id === planId)!;
    expect(planAfterA.slots[0]!.holder).toBe(botA);
    expect(planAfterA.slots[1]!.holder).toBeNull();

    // Advance 1 cycle (still traveling): now non-priority fit botB can claim the remaining slot.
    const next = newCycle(afterA);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const stillTraveling = { ...next.state, navigation: { ...next.state.navigation, arriving: { planet: "planet-1", distance: 1 } } };
    expect(expeditionPrep.options(viewFor(stillTraveling, botB), memB)).toHaveLength(1);
    const { game: afterB } = await untilReady(stillTraveling, botB, goalBotB);
    const planAfterB = afterB.plans.find((p) => p.id === planId)!;
    expect(planAfterB.slots[1]!.holder).toBe(botB);
  });

  it("fetches needed gear from known rooms, walks to ICARUS, drops iTrackie before takeoff, and recovers it after", async () => {
    const { game: start, botA } = prepSetup(["HYDROCARBON", "OXYGEN"]);
    let game = edit(start, botA, (p) => {
      p.skills = ["survival"];
      p.room = "CORRIDOR_A";
      p.ap = 10;
      p.mp = 12;
    });
    // The drill is where the chat line below says, wherever the seed put it.
    game.items = game.items.filter((i) => i.type !== "drill");
    game.items.push({ id: "test-drill", type: "drill", at: { kind: "room", id: "STORAGE_FRONT" } });
    const bot = new GoalBot(1, 2, [expeditionPrep]);
    // Teach botA that drill is in STORAGE_FRONT via itemShare global chat.
    const shared = applyInput(game, { type: "chat", channel: "global", text: "Item: drill in STORAGE_FRONT", by: botA });
    expect(shared.ok).toBe(true);
    if (!shared.ok) return;
    game = shared.state;

    // While traveling: botA claims slot, walks to STORAGE_FRONT, picks up drill, walks to ICARUS, and waits.
    const { game: inIcarus } = await untilReady(game, botA, bot);
    const me = inIcarus.players.find((p) => p.id === botA)!;
    expect(me.room).toBe(DEFAULT_CONFIG.expedition.room);
    expect(inIcarus.items.some((i) => i.at.kind === "player" && i.at.id === botA && i.type === "drill")).toBe(true);
    // Still holds iTrackie while traveling (not orbiting yet).
    expect(inIcarus.items.some((i) => i.at.kind === "player" && i.at.id === botA && i.type === ITRACKIE_ITEM)).toBe(true);

    // Ship arrives in orbit: botA drops iTrackie in ICARUS to free an inventory slot and stays in ICARUS.
    const orbiting: GameState = {
      ...inIcarus,
      navigation: { ...inIcarus.navigation, arriving: null, orbit: "planet-1" },
    };
    const next = newCycle(orbiting);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const { game: readyForTakeoff, taken } = await untilReady(next.state, botA, bot);
    expect(taken.some((a) => a.type === "drop")).toBe(true);
    expect(readyForTakeoff.items.some((i) => i.at.kind === "player" && i.at.id === botA && i.type === ITRACKIE_ITEM)).toBe(false);
    expect(readyForTakeoff.players.find((p) => p.id === botA)!.room).toBe(DEFAULT_CONFIG.expedition.room);

    // Even after view.plans disappears (no iTrackie), botA stays waiting in ICARUS for takeoff.
    const next2 = newCycle(readyForTakeoff);
    expect(next2.ok).toBe(true);
    if (!next2.ok) return;
    const { game: stillWaiting } = await untilReady(next2.state, botA, bot);
    expect(stillWaiting.players.find((p) => p.id === botA)!.room).toBe(DEFAULT_CONFIG.expedition.room);

    // After expedition completes (expeditions array grows), botA recovers its iTrackie from ICARUS floor.
    const afterExpedition: GameState = {
      ...stillWaiting,
      expeditions: [
        {
          id: "exp-1",
          planet: "Testaria",
          day: 1,
          cycle: stillWaiting.cycle,
          members: [botA],
          lostAt: [],
          events: [],
        },
      ],
    };
    const next3 = newCycle(afterExpedition);
    expect(next3.ok).toBe(true);
    if (!next3.ok) return;
    const { game: recovered } = await untilReady(next3.state, botA, bot);
    expect(recovered.items.some((i) => i.at.kind === "player" && i.at.id === botA && i.type === ITRACKIE_ITEM)).toBe(true);
  });

  it("drops expedition gear to recover iTrackie if inventory is full on return", async () => {
    const { game: start, botA } = prepSetup(["HYDROCARBON"]);
    let game = edit(start, botA, (p) => {
      p.room = DEFAULT_CONFIG.expedition.room;
      p.ap = 6;
      p.mp = 6;
    });
    // Drop iTrackie in ICARUS and fill all 3 inventory slots with gear.
    game = {
      ...game,
      items: [
        ...game.items.filter((i) => !(i.at.kind === "player" && i.at.id === botA && i.type !== ITRACKIE_ITEM)),
        { id: "gear-suit", type: "space_suit", at: { kind: "player", id: botA } },
        { id: "gear-drill", type: "drill", at: { kind: "player", id: botA } },
        { id: "gear-compass", type: "quad_compass", at: { kind: "player", id: botA } },
      ].map((i) =>
        i.at.kind === "player" && i.at.id === botA && i.type === ITRACKIE_ITEM
          ? { ...i, at: { kind: "room" as const, id: DEFAULT_CONFIG.expedition.room } }
          : i,
      ),
      navigation: { ...game.navigation, arriving: null, orbit: "planet-1" },
      expeditions: [
        {
          id: "exp-1",
          planet: "Testaria",
          day: 1,
          cycle: game.cycle,
          members: [botA],
          crew: [game.players.find((p) => p.id === botA)!.character],
          events: [
            { sector: "LANDING", kind: "nothing" },
            { sector: "HYDROCARBON", kind: "fuel", amount: 2 },
          ],
        },
      ],
    };

    const bot = new GoalBot(1, 2, [expeditionPrep]);
    const { game: after } = await play(game, botA, bot, 4);
    expect(after.items.some((i) => i.at.kind === "player" && i.at.id === botA && i.type === ITRACKIE_ITEM)).toBe(true);
  });
});

describe("expeditionLaunch: Pilot walks to ICARUS, summons open plan, and launches", () => {
  function orbitSetup(opts: { sectors?: { tag: string; explored: boolean }[]; instant?: boolean } = {}) {
    const cfg = opts.instant ? { ...config, instantExpeditions: true } : config;
    const { game: base, id: pilot } = setup(1, cfg);
    const crew = base.players.find((p) => p.alive && p.role === "human" && p.id !== pilot && !p.modifiers.includes("wheelchair"))!.id;
    const sectors = (opts.sectors ?? [
      { tag: "FOREST", explored: false },
      { tag: "OXYGEN", explored: false },
    ]).map((s) => ({ tag: s.tag as GameState["planets"][string][number]["sectors"][number]["tag"], explored: s.explored }));

    let game = edit(base, pilot, (p) => {
      p.skills = ["pilot"];
      p.modifiers = [];
      p.room = "LABORATORY";
      p.ap = 10;
      p.mp = 12;
    });
    game = edit(game, crew, (p) => {
      p.room = "SPACESHIP_BAY_A";
      p.ap = 10;
      p.mp = 12;
    });
    game = {
      ...game,
      planets: {
        ...game.planets,
        [pilot]: [
          {
            id: "planet-orbit",
            name: "Orbis",
            direction: "north",
            distance: 1,
            picture: 1,
            sectors,
            revealed: sectors.length,
          },
        ],
      },
      navigation: { ...game.navigation, arriving: null, orbit: "planet-orbit" },
      sharedPlanets: [
        {
          id: "sp-1",
          planet: "planet-orbit",
          name: "",
          sectors: [],
          by: pilot,
          day: 1,
          cycleOfDay: 1,
          stale: false,
          reports: [],
          text: formatPlanetShare({ name: "Orbis", direction: "north", distance: 1, sectors: sectors.map((s) => s.tag) }),
        },
      ],
    };
    const chRes = applyInput(game, { type: "createChannel", by: pilot, name: EXPEDITION_CHANNEL_NAME, members: [crew] });
    expect(chRes.ok).toBe(true);
    if (!chRes.ok) throw new Error("createChannel failed");
    game = chRes.state;
    const channelId = game.channels[game.channels.length - 1]!.id;
    const planRes = applyInput(game, {
      type: "postPlan",
      by: pilot,
      plan: {
        channel: channelId,
        room: DEFAULT_CONFIG.expedition.room,
        purpose: "expedition",
        slots: [{ kind: "onCall", holder: crew, outcome: null }],
      },
    });
    expect(planRes.ok).toBe(true);
    if (!planRes.ok) throw new Error("postPlan failed");
    const planId = planRes.state.plans[0]!.id;
    const claimRes = applyAction(planRes.state, crew, { type: "claim_slot", plan: planId, slot: 0 });
    expect(claimRes.ok).toBe(true);
    if (!claimRes.ok) throw new Error("claim_slot failed");
    return { game: claimRes.state, pilot, crew, planId };
  }

  it("is only offered to a Pilot in orbit when unexplored sectors remain and no other Pilot owns the open plan", () => {
    const { game, pilot, crew } = orbitSetup();
    const nonPilot = edit(game, pilot, (p) => (p.skills = []));
    expect(expeditionLaunch.options(viewFor(nonPilot, pilot), memory())).toEqual([]);

    const notOrbiting = { ...game, navigation: { ...game.navigation, orbit: null } };
    expect(expeditionLaunch.options(viewFor(notOrbiting, pilot), memory())).toEqual([]);

    const allExplored = orbitSetup({ sectors: [{ tag: "FOREST", explored: true }] }).game;
    // Suited, so a refused boarding can only mean the sectors are all explored (or the Icarus can't go).
    const allExploredInIcarus = suited(edit(allExplored, pilot, (p) => (p.room = ICARUS_BAY)), pilot);
    expect(expeditionLaunch.options(viewFor(allExploredInIcarus, pilot), memory())).toEqual([]);

    // Published under the planet's entry (#676).
    const withReport: GameState = {
      ...allExplored,
      sharedPlanets: [{ id: "sp-1", planet: allExplored.navigation.orbit!, name: "Orbis", sectors: [null], text: "", by: null, day: 1, cycleOfDay: 1, stale: false, reports: ["ex-1"] }],
      expeditions: [{ id: "ex-1", members: [crew], crew: [allExplored.players.find((p) => p.id === crew)!.character], planet: "Orbis", events: [{ sector: "LANDING", kind: "nothing" }, { sector: "FOREST", kind: "nothing" }] }],
    };
    expect(expeditionLaunch.options(viewFor(withReport, pilot), memory())).toEqual([]);

    const otherPilot = edit(game, crew, (p) => (p.skills = ["pilot"]));
    expect(expeditionLaunch.options(viewFor(otherPilot, crew), memory())).toEqual([]);

    expect(expeditionLaunch.options(viewFor(game, pilot), memory())).toHaveLength(1);
  });

  it("a bot in the bay of a fully explored planet posts `Expedition: done at` once, and nobody repeats it (owner, 2026-11-19)", () => {
    const { game: start, pilot, crew } = orbitSetup({ sectors: [{ tag: "FOREST", explored: true }] });
    // Out of the bay it sees nothing.
    expect(observeExpeditionEnd(viewFor(start, pilot), memory())).toBeNull();
    let game = edit(start, pilot, (p) => (p.room = ICARUS_BAY));
    game = edit(game, crew, (p) => (p.room = ICARUS_BAY));
    const m = memory();
    // Held back while another message goes out this turn, posted on the next.
    expect(observeExpeditionEnd(viewFor(game, pilot), m, false)).toBeNull();
    expect(m.expeditionEnd.done.has("Orbis")).toBe(true);
    const line = observeExpeditionEnd(viewFor(game, pilot), m);
    expect(line).toEqual({ type: "chat", channel: "global", text: formatExpeditionDone("Orbis") });
    expect(observeExpeditionEnd(viewFor(game, pilot), m)).toBeNull();
    expect(isMachineLine(formatExpeditionDone("Orbis"))).toBe(true);
    // The launch goal no longer goes for a disabled Board.
    expect(expeditionLaunch.options(viewFor(suited(game, pilot), pilot), memory())).toEqual([]);

    const said = applyInput(game, { type: "chat", channel: "global", text: formatExpeditionDone("Orbis"), by: pilot });
    if (!said.ok) throw new Error("chat failed");
    const other = memory();
    expect(observeExpeditionEnd(viewFor(said.state, crew), other)).toBeNull();
    expect(other.expeditionEnd.done.has("Orbis")).toBe(true);
  });

  it("a bot in the bay after the Icarus is lost posts `Expedition: no Icarus`; a Pilot aboard on a done planet stops waiting", () => {
    const { game: start, pilot } = orbitSetup();
    const lost = { ...edit(start, pilot, (p) => (p.room = ICARUS_BAY)), icarusLost: true };
    const m = memory();
    expect(observeExpeditionEnd(viewFor(lost, pilot), m)?.text).toBe(EXPEDITION_NO_ICARUS_LINE);
    expect(m.expeditionEnd.noIcarus).toBe(true);
    expect(isMachineLine(EXPEDITION_NO_ICARUS_LINE)).toBe(true);
    expect(expeditionLaunch.options(viewFor(lost, pilot), m)).toEqual([]);

    const done = orbitSetup({ sectors: [{ tag: "FOREST", explored: true }] });
    const aboard = edit(done.game, done.pilot, (p) => Object.assign(p, { room: ICARUS_BAY, boardedIcarus: true }));
    expect(viewFor(aboard, done.pilot).actions.find((o) => o.action.type === "icarus_takeoff")?.lacks).toEqual(["explored"]);
    expect(expeditionLaunch.options(viewFor(aboard, done.pilot), memory())).toEqual([]);
  });

  it("walks to ICARUS, summons, gives the crew the cycle to board, then boards and launches from inside", async () => {
    const { game: start, pilot, crew, planId } = orbitSetup({ instant: true });
    // The crew bot has seen the plan it holds a slot on while it was open (its prep memory).
    const crewBot = new GoalBot(3, 4, [expeditionPrep]);
    await crewBot.decideAction(viewFor(start, crew));
    const pilotBot = new GoalBot(1, 2, [expeditionLaunch]);
    const { game: summoned, taken: taken1 } = await untilReady(start, pilot, pilotBot);
    expect(taken1.some((a) => a.type === "summon" && a.plan === planId)).toBe(true);
    expect(taken1.some((a) => a.type === "board_icarus" || a.type === "icarus_takeoff")).toBe(false);
    expect(summoned.plans.find((p) => p.id === planId)!.status).toBe("called");
    expect(summoned.players.find((p) => p.id === crew)!.room).toBe(ICARUS_BAY);

    // The summoned crew bot boards on arrival.
    const { game: boarded, taken: crewTaken } = await untilReady(summoned, crew, crewBot);
    expect(crewTaken.some((a) => a.type === "board_icarus")).toBe(true);
    expect(boarded.players.find((p) => p.id === crew)!.boardedIcarus).toBe(true);

    const { game: after, taken: taken2 } = await untilReady(boarded, pilot, pilotBot);
    // An instant expedition brings the crew back aboard (owner, 2026-12-01), so the Pilot may launch again at once.
    expect(taken2.map((a) => a.type).slice(0, 2)).toEqual(["board_icarus", "icarus_takeoff"]);
    expect(after.expeditions.length).toBeGreaterThanOrEqual(1);
    // The crew bot, idle since boarding, stays aboard and goes on every run.
    for (const report of after.expeditions) expect(report.members).toEqual(expect.arrayContaining([pilot, crew]));
  });

  it("launches without a summoned holder who hasn't boarded by the next cycle", async () => {
    // Fruit trees never roll "again", so the sectors are all explored after one trip and the Pilot doesn't relaunch, whatever the seed.
    const { game: start, pilot, crew } = orbitSetup({ instant: true, sectors: [{ tag: "FRUIT_TREES", explored: false }, { tag: "OXYGEN", explored: false }] });
    const bot = new GoalBot(1, 2, [expeditionLaunch]);
    const { game: summoned } = await untilReady(start, pilot, bot);
    expect(summoned.players.find((p) => p.id === crew)!.room).toBe(ICARUS_BAY);
    const next = newCycle(summoned);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const { game: after, taken } = await untilReady(next.state, pilot, bot);
    expect(taken.map((a) => a.type)).toEqual(["board_icarus", "icarus_takeoff"]);
    expect(after.expeditions[0]!.members).toEqual([pilot]);
  });

  it("waits in ICARUS when short on AP and launches on the next cycle", async () => {
    const { game: start, pilot } = orbitSetup({ instant: true });
    const lowAp = edit(start, pilot, (p) => {
      p.room = DEFAULT_CONFIG.expedition.room;
      p.ap = 1;
    });
    const bot = new GoalBot(1, 2, [expeditionLaunch]);
    const { game: summoned, taken: taken1 } = await untilReady(lowAp, pilot, bot);
    expect(taken1.some((a) => a.type === "summon")).toBe(true);
    expect(taken1.some((a) => a.type === "icarus_takeoff")).toBe(false);
    expect(summoned.players.find((p) => p.id === pilot)!.room).toBe(ICARUS_BAY);

    // The next cycle the Pilot boards (free) but still can't afford the takeoff, so waits aboard.
    const cycle2 = newCycle(summoned);
    expect(cycle2.ok).toBe(true);
    if (!cycle2.ok) return;
    const { game: aboard, taken: taken2a } = await untilReady(edit(cycle2.state, pilot, (p) => (p.ap = 1)), pilot, bot);
    expect(taken2a.map((a) => a.type)).toEqual(["board_icarus"]);
    expect(aboard.players.find((p) => p.id === pilot)!.boardedIcarus).toBe(true);
    expect(leaveIcarus.options(viewFor(aboard, pilot), memory())).toEqual([]);

    const next = newCycle(edit(aboard, pilot, (p) => (p.ap = 6)));
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const { game: launched, taken: taken2 } = await untilReady(next.state, pilot, bot);
    expect(taken2.some((a) => a.type === "icarus_takeoff")).toBe(true);
    expect(launched.expeditions).toHaveLength(1);
  });

  it("on an airless planet, picks up a spacesuit before boarding", async () => {
    // Fruit trees never roll "again", so one trip explores the planet and the Pilot doesn't relaunch, whatever the seed.
    const { game: start, pilot } = orbitSetup({ instant: true, sectors: [{ tag: "FRUIT_TREES", explored: false }] });
    const inBay = edit(start, pilot, (p) => (p.room = ICARUS_BAY));
    expect(inBay.items.some((i) => i.type === "space_suit" && i.at.kind === "room" && i.at.id === ICARUS_BAY)).toBe(true);
    const bot = new GoalBot(1, 2, [expeditionLaunch]);
    const { game: summoned, taken: first } = await untilReady(inBay, pilot, bot);
    expect(first.map((a) => a.type)).toEqual(["take", "summon"]);
    // The summoned (human) holder doesn't board; the next cycle the Pilot goes, suited.
    const { game: after, taken } = await untilReady(newCycleOk(summoned), pilot, bot);
    expect(taken.map((a) => a.type)).toEqual(["board_icarus", "icarus_takeoff"]);
    expect(after.expeditions).toHaveLength(1);
  });

  it("on an airless planet with no spacesuit to be had, gives up without summoning", async () => {
    const { game: start, pilot, planId } = orbitSetup({ sectors: [{ tag: "FOREST", explored: false }] });
    const noSuits = { ...edit(start, pilot, (p) => (p.room = ICARUS_BAY)), items: start.items.filter((i) => i.type !== "space_suit") };
    const bot = new GoalBot(1, 2, [expeditionLaunch]);
    const { game: after, taken } = await untilReady(noSuits, pilot, bot);
    expect(taken).toEqual([]);
    expect(after.plans.find((p) => p.id === planId)!.status).toBe("open");
  });

  it("crew aboard with no takeoff gets off after ICARUS_BOARD_WAIT_CYCLES and gives up on the plan", async () => {
    const { game: start, pilot, crew } = orbitSetup();
    const crewBot = new GoalBot(3, 4, [expeditionPrep, leaveIcarus]);
    await crewBot.decideAction(viewFor(start, crew));
    const pilotBot = new GoalBot(1, 2, [expeditionLaunch]);
    const { game: summoned } = await untilReady(start, pilot, pilotBot);
    let { game } = await untilReady(summoned, crew, crewBot);
    expect(game.players.find((p) => p.id === crew)!.boardedIcarus).toBe(true);

    // The Pilot never launches: the crew bot waits aboard, then gets off.
    for (let c = 1; c < ICARUS_BOARD_WAIT_CYCLES; c++) {
      const next = newCycle(game);
      if (!next.ok) throw new Error("newCycle failed");
      const r = await untilReady(next.state, crew, crewBot);
      expect(r.taken).toEqual([]);
      game = r.game;
    }
    const last = newCycle(game);
    if (!last.ok) throw new Error("newCycle failed");
    const { game: off, taken } = await untilReady(last.state, crew, crewBot);
    // Off the Icarus, it picks its iTrackie back up from the bay floor and doesn't board again.
    expect(taken.map((a) => a.type)).toEqual(["leave_icarus", "take"]);
    expect(off.players.find((p) => p.id === crew)!.room).toBe(ICARUS_BAY);
    expect(off.items.some((i) => i.at.kind === "player" && i.at.id === crew && i.type === ITRACKIE_ITEM)).toBe(true);
  });
});

describe("leaveIcarus: no bot is left aboard the docked Icarus with nothing to wait for", () => {
  it("gets off at once when not launching or waiting as crew, and is offered nowhere else", async () => {
    const { game: base, id } = setup();
    const inBay = edit(base, id, (p) => (p.room = ICARUS_BAY));
    expect(leaveIcarus.options(viewFor(inBay, id), memory())).toEqual([]);
    const aboard = edit(base, id, (p) => Object.assign(p, { room: ICARUS_BAY, boardedIcarus: true }));
    expect(leaveIcarus.options(viewFor(aboard, id), memory())).toHaveLength(1);
    const bot = new GoalBot(1, 2, SOLO_GOALS);
    // Boarded, it is still in the bay and sees its floor (#469): its first turn may share an item seen there.
    const { game, taken } = await play(aboard, id, bot, 2);
    expect(taken.map((a) => a.type)).toEqual(["leave_icarus"]);
    expect(game.players.find((p) => p.id === id)!.room).toBe(ICARUS_BAY);
  });
});

describe("repairDoor goal", () => {
  it("repairs a broken door in its current room while preserving BOT_AP_RESERVE", async () => {
    const { game: base, id } = setup();
    const neighbor = base.config.rooms["LABORATORY"]![0]!;
    const door = doorId("LABORATORY", neighbor);
    const broken = edit(base, id, (p) => {
      p.room = "LABORATORY";
      p.ap = 5;
      p.statuses = ["genius"]; // 100% repair success
    });
    breakDoor(broken, door);

    // At reserve (ap = 2), repairDoor is not offered (would dip below BOT_AP_RESERVE = 2).
    const atReserve = edit(broken, id, (p) => (p.ap = 2));
    expect(repairDoor.options(viewFor(atReserve, id), memory())).toEqual([]);

    // With spare AP above reserve, the bot repairs the broken door in its room.
    const bot = new GoalBot(1, 2, [repairDoor]);
    const { game: after, taken } = await play(broken, id, bot, 4);
    expect(taken).toContainEqual({ type: "repair", door });
    expect(after.doors[door]).toBeUndefined();
  });

  it("routes to a reported broken door on the nearest reachable side", async () => {
    const { game: base, id } = setup();
    // Pick a door not adjacent to CORRIDOR_A so the bot has to walk to the nearer endpoint.
    const door = doorId("CORRIDOR_C", base.config.rooms["CORRIDOR_C"]![0]!);
    const [a, b] = doorRooms(door);
    const closer = shortestPath(base.config.rooms, "CORRIDOR_A", a)!.length <= shortestPath(base.config.rooms, "CORRIDOR_A", b)!.length ? a : b;
    const otherId = base.players.find((p) => p.id !== id)!.id;

    const broken = edit(base, id, (p) => {
      p.room = "CORRIDOR_A";
      p.ap = 10;
      p.mp = 12;
      p.statuses = ["genius"];
    });
    breakDoor(broken, door);
    broken.reports.push({ kind: "door", door, by: otherId });

    expect(repairDoor.options(viewFor(broken, id), memory()).map((g) => g.key)).toEqual([`repairDoor:go:${door}`]);

    const bot = new GoalBot(1, 2, [repairDoor]);
    const { game: after, taken } = await play(broken, id, bot, 10);
    expect(taken.some((a) => a.type === "move")).toBe(true);
    expect(taken).toContainEqual({ type: "repair", door });
    expect(after.doors[door]).toBeUndefined();
    expect(after.players.find((p) => p.id === id)!.room).toBe(closer);
  });

  it("skips a reported broken door whose sides are unreachable", () => {
    const { game: base, id } = setup();
    const otherId = base.players.find((p) => p.id !== id)!.id;
    const distantDoor = doorId("CORRIDOR_C", base.config.rooms["CORRIDOR_C"]![0]!);

    // Isolate the bot in LABORATORY by breaking every door out of LABORATORY, and mark here ended so only reported distant doors are considered.
    const isolated = edit(base, id, (p) => {
      p.room = "LABORATORY";
      p.ap = 10;
      p.mp = 12;
    });
    for (const exit of isolated.config.rooms["LABORATORY"]!) {
      breakDoor(isolated, doorId("LABORATORY", exit));
    }
    breakDoor(isolated, distantDoor);
    isolated.reports.push({ kind: "door", door: distantDoor, by: otherId });

    const mem = memory();
    for (const exit of isolated.config.rooms["LABORATORY"]!) mem.ended.add(`repairDoor:here:${doorId("LABORATORY", exit)}`);
    expect(repairDoor.options(viewFor(isolated, id), mem)).toEqual([]);
  });

  it("doesn't walk to the other side of a reported door it can't repair from this side (Rubella)", async () => {
    const { game: base, id } = setup();
    const otherId = base.players.find((p) => p.id !== id)!.id;
    const neighbor = base.config.rooms["LABORATORY"]![0]!;
    const door = doorId("LABORATORY", neighbor);
    const sick = edit(base, id, (p) => {
      p.room = "LABORATORY";
      p.ap = 10;
      p.mp = 12;
      p.modifiers.push("rubella_disease");
    });
    breakDoor(sick, door);
    sick.reports.push({ kind: "door", door, by: otherId });

    expect(repairDoor.options(viewFor(sick, id), memory())).toEqual([]);
    const { taken } = await play(sick, id, new GoalBot(1, 2, [repairDoor]), 10);
    expect(taken.filter((a) => a.type === "move")).toEqual([]);
  });

  it("doesn't swing to the other side after its repair here ended", () => {
    const { game: base, id } = setup();
    const otherId = base.players.find((p) => p.id !== id)!.id;
    const neighbor = base.config.rooms["LABORATORY"]![0]!;
    const door = doorId("LABORATORY", neighbor);
    const broken = edit(base, id, (p) => {
      p.room = "LABORATORY";
      p.ap = 10;
      p.mp = 12;
    });
    breakDoor(broken, door);
    broken.reports.push({ kind: "door", door, by: otherId });

    const mem = memory();
    mem.ended.add(`repairDoor:here:${door}`);
    expect(repairDoor.options(viewFor(broken, id), mem)).toEqual([]);
    // From across the ship, the same report is still worth walking to.
    const far = edit(broken, id, (p) => (p.room = "CORRIDOR_A"));
    if (!doorRooms(door).includes("CORRIDOR_A")) expect(repairDoor.options(viewFor(far, id), memory()).map((g) => g.key)).toEqual([`repairDoor:go:${door}`]);
  });

  it("ending the repair of one door here leaves another broken door here open", () => {
    const { game: base, id } = setup();
    const [n1, n2] = base.config.rooms["LABORATORY"]!;
    const first = doorId("LABORATORY", n1!);
    const second = doorId("LABORATORY", n2!);
    const broken = edit(base, id, (p) => {
      p.room = "LABORATORY";
      p.ap = 10;
    });
    breakDoor(broken, first);
    breakDoor(broken, second);

    const mem = memory();
    mem.ended.add(`repairDoor:here:${first}`);
    expect(repairDoor.options(viewFor(broken, id), mem).map((g) => g.key)).toEqual([`repairDoor:here:${second}`]);
  });
});

describe("Antisocial bots (#470)", () => {
  /** The human bot made Antisocial, short on AP, everyone else moved into `crowd`. */
  const antisocial = (crowd: string, ap = 1) => {
    const { game: start, id } = setup();
    let game = edit(start, id, (p) => {
      p.modifiers.push("antisocial");
      p.ap = ap;
      p.room = "REFECTORY";
    });
    for (const p of game.players.filter((q) => q.id !== id)) game = edit(game, p.id, (q) => (q.room = crowd));
    return { game, id };
  };

  it("never gets a rest option", () => {
    const { game, id } = antisocial("LABORATORY");
    expect(rest.options(viewFor(game, id), memory())).toEqual([]);
  });

  it("isolates in the Rear Corridor, walks there and stays", async () => {
    const { game, id } = antisocial("LABORATORY");
    expect(isolate.options(viewFor(game, id), memory()).map((g) => g.key)).toEqual([`isolate:${ISOLATE_ROOM}`]);
    const { game: after, taken } = await oneCycle(game, id, new GoalBot(1, 2, [isolate]));
    expect(taken.every((a) => a.type === "move")).toBe(true);
    expect(after.players.find((p) => p.id === id)!.room).toBe(ISOLATE_ROOM);
  });

  it("picks the nearest empty room when someone is in the Rear Corridor", () => {
    const { game: crowded, id } = antisocial("LABORATORY");
    const other = crowded.players.find((p) => p.id !== id)!.id;
    const game = edit(crowded, other, (p) => (p.room = ISOLATE_ROOM));
    const [goal] = isolate.options(viewFor(game, id), memory());
    // Alone in the refectory already (everyone else is in the lab or the corridor): it stays put.
    expect(goal!.key).toBe("isolate:REFECTORY");
  });

  it("is never offered to a bot without the trait", () => {
    const { game, id } = setup();
    expect(isolate.options(viewFor(game, id), memory())).toEqual([]);
    expect(SOLO_GOALS).toContain(isolate);
  });
});

describe("the fuel relay (owner, 2026-11-20, Run A2c)", () => {
  const say = (game: GameState, by: string, text: string): GameState => {
    const r = applyInput(game, { type: "chat", channel: "global", text, by });
    if (!r.ok) throw new Error(`chat refused: ${text}`);
    return r.state;
  };
  /** A helper seat with AP to spare (a Technician unless `technician` is false), and another seat as the Commander. */
  function relay(technician = true) {
    const { game: start, id } = setup();
    const game = edit(start, id, (p) => {
      p.ap = 8;
      p.mp = 12;
      p.skills = technician ? ["engineer"] : [];
      if (!technician && p.character === "raluca") p.character = "chun";
    });
    const commander = game.players.find((p) => p.id !== id && p.alive)!.id;
    game.titles.commander = commander;
    game.ship.combustion = 0;
    return { game, id, commander };
  }
  /** Plays `bot` until `done` holds (or `turns` run out). */
  async function until(game: GameState, id: string, bot: GoalBot, done: (g: GameState) => boolean, turns = 80) {
    const taken: Action[] = [];
    for (let t = 0; t < turns && !done(game); t++) {
      const r = await play(game, id, bot, 1);
      game = r.game;
      taken.push(...r.taken);
    }
    return { game, taken };
  }
  const posted = (game: GameState, by: string): string[] => game.chat.filter((m) => m.channel === "global" && m.from === by && m.text.startsWith("Fuel:")).map((m) => m.text);

  it("parses only its three lines, with levels the chamber can hold", () => {
    expect(parseFuelLine(formatFuelNeed(3))).toEqual({ kind: "need", level: 3 });
    expect(parseFuelLine(FUEL_LOADING_LINE)).toEqual({ kind: "loading" });
    expect(parseFuelLine(formatFuelReport(0))).toEqual({ kind: "report", level: 0 });
    expect(parseFuelLine("Fuel: need 0")).toBeNull();
    expect(parseFuelLine("Fuel: need 10")).toBeNull();
    expect(parseFuelLine("Fuel: need lots")).toBeNull();
  });

  it("keeps the latest request, the cycle's first claim and the report, and drops them once the ship moves", () => {
    const { game: start, id, commander } = relay();
    const other = start.players.find((p) => p.id !== id && p.id !== commander && p.alive)!.id;
    let game = say(start, commander, formatFuelNeed(2));
    game = say(game, other, FUEL_LOADING_LINE);
    game = say(game, id, FUEL_LOADING_LINE);
    const m = memory();
    observeFuel(viewFor(game, id), m);
    expect(m.fuel.request?.level).toBe(2);
    expect(m.fuel.claim?.by).toBe(other);
    game = say(game, other, formatFuelReport(2));
    observeFuel(viewFor(game, id), m);
    expect(m.fuel.report?.level).toBe(2);
    expect(loadFuel.options(viewFor(game, id), m)).toEqual([]); // answered
    observeFuel(viewFor({ ...game, navigation: { ...game.navigation, arriving: { planet: null } } }, id), m);
    expect(m.fuel.request).toBeNull();
  });

  it("a Technician claims a request at once, fills the chamber to exactly the level, and reports once", async () => {
    const { game: start, id, commander } = relay();
    const fuel = start.ship.fuel;
    const game = say(start, commander, formatFuelNeed(3));
    const { game: after, taken } = await until(game, id, new GoalBot(1, 2, [loadFuel]), (g) => posted(g, id).includes(formatFuelReport(3)));
    expect(posted(after, id)).toEqual([FUEL_LOADING_LINE, formatFuelReport(3)]);
    const work = taken.map((a) => a.type).filter((t) => t !== "move" && !t.startsWith("report_"));
    // Fetched before reading the chamber (empty after a jump); a second trip if the hands hold fewer than 3.
    expect(work[0]).toBe("take_fuel");
    expect(work.filter((t) => t === "check_combustion")).toHaveLength(1);
    expect(work.filter((t) => t === "take_fuel")).toHaveLength(3);
    expect(work.filter((t) => t === "load_fuel")).toHaveLength(3);
    expect(after.ship.combustion).toBe(3);
    expect(after.ship.fuel).toBe(fuel - 3);
  });

  it("unloads a chamber holding more than asked", async () => {
    const { game: start, id, commander } = relay();
    start.ship.combustion = 4;
    const game = say(start, commander, formatFuelNeed(1));
    const { game: after, taken } = await until(game, id, new GoalBot(1, 2, [loadFuel]), (g) => posted(g, id).includes(formatFuelReport(1)));
    expect(after.ship.combustion).toBe(1);
  });

  it("others wait a cycle, nobody takes a request claimed this cycle, and the Commander never takes it", () => {
    const { game: start, id, commander } = relay(false);
    const game = say(start, commander, formatFuelNeed(2));
    const m = memory();
    observeFuel(viewFor(game, id), m);
    expect(loadFuel.options(viewFor(game, id), m)).toEqual([]);
    const later = newCycleOk(game);
    observeFuel(viewFor(later, id), m);
    expect(loadFuel.options(viewFor(later, id), m)).toHaveLength(1);
    const claimed = say(later, commander, FUEL_LOADING_LINE);
    observeFuel(viewFor(claimed, id), m);
    expect(loadFuel.options(viewFor(claimed, id), m)).toEqual([]);
    const cm = memory();
    const asCommander = { ...later, titles: { ...later.titles, commander: id } };
    observeFuel(viewFor(asCommander, id), cm);
    expect(loadFuel.options(viewFor(asCommander, id), cm)).toEqual([]);
    expect(SOLO_GOALS).toContain(loadFuel);
  });
});

describe("BIOS crew locks in bot goals", () => {
  it("does not offer project to non-Designers in the Nexus under projects lock, and offers it to Designers", () => {
    const { game: start, id } = setup();
    const base = edit(start, id, (p) => {
      p.room = "NEXUS_ROOM";
      p.skills = [];
      p.ap = 12;
    });
    base.bios.crew_lock = "projects";
    expect(project.options(viewFor(base, id), memory())).toEqual([]);
    // Dirty non-Designer is not told to work on locked projects (so shower won't fire for projects).
    const dirty = edit(base, id, (p) => {
      p.statuses = ["dirty"];
    });
    expect(projectOptions(viewFor(dirty, id), memory(), true)).toEqual([]);
    // Designer IS offered project.
    const designer = edit(base, id, (p) => {
      p.skills = ["designer"];
    });
    expect(project.options(viewFor(designer, id), memory())).toHaveLength(1);
  });

  it("does not offer research to unqualified bots in the lab or Nexus under research lock, and offers it to Biologist/Medic/Polyvalent", () => {
    const { game: start, id } = setup();
    for (const room of ["LABORATORY", "NEXUS_ROOM"] as const) {
      const base = edit(start, id, (p) => {
        p.room = room;
        p.skills = [];
        p.ap = 12;
      });
      base.bios.crew_lock = "research";
      expect(research.options(viewFor(base, id), memory())).toEqual([]);
    }
    for (const skill of ["biologist", "medic", "skilful"] as const) {
      const qualified = edit(start, id, (p) => {
        p.room = "LABORATORY";
        p.skills = [skill];
        p.ap = 12;
      });
      qualified.bios.crew_lock = "research";
      expect(research.options(viewFor(qualified, id), memory())).toHaveLength(1);
    }
  });

  it("bots act legally without looping under all three crew locks", async () => {
    for (const lock of ["piloting", "projects", "research"] as const) {
      const { game: start, id } = setup(11);
      const game = edit(start, id, (p) => {
        p.room = "REFECTORY";
        p.skills = [];
        p.ap = 12;
      });
      game.bios.crew_lock = lock;
      const { taken } = await play(game, id, new GoalBot(1, 2, SOLO_GOALS), 15);
      expect(taken.every((a) => (lock === "projects" ? a.type !== "project" : true))).toBe(true);
      expect(taken.every((a) => (lock === "research" ? a.type !== "research" : true))).toBe(true);
      expect(taken.every((a) => (lock === "piloting" ? a.type !== "takeoff" && a.type !== "icarus_takeoff" : true))).toBe(true);
    }
  });
});
