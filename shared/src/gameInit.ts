// Game init: creates a game (`createGame`) and its players (`newPlayer`), with what they and the ship start with. Pure,
// like rules.ts, which re-exports the public names; never import rules.ts or preselection.ts here (it would make an
// import cycle).

import { pairOf, rollLineup } from "./lineup.ts";
import type { CharacterId } from "./characters.ts";
import { newProjectDeck } from "./projects.ts";
import { breakStartDoors } from "./doors.ts";
import { initNpc, newNpcState } from "./npcs.ts";
import { catArrival } from "./schrodinger.ts";
import { newLostAnalysis, rollAtSelection } from "./lostAnalysis.ts";
import { newTheList, recordSelection } from "./theList.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { newItemId } from "./items.ts";
import { startCharges } from "./charges.ts";
import { grantDailyPoints } from "./modifiers.ts";
import { contaminateAtSelection } from "./infection.ts";
import { emptyResources } from "./resources.ts";
import { type HasRng, rollInt, rollWeighted, shuffle, streamFor } from "./rng.ts";
import { SHIP_ROOMS } from "./config.ts";
import { clone } from "./helpers.ts";
import { startLogSeen } from "./log.ts";
import { newBios } from "./bios.ts";
import { callNextRebel, newComms } from "./comms.ts";
import { newMinigameState } from "./minigames.ts";
import { startShip } from "./ship.ts";
import { newSignals } from "./signals.ts";
import { startHumansLeft } from "./humansLeft.ts";
import { newHunters, startHunters } from "./hunters.ts";
import { recordPublicMoment } from "./moments.ts";
import { newPatrolShips } from "./patrol.ts";
import { ambitiousGlory, assignTitles, initialTitleHistory, noLaunchKeys, noTitles } from "./titles.ts";
import { emptyGlory } from "./glory.ts";
import type {
  DeepReadonly,
  GameConfig,
  GameState,
  ItemState,
  PlayerId,
  PlayerState,
  RoomId,
  Role,
  Seat,
} from "./types.ts";
import { drawDrugs, stockMedlab } from "./drugs.ts";
import { drawFruits, drawHybrids } from "./fruits.ts";
import { updateMaxValues } from "./adjustStats.ts";

/**
 * `forcedRoles` (tests, and single player's human Mush): a forced Mush is picked before anyone else and a forced human
 * last, so the usual random draw still fills any remaining Mush places. `startCycle` is the cycle of day 1 the ship
 * launches in: cycles follow the UTC clock (#24), so a ship launched at 14:00 GMT starts on cycle 5.
 */
export function createGame(
  seats: readonly Seat[],
  config: GameConfig,
  seed: number,
  forcedRoles: Readonly<Record<PlayerId, Role>> = {},
  startCycle = 1,
  npcSeed?: number,
  lineup?: readonly CharacterId[],
): GameState {
  const { preselection } = config;
  if (!preselection && config.mushCount >= seats.length) throw new Error("mushCount must be less than seat count");
  if (!Number.isInteger(startCycle) || startCycle < 1 || startCycle > config.cyclesPerDay) throw new Error("startCycle must be a cycle of day 1");
  if (new Set(seats.map((s) => s.id)).size !== seats.length) throw new Error("duplicate seat ids");
  if (seats.some((s) => seats.some((o) => o.character === pairOf(config, s.character)))) throw new Error("both halves of an alternate pair seated");

  // In pre-selection nobody is Mush until `selectMush` (preselection.ts).
  const [shuffled, rng] = shuffle(seats, seed);
  const rank = (s: Seat) => (forcedRoles[s.id] === "mush" ? 0 : forcedRoles[s.id] === "human" ? 2 : 1);
  const mushCount = preselection ? 0 : config.mushCount;
  const isImmuneSeat = (s: Seat) => (config.characterModifiers[s.character] ?? []).includes("immunity");
  const eligible = shuffled.filter((s) => forcedRoles[s.id] === "mush" || !isImmuneSeat(s));
  const mushIds = new Set(eligible.sort((a, b) => rank(a) - rank(b)).slice(0, mushCount).map((s) => s.id));

  const players: PlayerState[] = seats.map((s) => newPlayer(s, config, startCycle, mushIds.has(s.id) ? "mush" : "human"));

  const startRng = { rng: streamFor(seed, "start-items") };
  const startBlueprints: string[] = [];
  const starts: Omit<ItemState, "id">[] = [
    ...resolveStartItems(config.startItems.filter((it) => !it.atSelection), config, startRng, startBlueprints),
    ...players.flatMap((p) => [...startInventory(config, p.id), ...catArrival(config, p.character, p.id)]),
  ];
  const items: ItemState[] = starts.map((it, i) => ({ id: `item-${i + 1}`, ...it }));

  const state: GameState = {
    config,
    rng,
    npcs: newNpcState(seed, npcSeed),
    lostAnalysis: newLostAnalysis(seed),
    theList: newTheList(seed),
    merchantRng: streamFor(seed, "merchants"),
    jukeboxSeed: streamFor(seed, "jukebox"),
    cycle: startCycle,
    startCycle,
    phase: "playing",
    preselection: preselection !== null,
    // A multiplayer ship gets the lineup its lobby drew and showed before anyone picked (lineup.ts); a game created
    // with its seats (single player, tests) rolls one that keeps them.
    lineup: lineup ? [...lineup] : rollLineup(config, streamFor(seed, "lineup"), seats.map((s) => s.character)),
    winner: null,
    ending: null,
    players,
    items,
    nextItemId: items.length + 1,
    hostiles: [],
    nextHostileId: 1,
    equipment: clone(config.equipment),
    dispensedOn: {},
    drugs: {},
    fruits: {},
    hybrids: {},
    drugDispenser: { list: [], used: false },
    log: [],
    nextLogId: 1,
    logSeq: {},
    chat: [],
    nextChatId: 1,
    chatSeq: {},
    chatOutbox: { sealed: [], dropped: [] },
    chatMarks: {},
    channels: [],
    nextChannelId: 1,
    plans: [],
    nextPlanId: 1,
    threads: [],
    nextThreadId: 1,
    bios: newBios(),
    biosFrozenOn: null,
    bonds: {},
    flirts: {},
    sharedOnDay: {},
    contamination: {},
    ship: startShip(config),
    sporesToday: 0,
    // In pre-selection the record starts when the Mush are chosen (mushLedger.ts).
    mushLedger: preselection ? [] : [{ day: 1, pulled: 0, used: 0, ap: 0, actions: {}, met: [] }],
    mushActions: { last: null, totals: {} },
    mushRooms: { actions: {}, entries: {} },
    startingSpores: [],
    mushTogether: 0,
    mushChat: preselection ? [] : [{ cycle: startCycle, sent: 0 }],
    missionIssuedToday: false,
    pheromodemUsedToday: false,
    neroxPrintDay: null,
    jokes: [],
    spikedOn: {},
    spikeCount: {},
    research: {},
    projects: {},
    projectDeck: newProjectDeck(seed),
    lostProjects: [],
    relay: { research: {}, projects: {} },
    pilgred: { progress: 0, pool: { tokens: [] } },
    planets: {},
    nextPlanetId: 1,
    sharedPlanets: [],
    nextSharedPlanetId: 1,
    sharedPlants: null,
    sharedPilgred: null,
    sharedProjects: null,
    announcement: null,
    minigame: newMinigameState(),
    expeditions: [],
    nextExpeditionId: 1,
    expedition: null,
    icarusLost: false,
    hunters: newHunters(),
    signals: newSignals(),
    turrets: {},
    incidentPoints: 0,
    plantDiseaseCycle: null,
    verminRoom: null,
    verminCycle: null,
    apSpentToday: 0,
    doors: {},
    fires: [],
    ceasefires: {},
    reports: [],
    pendingFires: [],
    fireBy: {},
    diseaseBy: {},
    hullLost: 0,
    naturalistSown: [],
    ambitiousTitles: [],
    trappedRooms: [],
    trapSetBy: {},
    fairyRings: [],
    deloggedRooms: [],
    gravityRestarting: false,
    eden: { computed: false },
    failureStreaks: {},
    patrolShips: newPatrolShips(config),
    space: [],
    navigation: { heading: config.navigation.startHeading, orbit: null, arriving: null, lastTurn: null },
    // Issued with Mush selection, whatever the role (owner, 2026-10-13 and 2026-10-20); in pre-selection, by `selectMush`.
    titles: preselection ? noTitles() : assignTitles(players),
    titleHistory: [],
    launchKeys: noLaunchKeys(),
    launched: null,
    comms: newComms(config, startBlueprints),
    shipStats: {},
    humansLeft: null,
    keyMoments: [],
    now: 0,
  };
  // Mark equipment that starts the game broken (`config.startBrokenEquipment`), silently without a NERON breakdown announcement.
  for (const equipment of Object.values(state.equipment).flat()) {
    if (config.startBrokenEquipment.includes(equipment.type)) equipment.broken = true;
  }
  breakStartDoors(state, streamFor(seed, "start-doors"));
  // Mush selection: the first rebel base calls now (owner, 2026-10-21); in pre-selection, `selectMush` does it.
  if (!preselection) {
    for (const p of state.players) if (p.role === "mush") p.convertedNotice = true; // their goal's pop-up, as `selectMush` gives
    contaminateAtSelection(state, { rng: streamFor(seed, "starting-contamination") });
    callNextRebel(state);
    rollAtSelection(state);
    recordSelection(state);
    startHumansLeft(state);
    recordPublicMoment(state, "mushChosen");
    spawnSelectionItems(state);
    state.titleHistory = initialTitleHistory(state.titles, state.cycle);
    ambitiousGlory(state);
  }
  // The opening hunter wave arrives with the ship, pre-selection or not (owner, 2026-11-28).
  startHunters(state);
  // Setup draws on streams of their own, so changing them doesn't move any roll on `state.rng`.
  state.drugs = drawDrugs({ rng: streamFor(seed, "drugs"), config });
  state.fruits = drawFruits({ rng: streamFor(seed, "fruits"), config });
  state.hybrids = drawHybrids({ rng: streamFor(seed, "grafts") }, config, state.fruits);
  stockMedlab(state, { rng: streamFor(seed, "medlab-stock") });
  for (const item of state.items) initNpc(state, item);
  grantCarePoints(state); // day 1 begins now
  // `newPlayer` stores the configured caps; fold in starting skills and modifiers (#267).
  for (const p of state.players) updateMaxValues(state, p);
  for (const p of state.players) startLogSeen(state, p);
  return state;
}

/** A seat's player as they wake up: at launch, or on joining a ship in pre-selection (`cycle` is the cycle they join in). */
export function newPlayer(s: Seat, config: DeepReadonly<GameConfig>, cycle: number, role: Role): PlayerState {
  return {
    ...s,
    mind: s.id,
    role,
    alpha: role === "mush",
    room: config.startRoom,
    ap: config.startAp,
    maxAp: config.maxAp,
    mp: config.startMp,
    maxMp: config.movement.mpCap,
    hp: config.startHp,
    maxHp: config.maxHp,
    morale: config.startMorale,
    maxMorale: config.maxMorale,
    sanity: config.sanity.start,
    satiety: 0,
    // Everyone starts at 0 satiety, so the empty-stomach count starts with the first cycle (only humans get hungry).
    satietyZeroSince: cycle,
    statuses: [],
    statusCycles: {},
    statusStacks: {},
    spores: 0,
    glory: emptyGlory(),
    stats: {},
    resources: emptyResources(),
    modifiers: [...(config.characterModifiers[s.character] ?? [])],
    skills: [...config.startSkills],
    mushSkills: [],
    alive: true,
    ready: false,
    current: null,
    queue: [],
    history: [],
    logSeen: 0,
    privateLogSeq: 0,
    cheats: [],
    cpuPriorityChangedToday: false,
  };
}

/** What a player carries when they wake up, not yet given ids. */
export function startInventory(config: DeepReadonly<GameConfig>, id: PlayerId): Omit<ItemState, "id">[] {
  return config.startInventory.map((type) => ({ type, at: { kind: "player", id }, ...(ITEM_TYPES[type]?.private && { privateTo: id }) }));
}

function resolveStartItems(
  entries: readonly GameConfig["startItems"][number][],
  config: DeepReadonly<GameConfig>,
  rng: HasRng,
  /** Receives each blueprint picked from a `buildsWeights` table (the weighted start draw). */
  weightedBlueprints: string[] = [],
): Omit<ItemState, "id">[] {
  const daedalusPool = SHIP_ROOMS.map((r) => r.id);
  const storagePool = config.snoop.rooms;
  const drawnBlueprints = new Set<string>();
  return entries.map((it): Omit<ItemState, "id"> => {
    const pool = "room" in it ? null : it.pool === "storage" ? storagePool : daedalusPool;
    const room = pool ? pool[rollInt(rng, pool.length)]! : (it as { room: RoomId }).room;
    const builds = it.buildsWeights
      ? (() => {
          const all = Object.entries(it.buildsWeights);
          const remaining = all.filter(([k]) => !drawnBlueprints.has(k));
          const choices = remaining.length > 0 ? remaining : all;
          return choices[rollWeighted(rng, choices.map(([, w]) => w))]![0];
        })()
      : it.builds;
    if (it.type === "blueprint" && builds !== undefined) drawnBlueprints.add(builds);
    if (it.type === "blueprint" && it.buildsWeights && builds !== undefined) weightedBlueprints.push(builds);
    const teaches = it.teachesWeights
      ? (() => {
          const choices = Object.entries(it.teachesWeights);
          return choices[rollWeighted(rng, choices.map(([, w]) => w))]![0];
        })()
      : it.teaches;
    return {
      type: it.type,
      at: { kind: "room", id: room },
      ...(builds !== undefined && { builds }),
      ...(teaches !== undefined && { teaches }),
      ...(it.plant && { plant: { ...it.plant } }),
      ...chargesFor(config, it.type),
    };
  });
}

/** Spawns `startItems` marked `atSelection` upon Mush selection (`selectMush`, or `createGame` without pre-selection). Mutates a state the caller already cloned. */
export function spawnSelectionItems(state: GameState): void {
  const entries = state.config.startItems.filter((it) => it.atSelection);
  if (entries.length === 0) return;
  // Named stream from `state.rng` so this once-per-game draw doesn't shift later `state.rng` rolls.
  const selectionRng = { rng: streamFor(state.rng, "selection-items") };
  for (const item of resolveStartItems(entries, state.config, selectionRng)) {
    const placed: ItemState = { id: newItemId(state), ...item };
    state.items.push(placed);
    initNpc(state, placed);
  }
}

function chargesFor(config: DeepReadonly<GameConfig>, type: ItemTypeId): { charges?: number } {
  const charges = startCharges(config, type);
  return charges === undefined ? {} : { charges };
}

/** Day-start skill points: every living player gains what their skills grant, up to each kind's cap (`grantDailyPoints`). Mutates a state the caller already cloned. */
export function grantCarePoints(state: GameState): void {
  for (const p of state.players) if (p.alive) grantDailyPoints(state, p);
}
