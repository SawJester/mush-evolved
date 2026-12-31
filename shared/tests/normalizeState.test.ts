import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, resolveConfig } from "../src/config.ts";
import { createGame } from "../src/rules.ts";
import { dropQueues } from "../src/queue.ts";
import { fullViewFor, seatStarts, type FullView } from "../src/fullView.ts";
import {
  added,
  NormalizeError,
  normalizeContainer,
  normalizeDocument,
  normalizeFullView,
  normalizeGame,
  normalizeHunterTarget,
  normalizeReport,
  normalizeGiveAsset,
  normalizeReceiveAsset,
  normalizeOverrides,
  normalizePlanSlot,
  normalizePlanTask,
  normalizeSpot,
  overridesOf,
  hasQueues,
  STATE_VERSION,
  TooNewError,
  upgrade,
  MIN_STATE_VERSION,
  normalizeFrame,
} from "../src/normalizeState.ts";
import { UPGRADE_STEPS, type UpgradeStep } from "../src/upgradeSteps.ts";
import type { GiveAsset, ReceiveAsset } from "../src/merchants.ts";
import type { ConfigOverrides, Container, GameState, HunterTarget, PlanSlot, Report, PlanTask, PlayerState, Spot } from "../src/types.ts";
import { play } from "./randomGame.ts";
import { addProbes, probesIn } from "./storedShape.ts";
import { makeSeats } from "./support.ts";

/** A game as storage hands it back: plain JSON, without its config. */
type Raw = Record<string, any>;
const stored = (game: GameState): Raw => {
  const { config: _config, ...rest } = JSON.parse(JSON.stringify(game)) as GameState;
  return rest;
};

/** The game as a load should give it back: the same, with every action under way and queued dropped (#384). */
const withoutQueues = (game: GameState): GameState => {
  const copy = JSON.parse(JSON.stringify(game)) as GameState;
  for (const p of copy.players) Object.assign(p, { current: null, queue: [] });
  return copy;
};

const fresh = () => ({ game: createGame(makeSeats(3), DEFAULT_CONFIG, 7), overrides: {} as ConfigOverrides });
// A seeded random game some way in (#335): chat, channels, items moved, cycles passed, actions under way.
const PLAYED_STATE = play(600, 11).state;
const played = () => ({ game: PLAYED_STATE, overrides: { manualCycles: true } as ConfigOverrides });

/** A fresh game with every optional field and every collection a random game leaves empty filled in by hand. */
function handFilled() {
  const { game, overrides } = fresh();
  const [a, b] = game.players as [PlayerState, PlayerState];
  // Every optional field set, so a field copied from the wrong key shows.
  Object.assign(a, {
    transferUsed: true,
    epigeneticsUsed: true,
    massMoulderingUsed: true,
    fairyRingUsed: true,
    apprenticeUsed: true,
    geniusUsed: true,
    bodyTakenBy: b.character,
    convertedNotice: true,
    announcementSeen: 3,
    spot: { kind: "door", door: "BRIDGE" },
    enteredFrom: "BRIDGE",
    enteredRoomAt: 1234,
    lyingIn: "BED",
    lyingSince: 2,
    pushedBy: b.id,
    outcastBy: b.id,
    lastSeenAt: 99,
    inactivity: "inactive",
    inactiveFrom: 5,
    boringToday: true,
    fertileToday: true,
    doormanToday: true,
    chitchatToday: true,
    showeredToday: true,
    compelledCycles: 3,
    compulsionGrace: 1,
    unheard: { global: [[3, 9], [12, 13]] },
    glory: { score: 4, asHuman: 6, byCause: { CYCLE_HUMAN: { n: 3, points: 4, sealed: 1 } }, sealed: { CYCLE_HUMAN: { n: 1, points: 2 } } },
    deathUnknown: true,
    deathHolds: { titles: ["commander"], lost: true, ship: "PATROL_SHIP_A_0" },
    pendingDeathGlory: [{ mind: b.mind, cause: "MUSH_FEAR", points: 3, real: true }],
    stats: { placeholder: 2 },
    interrogatedToday: true,
    snoopedToday: ["FRONT_STORAGE"],
    mycoscannedToday: true,
    solTriedToday: true,
    determinedToday: true,
    accommodationOffers: [{ by: b.id, until: 500 }],
    statusCycles: { cold_disease: 3, immune: 2, treat_disease: 4, energize: 2, perception: 3 },
    badLuckBy: b.mind,
    radioHackedOwners: [b.id],
    statusStacks: { independent: 2 },
    calmedDisorders: { depression_disorder: 2 },
    pendingDiseases: [{ id: "cold_disease", atCycle: 14 }],
    diseaseImmunity: { flu_disease: 15 },
    bookSkill: "cook",
  } satisfies Partial<PlayerState>);
  game.items[0]!.hiddenBy = a.id;
  Object.assign(game.items[1]!, { of: b.id, builds: "x", charges: 2, teaches: "y", spores: 1, sporedBy: [a.mind], mushBy: b.mind, broken: true, jelly: 3, plant: { species: "fruit_banana", age: null, thirst: 2, sick: true, sickCycles: 2 } });
  game.doors = { "CORRIDOR_A|LABORATORY": { broken: true } };
  game.space = [{ id: "d1", type: "metal_scraps", plant: { species: "fruit_banana", age: 1, thirst: 0, sick: false } }];
  game.equipment.BRIDGE = [{ id: "BRIDGE:X", type: "X", broken: true, jelly: 2 }];
  game.log.push({ id: 77, seq: 0, cycle: 1, at: 5, key: "k", params: { n: 1, s: "t" }, room: "BRIDGE", visibleTo: [a.id], level: "warning", aggressive: true });
  game.chat.push({ id: 78, seq: 0, cycle: 1, at: 6, channel: "mush", from: null, isBot: false, text: "", system: { key: "s", params: { n: 2 } } });
  game.chat.push({ id: 79, seq: 0, cycle: 1, at: 7, channel: "global", from: a.id, isBot: false, text: "to the bridge", announcement: 3 });
  game.channels.push({ id: "pc-1", name: "", members: [a.id, b.id], createdBy: a.id, planningClosed: true, day: 1, cycleOfDay: 2 });
  game.threads.push({ id: "th-1", name: "t", from: 3, createdBy: b.id, cycle: 4 });
  game.plans.push({
    id: "plan-1",
    channel: "pc-1",
    author: a.id,
    room: "BRIDGE",
    purpose: "meal",
    status: "called",
    postedDay: 1,
    slots: [
      { kind: "onCall", holder: b.id, reservedFor: b.id, outcome: "arrived" },
      { kind: "task", task: { type: "research", research: "r" }, holder: null, reservedFor: a.id, done: true, struck: "already_done" },
      { kind: "task", task: { type: "repair_pilgred" }, holder: a.id, done: false },
    ],
  });
  game.planets[a.id] = [{ id: "pl-1", name: "Zed", direction: game.navigation.heading, distance: 3, sectors: [{ tag: "FOREST" as never, known: true, explored: true }] }];
  game.sharedPlanets.push({ id: "sp-1", name: "Pila", sectors: ["OXYGEN", null], text: "nice", by: a.id, day: 1, cycleOfDay: 3, stale: true, planet: "pl-1", reports: ["ex-1"] });
  game.sharedPlants = { plants: [{ species: "fruit_banana", effects: "+1 AP", thirst: 1, sickCycles: 2, young: false }], text: "water me", by: a.id, day: 1, cycleOfDay: 4 };
  game.deloggedBy = { LABORATORY: a.mind };
  game.trapSetBy = { LABORATORY: a.mind };
  game.fireBy = { LABORATORY: a.mind };
  game.diseaseBy = { [b.id]: { cold_disease: a.mind } };
  game.hullLost = 12;
  game.naturalistSown = ["fruit01"];
  game.ambitiousTitles = ["commander"];
  game.fairyRings = [{ room: "LABORATORY", owner: a.mind, tapped: true }, { room: "BRIDGE", owner: b.mind }];
  game.sharedPilgred = { percent: 45, text: "need physicist", by: a.id, day: 1, cycleOfDay: 4 };
  game.announcement = { id: 3, text: "to the bridge", by: a.id, character: a.character, cycle: 2 };
  game.expeditions.push({
    id: "ex-1",
    members: [a.id, b.id],
    crew: [a.character, b.character],
    planet: "Zed",
    events: [
      { sector: "LANDING", kind: "fight", amount: 4, item: "metal_scraps", fight: { strength: 3, grenades: 1, won: true }, hurt: [{ name: a.character, hp: 2 }], died: [b.character] },
      { sector: "FOREST", kind: "lost", who: a.character },
    ],
    lostAt: { [a.id]: 2 },
  });
  game.navigation = { heading: game.navigation.heading, orbit: "pl-1", arriving: { planet: "pl-1" }, lastTurn: { n: 3, side: "left" } };
  game.hunters.list.push({ id: "h1", hp: 2, hitChance: 0.4, target: { kind: "ship" }, type: "dice", countdown: null });
  game.relay.projects.p = { batches: [{ room: "NEXUS_ROOM", status: "open", holders: [a.id], tokens: [{ by: a.id, base: 6, roll: 0.2, cycle: 1 }] }, { room: "SICK_BAY", status: "waiting", holders: [], tokens: [{ by: b.id, base: 6, roll: 0.4, flat: 1, unpenalized: true }] }] };
  game.relay.research.r = { tokens: [{ by: a.id, base: 3, roll: 0.5, batch: 1 }], pending: [{ by: b.id, base: 2, roll: 0.1, contaminatedBy: b.id }], batches: [{ cycle: 1, spoiled: [{ by: b.id }] }] };
  game.chatOutbox = { sealed: [{ channel: "global", page: 0, messages: [game.chat.at(-1)!] }], dropped: [{ channel: "pc-2", pages: 1 }], texts: [] };
  game.chatOutbox.texts.push({ kind: "joke", id: "d1.0", writer: a.mind, cycle: 1 }, { kind: "post_it", id: "i9", writer: b.mind, cycle: 1 }, { kind: "heard", line: 77, joke: "d1.0" });
  return { game, overrides };
}

/** Every object and array reachable from `value`. */
function objectsIn(value: unknown, into = new Set<object>()): Set<object> {
  if (value === null || typeof value !== "object" || into.has(value)) return into;
  into.add(value);
  for (const child of Object.values(value)) objectsIn(child, into);
  return into;
}

describe("normalizeGame", () => {
  for (const [name, make] of [
    ["a fresh 3-seat game", fresh],
    ["a random game a few cycles in", played],
  ] as const) {
    it(`gives back ${name} as it was, without its queues`, () => {
      const { game, overrides } = make();
      expect(normalizeGame(stored(game), overrides)).toStrictEqual(withoutQueues(game));
    });

    it(`is idempotent on ${name}`, () => {
      const { game, overrides } = make();
      const once = normalizeGame(stored(game), overrides);
      expect(normalizeGame(stored(once), overrides)).toStrictEqual(once);
    });

    it(`shares nothing with its input, for ${name}`, () => {
      const { game, overrides } = make();
      const raw = stored(game);
      const input = objectsIn(raw);
      for (const object of objectsIn(normalizeGame(raw, overrides))) expect(input.has(object)).toBe(false);
    });
  }

  it("the random game has something to drop and something in the nested structs", () => {
    const { game } = played();
    // Guards the round trip above against testing an empty game.
    expect(game.cycle).toBeGreaterThan(3);
    expect(game.channels.length + game.chat.length).toBeGreaterThan(0);
    expect(game.players.some((p) => p.spot !== undefined)).toBe(true);
  });

  it("gives back, as they were, the collections a random game leaves empty", () => {
    const { game, overrides } = handFilled();
    expect(normalizeGame(stored(game), overrides)).toStrictEqual(withoutQueues(game));
  });

  it("drops a key added to any struct of a game with every collection filled, so each goes through its normalizer", () => {
    const { game, overrides } = handFilled();
    const raw = { game: stored(game) };
    expect(addProbes(raw)).toBeGreaterThan(50);
    expect(probesIn({ game: normalizeGame(raw.game, overrides) })).toEqual([]);
  });

  it("loads a player who died before causes were stored with no cause, and keeps a stored one (#416)", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    raw.players[0].alive = false;
    raw.players[1].alive = false;
    raw.players[1].deathCause = "burnt";
    const loaded = normalizeGame(raw, overrides);
    expect("deathCause" in loaded.players[0]!).toBe(false);
    expect(loaded.players[1]!.deathCause).toBe("burnt");
  });

  it("drops the action under way and the queue", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    raw.players[0].current = { action: { type: "ready" }, adjustment: { ap: 0, mp: 0 }, since: 1, until: 2 };
    raw.players[0].queue = [{ action: { type: "ready" }, adjustment: { ap: 0, mp: 0 } }];
    const player = normalizeGame(raw, overrides).players[0]!;
    expect(player.current).toBeNull();
    expect(player.queue).toEqual([]);
  });

  it("resolves the config from the overrides", () => {
    const { game } = fresh();
    expect(normalizeGame(stored(game), { cycleHours: 2 }).config.cyclesPerDay).toBe(12);
  });

  it("keeps a stored null", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    Object.assign(raw, { winner: null, ending: null });
    raw.players[0].satietyZeroSince = null;
    raw.navigation = { heading: raw.navigation.heading, orbit: null, arriving: { planet: null }, lastTurn: null };
    raw.hunters.since = null;
    raw.hunters.list = [{ id: "h1", hp: 3, hitChance: 0.5, target: null }];
    raw.titles.commander = null;
    const out = normalizeGame(raw, overrides);
    expect([out.winner, out.ending, out.players[0]!.satietyZeroSince, out.navigation.orbit, out.navigation.lastTurn]).toEqual([null, null, null, null, null]);
    expect(out.navigation.arriving).toEqual({ planet: null });
    expect(out.hunters.since).toBeNull();
    // Stored before #388: a plain hunter with no countdown.
    expect(out.hunters.list[0]).toMatchObject({ type: "hunter", countdown: null });
    expect(out.hunters.list[0]!.target).toBeNull();
    expect(out.titles.commander).toBeNull();
  });

  it("removes an undefined-valued optional key and any key it doesn't know", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    // Durable Object storage keeps undefined-valued keys through structured clone.
    raw.items[0].of = undefined;
    raw.items[0].__probe = 1;
    raw.__probe = 1;
    raw.players[0].lyingIn = undefined;
    const out = normalizeGame(raw, overrides);
    expect("of" in out.items[0]!).toBe(false);
    expect("__probe" in out.items[0]!).toBe(false);
    expect("__probe" in out).toBe(false);
    expect("lyingIn" in out.players[0]!).toBe(false);
  });

  it("throws on a missing required field, naming its type", () => {
    const missing = (edit: (raw: Raw) => void) => {
      const { game, overrides } = fresh();
      const raw = stored(game);
      edit(raw);
      return () => normalizeGame(raw, overrides);
    };
    expect(missing((raw) => delete raw.items[0].type)).toThrow(new NormalizeError("ItemState.type missing"));
    expect(missing((raw) => delete raw.players[1].hp)).toThrow(new NormalizeError("PlayerState.hp missing"));
    expect(missing((raw) => delete raw.players[1].resources.eng)).toThrow(new NormalizeError("PlayerState.resources.eng missing"));
    expect(missing((raw) => delete raw.bios.actopi)).toThrow(new NormalizeError("GameCore.bios.actopi missing"));
    expect(missing((raw) => delete raw.nextLogId)).toThrow(new NormalizeError("GameCore.nextLogId missing"));
    expect(missing((raw) => delete raw.rng)).toThrow(new NormalizeError("GameState.rng missing"));
    // An undefined-valued key is as missing as an absent one.
    expect(missing((raw) => (raw.ship.hull = undefined))).toThrow(new NormalizeError("ShipResources.hull missing"));
  });

  it("loads a game from before foodstuff destruction with it set to never (#461)", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    delete raw.bios.food_destruction;
    expect(normalizeGame(raw, overrides).bios.food_destruction).toBe("never");
  });

  it("throws on an item type ITEM_TYPES doesn't know (a rename without an upgrade step)", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    raw.items[0].type = "old_kit";
    expect(() => normalizeGame(raw, overrides)).toThrow(new NormalizeError('ItemState.type unknown: "old_kit"'));
  });
});

describe("normalizeFullView", () => {
  /** A frame as storage hands it back: plain JSON. */
  const frame = (game: GameState, starts = true): Raw => JSON.parse(JSON.stringify(fullViewFor(game, starts ? seatStarts(game) : null)));

  for (const [name, make] of [
    ["a fresh 3-seat game", fresh],
    ["a random game a few cycles in", played],
  ] as const) {
    it(`gives back a frame of ${name} as it was, queues included`, () => {
      const { game } = make();
      const raw = frame(game);
      expect(normalizeFullView(raw)).toStrictEqual(frame(game));
    });

    it(`is idempotent on a frame of ${name}`, () => {
      const once = normalizeFullView(frame(make().game));
      expect(normalizeFullView(JSON.parse(JSON.stringify(once)))).toStrictEqual(once);
    });

    it(`shares nothing with its input, for a frame of ${name}`, () => {
      const raw = frame(make().game);
      const input = objectsIn(raw);
      for (const object of objectsIn(normalizeFullView(raw))) expect(input.has(object)).toBe(false);
    });
  }

  it("keeps the action under way and the queue", () => {
    const raw = frame(fresh().game);
    const current = { action: { type: "ready" }, adjustment: { ap: 0, mp: 0 }, since: 1, until: 2 };
    const queue = [{ action: { type: "ready" }, adjustment: { ap: 0, mp: 0 } }];
    Object.assign(raw.players[0], { current, queue });
    const player = normalizeFullView(raw).players[0]!;
    expect(player.current).toEqual(current);
    expect(player.queue).toEqual(queue);
  });

  it("keeps a null starts (pre-selection) and throws on a missing one", () => {
    const raw = frame(fresh().game, false);
    expect(normalizeFullView(raw).starts).toBeNull();
    delete raw.starts;
    expect(() => normalizeFullView(raw)).toThrow("FullView.starts missing");
  });

  it("rebuilds the config from its overrides: this build's numbers, and defaults for fields an old config lacks", () => {
    const raw = frame(fresh().game);
    raw.config.startAp = DEFAULT_CONFIG.startAp + 5; // a balance number changed since the frame was stored
    delete raw.config.dailyHeal; // a field added since
    raw.config.cycleHours = 2; // an override, kept
    raw.config.cyclesPerDay = 12;
    expect(normalizeFullView(raw).config).toStrictEqual(resolveConfig({ ...overridesOf(DEFAULT_CONFIG), cycleHours: 2 }));
  });
});

describe("overridesOf", () => {
  it("reads back the overrides a config was resolved from", () => {
    const overrides: ConfigOverrides = {
      mushCount: 1,
      manualCycles: true,
      instantExpeditions: true,
      cycleHours: 3,
      setupId: "classic",
      preselection: { seats: 8, endsOn: { day: 1, cycle: 4 }, inactiveKickFrom: { day: 1, cycle: 2 }, mushCount: "auto", twoMushAbove: 8, minPlayers: 4 },
    };
    expect(overridesOf(resolveConfig(overrides))).toStrictEqual(overrides);
    expect(resolveConfig(overridesOf(resolveConfig(overrides)))).toStrictEqual(resolveConfig(overrides));
  });

  it("leaves out a null setup and pre-selection, and the keys an old config lacks", () => {
    expect(DEFAULT_CONFIG.setupId).toBeNull();
    expect(DEFAULT_CONFIG.preselection).toBeNull();
    expect(Object.keys(overridesOf(DEFAULT_CONFIG)).sort()).toEqual(["cycleHours", "instantExpeditions", "manualCycles", "mushCount"]);
    expect(overridesOf({ mushCount: 2 })).toStrictEqual({ mushCount: 2 });
  });
});

describe("union normalizers", () => {
  const cases: [string, (raw: any) => unknown, Raw, string][] = [
    ["Container", normalizeContainer, { kind: "room", id: "BRIDGE" }, "kind"],
    ["Spot", normalizeSpot, { kind: "cell", x: 1, y: 2, sitting: true }, "kind"],
    ["HunterTarget", normalizeHunterTarget, { kind: "patrol", id: "PATROL_SHIP_ALPHA_TAMARIN" }, "kind"],
    ["PlanSlot", normalizePlanSlot, { kind: "task", task: { type: "heal", target: "p1" }, holder: null, done: false }, "kind"],
    ["PlanTask", normalizePlanTask, { type: "bring", itemType: "medikit" }, "type"],
    ["DocumentState", normalizeDocument, { kind: "lost_analysis", rows: [] }, "kind"],
    ["Report", normalizeReport, { kind: "fire", room: "BRIDGE", by: "p1" }, "kind"],
    ["GiveAsset", normalizeGiveAsset, { kind: "crew", count: 1 }, "kind"],
    ["ReceiveAsset", normalizeReceiveAsset, { kind: "item", item: "oxy_capsule", count: 5 }, "kind"],
  ];

  for (const [type, normalize, valid, key] of cases) {
    it(`${type}: keeps a known variant and throws on an unknown or missing ${key}`, () => {
      expect(normalize(valid)).toStrictEqual(valid);
      expect(() => normalize({ ...valid, [key]: "teleporter" })).toThrow(new NormalizeError(`${type}.${key} unknown: "teleporter"`));
      expect(() => normalize({ ...valid, [key]: undefined })).toThrow(new NormalizeError(`${type}.${key} missing`));
    });
  }

  // One sample per variant, keyed by its discriminant, so a new variant doesn't compile until it has one here.
  const containers: { [K in Container["kind"]]: Extract<Container, { kind: K }> } = {
    player: { kind: "player", id: "p1" },
    room: { kind: "room", id: "BRIDGE" },
    hostile: { kind: "hostile", id: "hostile:1" },
  };
  const spots: { [K in Spot["kind"]]: Extract<Spot, { kind: K }>[] } = {
    cell: [{ kind: "cell", x: 1, y: 2 }, { kind: "cell", x: 0, y: 0, sitting: false }],
    door: [{ kind: "door", door: "BRIDGE" }],
  };
  const targets: { [K in HunterTarget["kind"]]: Extract<HunterTarget, { kind: K }> } = {
    ship: { kind: "ship" },
    patrol: { kind: "patrol", id: "PATROL_SHIP_ALPHA_TAMARIN" },
    hunter: { kind: "hunter", id: "hunter-1" },
  };
  const reports: { [K in Report["kind"]]: Extract<Report, { kind: K }> } = {
    fire: { kind: "fire", room: "BRIDGE", by: "p1" },
    equipment: { kind: "equipment", equipment: "BRIDGE:COMMUNICATION_CENTER", by: "p2" },
    door: { kind: "door", door: "BRIDGE|FRONT_CORRIDOR", by: "p1" },
  };
  const gives: { [K in GiveAsset["kind"]]: Extract<GiveAsset, { kind: K }> } = {
    crew: { kind: "crew", count: 2 },
    item: { kind: "item", item: "uncooked_ration", count: 4 },
    oxygen: { kind: "oxygen", count: 3 },
    fuel: { kind: "fuel", count: 7 },
    character: { kind: "character", character: "ian", count: 1 },
    project: { kind: "project", count: 2 },
  };
  const receives: { [K in ReceiveAsset["kind"]]: Extract<ReceiveAsset, { kind: K }> } = {
    item: { kind: "item", item: "fuel_capsule", count: 9 },
    project: { kind: "project", count: 1 },
    pilgred: { kind: "pilgred", count: 1 },
  };
  const tasks: { [K in PlanTask["type"]]: Extract<PlanTask, { type: K }> } = {
    research: { type: "research", research: "r" },
    project: { type: "project", project: "p" },
    repair_pilgred: { type: "repair_pilgred" },
    heal: { type: "heal", target: "p1" },
    comfort: { type: "comfort", target: "p2" },
    stt: { type: "stt", target: "p3" },
    fiery_speech: { type: "fiery_speech" },
    boring_speech: { type: "boring_speech" },
    bring: { type: "bring", itemType: "medikit" },
  };
  const slots: { [K in PlanSlot["kind"]]: Extract<PlanSlot, { kind: K }>[] } = {
    onCall: [{ kind: "onCall", holder: null }, { kind: "onCall", holder: "p1", reservedFor: "p1", outcome: "arrived" }],
    task: Object.values(tasks).map((task, i) => ({ kind: "task", task, holder: i % 2 ? "p1" : null, done: i % 3 === 0, ...(i === 1 ? { reservedFor: "p2", struck: "already_done" } : {}) }) as const),
  };
  const variants: [string, (raw: any) => unknown, readonly unknown[]][] = [
    ["Container", normalizeContainer, Object.values(containers)],
    ["Spot", normalizeSpot, Object.values(spots).flat()],
    ["HunterTarget", normalizeHunterTarget, Object.values(targets)],
    ["Report", normalizeReport, Object.values(reports)],
    ["GiveAsset", normalizeGiveAsset, Object.values(gives)],
    ["ReceiveAsset", normalizeReceiveAsset, Object.values(receives)],
    ["PlanTask", normalizePlanTask, Object.values(tasks)],
    ["PlanSlot", normalizePlanSlot, Object.values(slots).flat()],
    [
      "DocumentState",
      normalizeDocument,
      [
        { kind: "lost_analysis", rows: [{ character: "chun", negative: true }, { character: "chao", negative: false }] },
        { kind: "the_list", characters: ["chun", "chao"] },
        { kind: "the_list", characters: [] },
        { kind: "post_it", text: "Back in five" },
      ],
    ],
  ];

  for (const [type, normalize, samples] of variants) {
    it(`${type}: gives back every variant as it was`, () => {
      for (const sample of samples) expect(normalize(JSON.parse(JSON.stringify(sample)))).toStrictEqual(sample);
    });
  }

  it("a variant missing one of its fields throws with the type's name", () => {
    expect(() => normalizeSpot({ kind: "cell", x: 1 })).toThrow(new NormalizeError("Spot.y missing"));
    expect(() => normalizePlanSlot({ kind: "task", task: { type: "heal" }, holder: null, done: false })).toThrow(new NormalizeError("PlanTask.target missing"));
  });
});

describe("normalizeOverrides", () => {
  it("keeps the overrides and drops unknown keys", () => {
    const overrides: ConfigOverrides = {
      mushCount: 1,
      cycleHours: 2,
      setupId: "standard",
      preselection: { seats: 8, endsOn: { day: 1, cycle: 4 }, inactiveKickFrom: { day: 1, cycle: 2 }, mushCount: "auto", twoMushAbove: 8, minPlayers: 3 },
    };
    expect(normalizeOverrides({ ...overrides, retired: true } as ConfigOverrides)).toStrictEqual(overrides);
    expect(normalizeOverrides({})).toStrictEqual({});
  });
});

describe("added", () => {
  it("defaults only an undefined field", () => {
    expect(added({ a: undefined as number | null | undefined }, "a", 5)).toBe(5);
    expect(added({ a: null as number | null | undefined }, "a", 5)).toBeNull();
    expect(added({ a: 0 as number | null | undefined }, "a", 5)).toBe(0);
  });
});

it.each(["normalizeState.ts", "upgradeSteps.ts"])("%s never uses ??, which would replace a stored null", (file) => {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  expect(source.includes("??")).toBe(false);
});

describe("upgrade", () => {
  /** Steps that note their own version in the order they run, plus `upgradeTo999`, beyond this build. */
  const fakeSteps = (): { steps: UpgradeStep[]; ran: number[] } => {
    const ran: number[] = [];
    const step = (to: number): UpgradeStep => ({ to, run: (game) => { ran.push(to); game[`at${to}`] = true; } });
    return { steps: [step(STATE_VERSION - 2), step(STATE_VERSION - 1), step(STATE_VERSION), step(999)], ran };
  };

  it("runs the steps after the stored version up to this build's, in order, on the snapshot it is given", () => {
    const { steps, ran } = fakeSteps();
    const raw = { game: {} as Raw, overrides: {} };
    upgrade(raw, STATE_VERSION - 2, steps);
    expect(ran).toEqual([STATE_VERSION - 1, STATE_VERSION]);
    expect(raw.game).toEqual({ [`at${STATE_VERSION - 1}`]: true, [`at${STATE_VERSION}`]: true });
  });

  it("runs nothing for a snapshot at this build's version", () => {
    const { steps, ran } = fakeSteps();
    upgrade({ game: {}, overrides: {} }, STATE_VERSION, steps);
    expect(ran).toEqual([]);
  });

  it("refuses a snapshot from a newer build", () => {
    const { steps, ran } = fakeSteps();
    expect(() => upgrade({ game: {}, overrides: {} }, STATE_VERSION + 1, steps)).toThrow(TooNewError);
    expect(ran).toEqual([]);
  });

  it("lists the real steps in order, none beyond this build's version", () => {
    const tos = UPGRADE_STEPS.map((step) => step.to);
    expect(tos).toEqual([...tos].sort((a, b) => a - b));
    expect(new Set(tos).size).toBe(tos.length);
    expect(tos.every((to) => to <= STATE_VERSION)).toBe(true);
    expect(tos.every((to) => to > MIN_STATE_VERSION)).toBe(true);
    expect(MIN_STATE_VERSION).toBeLessThanOrEqual(STATE_VERSION);
  });

  it("upgradeTo116 converts stored project token pools to trailing contributor streaks and drops empty pools", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    raw.relay.projects = {
      PLASMA_SHIELD: { tokens: [{ by: "p0", base: 6, roll: 0.1 }, { by: "p1", base: 6, roll: 0.2 }, { by: "p1", base: 6, roll: 0.3 }] },
      EMPTY: { tokens: [] },
    };
    UPGRADE_STEPS.find((step) => step.to === 116)!.run(raw, overrides);
    expect(raw.relay.projects).toEqual({ PLASMA_SHIELD: { lastBy: "p1", streak: 2 } });
  });

  it("upgradeTo127 drops project streaks and keeps every project's exact progress (#830)", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    raw.projects = { PLASMA_SHIELD: 37 };
    raw.relay.projects = { PLASMA_SHIELD: { lastBy: "p1", streak: 2 } };
    upgrade({ game: raw, overrides }, 126);
    const loaded = normalizeGame(raw, overrides);
    expect(loaded.projects).toEqual({ PLASMA_SHIELD: 37 });
    expect(loaded.relay.projects).toEqual({});
  });

  it("upgradeTo117 drops the removed selfDisease cheat (#170) and keeps the others", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    raw.players[0].cheats = ["infiniteAp", "selfDisease"];
    upgrade({ game: raw, overrides }, 116);
    expect(normalizeGame(raw, overrides).players[0]!.cheats).toEqual(["infiniteAp"]);
  });

  it("upgradeTo118 drops the removed crazy_eye and daunting skills and keeps the others", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    raw.players[0].skills = ["gunman", "crazy_eye", "daunting"];
    raw.players[0].bookSkill = "crazy_eye";
    raw.players[1].bookSkill = "daunting";
    raw.players[2].bookSkill = "medic";
    upgrade({ game: raw, overrides }, 117);
    const normalized = normalizeGame(raw, overrides);
    expect(normalized.players[0]!.skills).toEqual(["gunman"]);
    expect(normalized.players[0]!.bookSkill).toBeUndefined();
    expect(normalized.players[1]!.bookSkill).toBeUndefined();
    expect(normalized.players[2]!.bookSkill).toBe("medic");
  });

  it("upgradeTo119 moves stored merchants into signals, active and waiting for Contact", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    delete raw.signals;
    const deals = [{ give: [{ kind: "fuel", count: 3 }], receive: [{ kind: "item", item: "oxy_capsule", count: 6 }] }];
    raw.merchants = {
      list: [
        { id: "merchant-4", kind: "transport", event: "HUMAN_VS_OXY", arrivedAt: 10, leavesAt: 14, deals },
        { id: "merchant-5", kind: "transport", event: "HUMAN_VS_FUEL", arrivedAt: 11, leavesAt: 15, deals: [] },
      ],
      nextId: 6,
    };
    upgrade({ game: raw, overrides }, 118);
    const normalized = normalizeGame(raw, overrides);
    expect("merchants" in normalized).toBe(false);
    expect(normalized.signals.nextId).toBe(3);
    expect(normalized.signals.list[0]).toEqual({
      id: "signal-1",
      kind: "merchant",
      arrivedAt: 10,
      endsAt: 14,
      status: "active",
      step: "hail",
      number: 1,
      feed: [],
      merchant: { kind: "transport", event: "HUMAN_VS_OXY", deals, hp: DEFAULT_CONFIG.merchants.kinds.transport.hp },
    });
    expect(normalized.signals.list[1]).toMatchObject({ id: "signal-2", number: 2, merchant: { event: "HUMAN_VS_FUEL", deals: [] } });
  });

  it("upgradeTo120 moves stored rebel calls into signals after the ones there: reached, lost or active", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    raw.cycle = 20;
    raw.signals = { list: [], nextId: 4 };
    raw.comms.rebels = [
      { base: "WOLF", calledAt: 1, expiresAt: 12, progress: 100 },
      { base: "SIRIUS", calledAt: 9, expiresAt: 18, progress: 30 },
      { base: "CENTAURI", calledAt: 17, expiresAt: 30, progress: 55 },
    ];
    upgrade({ game: raw, overrides }, 119);
    const normalized = normalizeGame(raw, overrides);
    expect("rebels" in normalized.comms).toBe(false);
    expect(normalized.signals.nextId).toBe(7);
    expect(normalized.signals.list.map((s) => [s.id, s.status])).toEqual([
      ["signal-4", "reached"],
      ["signal-5", "lost"],
      ["signal-6", "active"],
    ]);
    expect(normalized.signals.list[2]).toEqual({
      id: "signal-6",
      kind: "rebel",
      arrivedAt: 17,
      endsAt: 30,
      status: "active",
      step: "decoding",
      number: 1,
      feed: [],
      rebel: { base: "CENTAURI", progress: 55 },
    });
    expect(normalized.signals.list[1]!.feed).toEqual([{ from: "system", at: 18, key: "signals.lost", closes: true }]);
  });

  it("upgradeTo123 puts the crew aboard the docked Icarus back in the bay, boarded (#469), with the craft's floor", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    raw.players[0].room = "ICARUS_CRAFT";
    raw.items.push({ id: "item-test-craft", type: "cooked_ration", at: { kind: "room", id: "ICARUS_CRAFT" } });
    upgrade({ game: raw, overrides }, 122);
    const g = normalizeGame(raw, overrides);
    expect([g.players[0]!.room, g.players[0]!.boardedIcarus]).toEqual(["ICARUS", true]);
    expect(g.items.find((i) => i.id === "item-test-craft")!.at).toEqual({ kind: "room", id: "ICARUS" });
  });

  it("upgradeTo124 turns coupPending: true into \"commander\"", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    raw.players[0].coupPending = true;
    upgrade({ game: raw, overrides }, 123);
    const g = normalizeGame(raw, overrides);
    expect(g.players[0]!.coupPending).toBe("commander");
  });

  it("upgradeTo125 drops the Expeditions feature, its entries and their messages, and lists ended reports under their planet (#676)", () => {
    const { game, overrides } = fresh();
    const raw = stored(game);
    const p0 = raw.players[0].id;
    raw.sharedReports = [{ id: "sr-1", text: "we won", by: p0, day: 1, cycleOfDay: 4, report: "ex-1" }];
    raw.nextSharedReportId = 2;
    const msg = (id: number, channel: string) => ({ id, channel, seq: 0, from: p0, isBot: false, text: "hi", cycle: 1 });
    raw.chat.push(msg(900, "expeditions"), msg(901, "sr-1"), msg(902, "global"));
    raw.chatSeq = { expeditions: 1, "sr-1": 1, global: 1 };
    const mark = { from: p0, tasks: [0], checked: [0] };
    raw.chatMarks = { "sr-1:0": mark, "global:0": mark };
    raw.players[0].chatMentions = { "sr-1": [0], global: [0] };
    raw.players[0].unheard = { expeditions: [[0, 1]] };
    raw.expeditions = [
      { id: "ex-1", members: [p0], crew: [raw.players[0].character], planet: "Pila", events: [] },
      { id: "ex-2", members: [p0], crew: [raw.players[0].character], planet: "Zed", events: [] },
      { id: "ex-3", members: [p0], crew: [raw.players[0].character], planet: "Pila", events: [] },
    ];
    raw.sharedPlanets = [{ id: "sp-1", planet: "pl-1", name: "Pila", sectors: [null], text: "", by: null, day: 1, cycleOfDay: 1, stale: false }];
    // ex-3 is still away: not published yet.
    raw.expedition = { report: "ex-3", planet: "pl-1", sectors: [], nextAt: 0, carried: {}, sabotaged: false, sabotageNext: false, diverted: false, hp: {}, ship: null, found: { oxygen: 0, fuel: 0 } };
    upgrade({ game: raw, overrides }, 124);
    const g = normalizeGame(raw, overrides);
    expect(g).not.toHaveProperty("sharedReports");
    expect(g).not.toHaveProperty("nextSharedReportId");
    expect(g.chat.filter((m) => m.id >= 900).map((m) => m.channel)).toEqual(["global"]);
    expect(g.chatSeq).toEqual({ global: 1 });
    expect(Object.keys(g.chatMarks)).toEqual(["global:0"]);
    expect(g.players[0]!.chatMentions).toEqual({ global: [0] });
    expect(g.players[0]!.unheard).toEqual({});
    expect(g.sharedPlanets[0]!.reports).toEqual(["ex-1"]);
  });

  it("upgradeTo126 migrates *Until timers and diseaseTrackers into statusCycles and calmedDisorders", () => {
    const raw = stored(fresh().game) as Record<string, unknown>;
    raw.cycle = 5;
    const players = raw.players as Array<Record<string, unknown>>;
    const p0 = players[0]!;
    delete p0.statusCycles;
    p0.immuneUntil = 8; // 3 cycles left
    p0.comaUntil = 7; // 2 cycles left
    p0.treatDiseaseUntil = 5; // expired (<= cycle)
    p0.energizeUntil = 6; // 1 cycle left
    p0.perceptionUntil = 9; // 4 cycles left
    p0.diseaseTrackers = [
      { name: "cold_disease", duration: 6, resistance: 8, complete: false, forever: false },
      { name: "flu_disease", duration: 3, resistance: 8, complete: true, forever: false }, // complete -> dropped
      { name: "broken_nose_injury", duration: 99, resistance: 8, complete: false, forever: true }, // forever -> dropped
      { name: "depression_disorder", duration: 99, resistance: 8, complete: false, forever: true, disabledFor: 4 },
      { name: "immune", duration: 5, resistance: 8, complete: false, forever: false }, // takes Math.max(3, 5) = 5
    ];
    for (const p of players.slice(1)) {
      delete p.statusCycles;
      p.diseaseTrackers = [];
    }

    upgrade({ game: raw, overrides: {} }, 125);
    const g = normalizeGame(raw, {});
    expect(g.players[0]!.statusCycles).toEqual({
      immune: 5,
      coma: 2,
      energize: 1,
      perception: 4,
      cold_disease: 6,
    });
    expect(g.players[0]!.calmedDisorders).toEqual({ depression_disorder: 4 });
    expect(g.players[1]!.statusCycles).toEqual({});
    expect(g.players[1]!.calmedDisorders).toBeUndefined();
    for (const oldKey of ["diseaseTrackers", "immuneUntil", "comaUntil", "treatDiseaseUntil", "energizeUntil", "perceptionUntil"]) {
      expect(oldKey in (raw.players as Array<Record<string, unknown>>)[0]!).toBe(false);
    }
  });

  it("before 128: takes `startCycle` from the wake-up line and drops the line, keeping the rest of the log", () => {
    const kept = { id: 2, seq: 1, cycle: 6, key: "shipWide", visibleTo: "all" };
    const game: Record<string, unknown> = { log: [{ id: 1, seq: 0, cycle: 5, key: "crewWakes", visibleTo: "all" }, kept] };
    upgrade({ game, overrides: {} }, 127);
    expect(game).toEqual({ startCycle: 5, log: [kept] });
  });

  it("before 129: moves each stacking status's own field into `statusStacks`", () => {
    const raw = stored(fresh().game) as Record<string, unknown>;
    const [p0, p1, p2] = raw.players as Array<Record<string, unknown>>;
    for (const p of raw.players as Array<Record<string, unknown>>) delete p.statusStacks;
    Object.assign(p0!, { statuses: ["dirty", "cold_blooded"], coldBloodStacks: 3, independentStacks: 2, terribleVisions: 1 });
    Object.assign(p1!, { statuses: ["cold_blooded"] }); // from before its stacks were counted
    p2!.statuses = [];

    upgrade({ game: raw, overrides: {} }, 128);
    const [n0, n1, n2] = normalizeGame(raw, {}).players;
    expect(n0!.statusStacks).toEqual({ cold_blooded: 3, independent: 2, terrible_visions: 1 });
    expect(n0!.statuses).toEqual(["dirty"]);
    expect([n1!.statusStacks, n1!.statuses]).toEqual([{ cold_blooded: 1 }, []]);
    expect(n2!.statusStacks).toEqual({});
    for (const oldKey of ["coldBloodStacks", "independentStacks", "terribleVisions"]) expect(oldKey in p0!).toBe(false);
  });

  it("before 130: drops the setting that hid where players stand", () => {
    const overrides: Record<string, unknown> = { cycleHours: 2, sharedSpots: false };
    upgrade({ game: stored(fresh().game), overrides }, 129);
    expect(overrides).toEqual({ cycleHours: 2 });
  });

  it("before 132: forgets who started contaminated, keeps their contamination and gives no Clean extraction stacks", () => {
    const { game, overrides } = fresh();
    const raw = { ...stored(game), startingSpores: ["p1"], contamination: { p1: 1 } } as Record<string, unknown>;
    for (const p of raw.players as Array<Record<string, unknown>>) p.statusStacks = {};
    upgrade({ game: raw, overrides }, 131);
    const read = normalizeGame(raw, overrides);
    expect("startingSpores" in read).toBe(false);
    expect(read.contamination).toEqual({ p1: 1 });
    for (const p of read.players) expect(p.statusStacks).toEqual({});
  });
});

describe("normalizeFrame (#384)", () => {
  const frame = () => JSON.parse(JSON.stringify(fullViewFor(play(100, 5).state, null))) as FullView;
  /** A step at this build's version that moves the cycle and the Mush count, so its effect shows after normalizing. */
  const moving: UpgradeStep = {
    to: STATE_VERSION,
    run: (game, overrides) => {
      game.cycle = 99;
      overrides.mushCount = 1;
    },
  };

  it("runs the steps the frame still needs on a copy, then normalizes it with the overrides they left", () => {
    const raw = frame();
    const before = JSON.parse(JSON.stringify(raw)) as FullView;
    const read = normalizeFrame(raw, STATE_VERSION - 1, [moving]);
    expect(read.cycle).toBe(99);
    expect(read.config.mushCount).toBe(1);
    expect(raw).toEqual(before);
    expect({ ...read, cycle: raw.cycle, config: raw.config }).toEqual(normalizeFullView(raw));
  });

  it("only normalizes a frame at this build's version, and refuses one from a newer build", () => {
    const raw = frame();
    expect(normalizeFrame(raw, STATE_VERSION, [moving])).toEqual(normalizeFullView(raw));
    expect(() => normalizeFrame(raw, STATE_VERSION + 1)).toThrow(TooNewError);
  });
});

describe("hasQueues", () => {
  it("is false for a fresh game", () => {
    expect(hasQueues(stored(fresh().game))).toBe(false);
    expect(dropQueues(fresh().game)).toEqual({ ok: false, error: "nothing_queued" });
  });

  it("is true with an action under way or queued, and dropQueues then gives what normalizeGame gives (decision 2)", () => {
    const { game: base, overrides } = played();
    // Ensure at least one player has an active or queued action regardless of how the seeded random play lands.
    const game = structuredClone(base);
    if (!game.players.some((p) => p.current !== null || p.queue.length > 0)) {
      const p = game.players.find((x) => x.alive)!;
      p.current = { action: { type: "search" }, adjustment: { ap: 0, mp: 0 }, since: game.now, until: game.now + 1000 };
    }
    expect(game.players.some((p) => p.current !== null || p.queue.length > 0)).toBe(true);
    expect(hasQueues(stored(game))).toBe(true);
    const result = dropQueues(game);
    if (!result.ok) throw new Error(result.error);
    // The equivalence the server's record relies on.
    expect(stored(result.state)).toStrictEqual(stored(normalizeGame(stored(game), overrides)));
  });
});
