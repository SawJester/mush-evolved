// Pure game rules: no I/O, no clocks, no Math.random. All randomness goes
// through the seeded RNG stored in the state.
//
// The game loop (createGame, applyAction, cycle advancement) and viewFor, the
// only place hidden information is stripped. Action rules live in actions.ts,
// chat and private channels in chat.ts. Win conditions and voting are open
// decisions: do not add them without confirming the rules first.

import { gravityCycle } from "./gravity.ts";
import { pairOf, rollLineup } from "./lineup.ts";
import type { CharacterId } from "./characters.ts";
import { expirePlans, plansView, strikeSlots } from "./plans.ts";
import { bindPerformAction } from "./actions/summon.ts";
import { applyCheats, makeHuman, type Cheat, type RoleCheat } from "./cheats.ts";
import { ACTIONS, type ActionCost, actionItemType, actionVisibility, type ActionDef } from "./actions.ts";
import { ARACK_AROUND, AT_CAPACITY, BROKEN, COOLDOWN, CREW_LOCK, DIRTY, EXPLORED, ICARUS_LOST, IN_PRESELECTION, NO_DEBRIS, NO_SPACE, NO_SPACESUIT, PASIPHAE_INTACT, REACTOR_BROKEN, RING_TAPPED, SPORES_FULL, TRAVEL_UNDERWAY, TRAVELING } from "./actions/action.ts";
import { dragFromBed, getUp } from "./bed.ts";
import { ANTISOCIAL } from "./actions/bond.ts";
import { NOT_ALONE, NOT_BONDED, SHARED_TODAY } from "./actions/share.ts";
import { GERMAPHOBE } from "./actions/caress.ts";
import { DRUG_TAKEN, FULL_BELLY } from "./actions/consume.ts";
import { IMMUNE } from "./actions/remove_spore.ts";
import { FEW_FRAGMENTS } from "./actions/compute_eden.ts";
import { LIST_PRINTED, MUSH_NOT_SELECTED } from "./actions/print_list.ts";
import { LISTENED_TODAY, NOT_YOUR_SONG } from "./actions/listen_jukebox.ts";
import { NO_OUTPUT_TUBE } from "./actions/tube_transfer.ts";
import { isNimble } from "./actions/nimble.ts";
import { isNinja } from "./actions/ninja.ts";
import { researchNeedsView } from "./actions/research.ts";
import { equipmentHere, JUKEBOX_EQUIPMENT } from "./equipment.ts";
import { songAt } from "./jukebox.ts";
import { jellyCycle, leakOxygen } from "./breakage.ts";
import { neronDestroyFood, spoilFood } from "./spoilage.ts";
import { newProjectDeck } from "./projects.ts";
import { breakStartDoors, doorsOf } from "./doors.ts";
import { fireCycle, ignitePending, isGardenProtected, isOnFire } from "./fire.ts";
import { rabiesBite } from "./rabiesBite.ts";
import { alertsFor, alertsInRoom, brokenDoors, doorsDetected, doorTouches, fireReported } from "./reports.ts";
import { incidentsCycle } from "./incidents.ts";
import { initNpc, newNpcState, npcCycle } from "./npcs.ts";
import { boardingCycle, hostileCycle, hostilesHere } from "./hostiles.ts";
import { catArrival } from "./schrodinger.ts";
import { CHEAT_ROOM } from "./cheatRoom.ts";
import { teleport, teleportBlocked } from "./kube.ts";
import { newLostAnalysis, rollAtSelection } from "./lostAnalysis.ts";
import { newTheList, recordSelection } from "./theList.ts";
import { hopelessAtCycleEnd, hopelessCycle } from "./morale.ts";
import { relayView } from "./relayView.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { carriesITrackie, itemsIn, newItemId, visibleItemsIn } from "./items.ts";
import { rechargeGuns, rechargeMicrowaves, rechargeScooters, startCharges } from "./charges.ts";
import { actionDone, actionFailed, addPoints, apRefill, capBreakdown, mpGain, carePointsGain, channelLimit, computerPointsGain, cookPointsGain, shootPointsGain, cycleChanged, designerPointsGain, engineerPointsGain, gardenPointsGain, dailyMoraleLoss, inventorySlots, movementRules, pilgredPointsGain, satietyLoss, withItemsFrozen } from "./modifiers.ts";
import { contaminateAtSelection, contaminationSeenBy, convert } from "./infection.ts";
import { curseStatusesSeenBy, isComatose, isHungry, publicStatusesOf, statusesOf } from "./statuses.ts";
import { isCurseId, withoutCurses } from "./curses.ts";
import { coupCycle } from "./coup.ts";
import { inactivityCycle, isInactive, markSeen } from "./inactivity.ts";
import { emptyResources } from "./resources.ts";
import { recordStat } from "./stats.ts";
import { hasSkill } from "./skills.ts";
import { independentSucceeded } from "./modifiers/skills/unconcerned.ts";
import { soil } from "./dirt.ts";
import { type HasRng, rollFloat, rollInt, rollWeighted, shuffle, streamFor } from "./rng.ts";
import { SHIP_ROOMS } from "./config.ts";
import { channelsFull, chatChannels, chatMarkKey, chatPageOf, heardBy, markedText, readChannels } from "./chat.ts";
import { mentionsView } from "./mentions.ts";
import { activeHack, inReadableBounds, readableCount, readableFrom, type ReadableBounds } from "./radioPiracy.ts";
import { moderateName } from "./moderation.ts";
import { clone, cloneState, dayOf, fail, findPlayer, type ActionResult } from "./helpers.ts";

export { dayOf };
import { damage, healDaily, hasMushDied } from "./death.ts";
import { activitySeen, endDefacing, inReaderWindow, logPrivate, logWindowOf, privateLogWindow, moveLineFor, pruneLog, seesLine, startLogSeen, withLogActor, withNimbleActor, withNinjaActor } from "./log.ts";
import { recordAction } from "./history.ts";
import { ringMycoAlarms } from "./mycoalarm.ts";
import { isRoomTrapped, triggerRoomTrap, willTriggerRoomTrap } from "./traps.ts";
import { fairyRingIn } from "./fairyRings.ts";
import { planetsOf } from "./planets.ts";
import { canSharePlanets } from "./sharedPlanets.ts";
import { canSharePlants, sharedPlantsView } from "./sharedPlants.ts";
import { canSharePilgred, sharedPilgredView } from "./sharedPilgred.ts";
import { canShareProjects, sharedProjectsView } from "./sharedProjects.ts";
import { canShareTrades, copySharedTrade } from "./sharedTrades.ts";
import { announceFrom } from "./announcement.ts";
import { arriveShip, orbitName, orbitPicture } from "./navigation.ts";
import { commandTerminalsHere, isPilgredRepaired } from "./pilgred.ts";
import { biosTerminalsHere, canWorkResearch, newBios } from "./bios.ts";
import { callNextRebel, commsCycle, commsTerminalView, comTerminalsHere, newComms, rebelStatuses } from "./comms.ts";
import { botanyCycle, botanyDay } from "./botany.ts";
import { itemView, seesShield } from "./itemView.ts";
import { burnOxygen, rollOxygenSaved, shipView, startShip } from "./ship.ts";
import { merchantsCycle, merchantsInSpace } from "./merchants.ts";
import { newSignals, signalName } from "./signals.ts";
import { allTurrets, huntersCycle, newHunters, startHunters, turretCharges, turretsHere } from "./hunters.ts";
import { expeditionReturnAt, knockOffIcarus, lostPlayers, maxCrew, nextSectorFor, onExpedition, withCrew } from "./expeditions.ts";
import { ICARUS_EQUIPMENT } from "./actions/icarus_takeoff.ts";
import { canScavenge, CHRONIC_VERTIGO, interfaceId, isLostPlace, newPatrolShips, offShip, PATROL_INTERFACE, PATROL_SHIPS, shipAboard } from "./patrol.ts";
import { kickInactive, preselectionCycle } from "./preselection.ts";
import { sanityCycle } from "./sanity.ts";
import { neronParticipationCycle } from "./projectEffects.ts";
import { TITLE_IDS, ambitiousGlory, assignTitles, successionLine, noLaunchKeys, noTitles } from "./titles.ts";
import { endGame, winnerOnArrival } from "./victory.ts";
import { emptyGlory, grantGlory } from "./glory.ts";
import type {
  Action,
  Equipment,
  EquipmentView,
  DeepReadonly,
  GameConfig,
  GameState,
  ItemState,
  ActionOption,
  PlayerId,
  PlayerState,
  PlayerView,
  SeqRange,
  SeatView,
  ChannelId,
  ChatLine,
  ChatMessage,
  ExpeditionReport,
  ExpeditionReportView,
  RoomId,
  Role,
  Seat,
} from "./types.ts";
import { drawDrugs, drugEffectsSeenBy, hasDrugDispenser, resetDrugDispenser, stockMedlab } from "./drugs.ts";
import { drawFruits, drawHybrids, fruitEffectsSeenBy } from "./fruits.ts";
import { changeAP, changeMP, gainMorale, updateMaxValues } from "./adjustStats.ts";
import { retellableJokes } from "./jokes.ts";
import { diseaseTrackerCycleChange } from "./diseases.ts";

export type { ActionResult };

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
  const starts: Omit<ItemState, "id">[] = [
    ...resolveStartItems(config.startItems.filter((it) => !it.atSelection), config, startRng),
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
    log: [{ id: 1, seq: 0, cycle: startCycle, key: "crewWakes", visibleTo: "all" }],
    nextLogId: 2,
    logSeq: { ship: 1 },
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
    bonds: {},
    flirts: {},
    sharedOnDay: {},
    contamination: {},
    ship: startShip(config),
    sporesToday: 0,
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
    launchKeys: noLaunchKeys(),
    launched: null,
    comms: newComms(config),
    shipStats: {},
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
    spawnSelectionItems(state);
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
    diseaseTrackers: [],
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

export function legalActions(state: GameState, playerId: PlayerId): Action[] {
  const p = findPlayer(state, playerId);
  if (!p || !canAct(state, p)) return [];
  const defs: ActionDef<Action>[] = isComatose(state, p) ? [ACTIONS.ready] : (Object.values(ACTIONS) as ActionDef<Action>[]);
  return withItemsFrozen(() => defs.flatMap((def) => def.candidates(state, p).filter((a) => def.check(state, p, a) === null)));
}

const UNAFFORDABLE_REASONS = new Set<string>([
  "cant_afford",
  NO_SPACE,
  COOLDOWN,
  AT_CAPACITY,
  SPORES_FULL,
  RING_TAPPED,
  DIRTY,
  NO_DEBRIS,
  PASIPHAE_INTACT,
  REACTOR_BROKEN,
  ARACK_AROUND,
  // Owner, 2026-11-22: Take off, the Icarus launch and Land on planet show disabled for a grounded player (patrol.ts, `groundedBy`).
  CHRONIC_VERTIGO,
  TRAVEL_UNDERWAY,
]);

/** Board the Icarus and Take off show disabled on a fully explored planet or a lost Icarus (owner, 2026-11-19), not hidden. */
const ICARUS_ACTIONS = new Set<Action["type"]>(["board_icarus", "icarus_takeoff"]);

const isUnaffordableReason = (action: Action, refused: string | null): refused is string =>
  refused !== null &&
  (UNAFFORDABLE_REASONS.has(refused) ||
    ((action.type === "hack" || action.type === "take_oxygen") && refused === IN_PRESELECTION) ||
    (action.type === "bond" && refused === ANTISOCIAL) ||
    (action.type === "stt" && refused === NOT_BONDED) ||
    ((action.type === "stt" || action.type === "dtt") && (refused === SHARED_TODAY || refused === NOT_ALONE)) ||
    (action.type === "listen_jukebox" && (refused === NOT_YOUR_SONG || refused === LISTENED_TODAY)) ||
    (action.type === "caress" && refused === GERMAPHOBE) ||
    (action.type === "consume" && (refused === FULL_BELLY || refused === DRUG_TAKEN)) ||
    (action.type === "remove_spore" && refused === IMMUNE) ||
    (action.type === "compute_eden" && refused === FEW_FRAGMENTS) ||
    (ICARUS_ACTIONS.has(action.type) && (refused === EXPLORED || refused === ICARUS_LOST)) ||
    // Take off shows disabled under the crew lock, the patrol one while the ship travels, the Icarus one without a spacesuit (owner, 2026-12-05).
    ((action.type === "takeoff" || action.type === "icarus_takeoff") && refused === CREW_LOCK) ||
    (action.type === "takeoff" && refused === TRAVELING) ||
    (action.type === "icarus_takeoff" && refused === NO_SPACESUIT) ||
    (action.type === "print_list" && (refused === MUSH_NOT_SELECTED || refused === LIST_PRINTED || refused === BROKEN)) ||
    (action.type === "summon" && refused === "not_in_plan_room") ||
    (action.type === "tube_transfer" && refused === NO_OUTPUT_TUBE));

/** The player as they know themselves: without their curses, which only their odds would otherwise show. */
const unaware = (p: PlayerState): PlayerState => (p.modifiers.some(isCurseId) ? { ...p, modifiers: withoutCurses(p.modifiers) } : p);

function actionOption(state: GameState, p: PlayerState, def: ActionDef<Action>, a: Action, lacks: ActionOption["lacks"]): ActionOption {
  return {
    action: a,
    cost: def.cost(state, p, a),
    chance: def.chance(state, p, a),
    // Shown as if uncursed: the odds would give your own curse away (curses.ts).
    dirt: def.dirtChanceMods(state, unaware(p), a),
    injury: def.injuryChanceMods(state, unaware(p), a),
    tags: [...def.tagsFor(state, a)],
    lacks,
  };
}

function unaffordableOption(state: GameState, p: PlayerState, def: ActionDef<Action>, a: Action, refused: string): ActionOption {
  const option = actionOption(state, p, def, a, []);
  const { cost } = option;
  option.lacks = [
    ...(refused === IN_PRESELECTION ? (["preselection"] as const) : []),
    ...(refused === NO_DEBRIS ? (["debris"] as const) : []),
    ...(refused === PASIPHAE_INTACT ? (["pasiphae"] as const) : []),
    ...(refused === REACTOR_BROKEN ? (["reactor"] as const) : []),
    ...(refused === ARACK_AROUND ? (["arack"] as const) : []),
    ...(refused === EXPLORED ? (["explored"] as const) : []),
    ...(refused === ICARUS_LOST ? (["icarusLost"] as const) : []),
    ...(refused === CHRONIC_VERTIGO ? (["vertigo"] as const) : []),
    ...(refused === CREW_LOCK ? (["crewLock"] as const) : []),
    ...(refused === TRAVELING ? (["traveling"] as const) : []),
    ...(refused === NO_SPACESUIT ? (["spacesuit"] as const) : []),
    ...(refused === MUSH_NOT_SELECTED ? (["mushNotSelected"] as const) : []),
    ...(refused === LIST_PRINTED ? (["listPrinted"] as const) : []),
    ...(refused === BROKEN ? (["broken"] as const) : []),
    ...(refused === ANTISOCIAL ? (["antisocial"] as const) : []),
    ...(refused === NOT_BONDED ? (["notBonded"] as const) : []),
    ...(refused === SHARED_TODAY ? (["sharedToday"] as const) : []),
    ...(refused === NOT_ALONE ? (["notAlone"] as const) : []),
    ...(refused === GERMAPHOBE ? (["germaphobe"] as const) : []),
    ...(refused === FULL_BELLY ? (["fullBelly"] as const) : []),
    ...(refused === DRUG_TAKEN ? (["drugTaken"] as const) : []),
    ...(refused === IMMUNE ? (["immune"] as const) : []),
    ...(refused === NOT_YOUR_SONG ? (["notYourSong"] as const) : []),
    ...(refused === LISTENED_TODAY ? (["listenedToday"] as const) : []),
    ...(refused === FEW_FRAGMENTS ? (["fragments"] as const) : []),
    ...(refused === TRAVEL_UNDERWAY ? (["travelUnderway"] as const) : []),
    ...(refused === "not_in_plan_room" ? (["notInPlanRoom"] as const) : []),
    ...(refused === DIRTY ? (["clean"] as const) : []),
    ...(refused === NO_SPACE ? (["space"] as const) : []),
    ...(refused === COOLDOWN ? (["cooldown"] as const) : []),
    ...(refused === AT_CAPACITY ? (["capacity"] as const) : []),
    ...(refused === SPORES_FULL ? (["sporesFull"] as const) : []),
    ...(refused === RING_TAPPED ? (["ringTapped"] as const) : []),
    ...(refused === NO_OUTPUT_TUBE ? (["noOutputTube"] as const) : []),
    ...(p.ap < cost.ap ? (["ap"] as const) : []),
    ...(p.mp < cost.mp ? (["mp"] as const) : []),
  ];
  if (refused === COOLDOWN) option.cooldown = def.cooldownLeft(state, p, a);
  return option;
}

/**
 * Actions that fail only on cost (`cant_afford`), on room in the inventory (`NO_SPACE`), on a cooldown (`COOLDOWN`), on a shared limit (`AT_CAPACITY`), on being dirty (`DIRTY`) or, for Collect scrap, on no debris (`NO_DEBRIS`) or the Pasiphae still existing (`PASIPHAE_INTACT`), or for Travel and turns on a broken reactor (`REACTOR_BROKEN`), or for Travel and Leave orbit on an Arack around (`ARACK_AROUND`), or for Print THE List before selection, after the print or on a broken tabulator, with the cost and what falls
 * short. For showing them disabled.
 * Moves are left out: an unaffordable move has no cost to report, and doors aren't action buttons.
 */
export function unaffordableActions(state: GameState, playerId: PlayerId): ActionOption[] {
  const p = findPlayer(state, playerId);
  if (!p || !canAct(state, p) || isComatose(state, p)) return [];
  return Object.values(ACTIONS).flatMap((def: ActionDef<Action>) =>
    def.candidates(state, p).flatMap((a): ActionOption[] => {
      if (a.type === "move") return [];
      const refused = def.check(state, p, a);
      return isUnaffordableReason(a, refused) ? [unaffordableOption(state, p, def, a, refused)] : [];
    }),
  );
}

/** Both legal and unaffordable action options in a single pass over `ACTIONS`, keeping legal options before unaffordable ones. */
function viewActionOptions(state: GameState, p: PlayerState): ActionOption[] {
  if (!canAct(state, p)) return [];
  const legal: ActionOption[] = [];
  const unaffordable: ActionOption[] = [];
  const defs: ActionDef<Action>[] = isComatose(state, p) ? [ACTIONS.ready] : (Object.values(ACTIONS) as ActionDef<Action>[]);
  for (const def of defs) {
    for (const a of def.candidates(state, p)) {
      const refused = def.check(state, p, a);
      if (refused === null) {
        legal.push(actionOption(state, p, def, a, []));
      } else if (a.type !== "move" && isUnaffordableReason(a, refused)) {
        unaffordable.push(unaffordableOption(state, p, def, a, refused));
      }
    }
  }
  return [...legal, ...unaffordable];
}

/**
 * The AP an action adds to the crew's day (`apSpentToday`, #241): its AP price, or for one paid with a skill point, the
 * AP it would have cost without one (owner, 2026-11-22, the wiki's rule; eMush counts only real AP).
 */
function apCounted(state: Readonly<GameState>, actor: Readonly<PlayerState>, def: ActionDef<Action>, action: Action, cost: ActionCost): number {
  if (!cost.paidBy) return Math.round(cost.ap);
  const unpaid = { ...actor, resources: { ...actor.resources, [cost.paidBy]: 0 } };
  return Math.round(def.cost(state, unpaid, action).ap);
}

/** Does an action at once, skipping the queue and its timing (queue.ts is how players act; this is its last step). */
export function applyAction(state: GameState, playerId: PlayerId, action: Action): ActionResult {
  const p = findPlayer(state, playerId);
  if (!p || !canAct(state, p) || (isComatose(state, p) && action.type !== "ready")) return { ok: false, error: "illegal_action" };
  const next = cloneState(state);
  if (performAction(next, findPlayer(next, playerId)!, action)) return { ok: true, state: next };
  return { ok: false, error: "illegal_action" };
}

/**
 * Checks an action against the state as it is now, then pays for it, rolls its odds, and applies it. False (and
 * nothing changed) if it isn't legal. Being ready doesn't stop it: an action queued before End cycle still happens
 * (owner, 2026-10-17). Mutates a state the caller already cloned.
 */
export function performAction(next: GameState, actor: PlayerState, action: Action): boolean {
  const def: ActionDef<Action> | undefined = ACTIONS[action.type];
  if (!actor.alive || next.phase !== "playing" || (isComatose(next, actor) && action.type !== "ready") || !def || def.check(next, actor, action) !== null) return false;
  const cost = def.cost(next, actor, action);
  // Odds are read before the cost is paid, as the button showed them.
  const chance = def.chance(next, actor, action);
  const dirtyChance = def.dirtChanceMods(next, actor, action);
  const injuryChance = def.injuryChanceMods(next, actor, action);
  if (def.timed && action.type !== "lie_down") getUp(actor);
  next.apSpentToday += apCounted(next, actor, def, action, cost);
  const moveMp = action.type === "move" ? movementRules(next, actor).mpPerMove : cost.mp;
  actor.ap -= cost.ap;
  actor.mp -= cost.mp;
  if (cost.paidBy) actor.resources[cost.paidBy] -= 1;
  recordStat(next, actor, "ap_spent", cost.ap);
  recordStat(next, actor, "mp_spent", moveMp);
  if (action.type !== "ready" && action.type !== "access") recordStat(next, actor, "actions_performed");
  const room = actor.room;
  // Checked before `run()` so actions like `take` still see the item was on the room's shelf/floor (#473).
  const triggersTrap = willTriggerRoomTrap(next, actor, action);
  const run = () => {
    if (chance < 1) {
      const succeeded = rollFloat(next) < chance;
      def.recordOutcome(next, actor, succeeded);
      // Independent's stacks are used up by a success at odds, never by a failure or a sure action (owner, 2026-12-11).
      if (succeeded) independentSucceeded(actor);
      if (succeeded) def.apply(next, actor, action, cost);
      else {
        recordStat(next, actor, "actions_failed");
        def.fail(next, actor, action);
        actionFailed(next, actor, cost.ap);
      }
    } else {
      def.recordOutcome(next, actor, true);
      def.apply(next, actor, action, cost);
    }
  };
  withLogActor(actor.id, () => withNinjaActor(isNinja(actor) ? actor.id : null, () => withNimbleActor(isNimble(actor) ? actor.id : null, run)));
  if (triggersTrap && actor.alive) triggerRoomTrap(next, actor, room);
  knockOffTarget(next, def, action, actor, room);
  // After apply, so an action that reveals your own history (Chitchat) doesn't show itself.
  if (def.recorded) recordAction(next, actor, action.type);
  if (dirtyChance > 0) {
    if (rollFloat(next) < dirtyChance && !actor.statuses.includes("dirty")) soil(next, actor);
  }
  if (injuryChance > 0) {
    if (rollFloat(next) < injuryChance) {
      if (itemsIn(next, { kind: "player", id: actor.id }).some((i) => i.type === "protection_gloves")){
        logPrivate(next, actor.id, "glovesBlockedInjury", { name: actor.character });
      }
      else{
      logPrivate(next, actor.id, "randomInjury", { name: actor.character });
      damage(next, actor, 2, "injury");
      def.onInjury(next, actor, action);
      }
    }
  }
  // After the action's own log lines; rings on a failure too (owner, 2026-10-18).
  if (def.tags.includes("spore")) ringMycoAlarms(next, room);
  // After the action and its dirt and injury rolls (Open Air Brain kills here).
  if (actor.alive) actionDone(next, actor);
  // A research, project or PILGRED this finished strikes out its task slots (plans.ts).
  strikeSlots(next);
  applyCheats(next, actor);
  if (cycleEndsByReady(next)) advanceCycle(next);
  return true;
}

/**
 * End cycle waits on bots only (owner, 2026-11-22): the cycle ends once a living human is ready and every living bot
 * is, whether or not the other humans are. With no living human, once every living bot is ready.
 */
export function cycleEndsByReady(state: Readonly<GameState>): boolean {
  const living = state.players.filter((p) => p.alive);
  return living.every((p) => !p.isBot || p.ready) && (living.some((p) => !p.isBot && p.ready) || living.every((p) => p.isBot));
}

/**
 * An aggressive action the room sees (public) puts a targeted victim off the docked Icarus (owner, 2026-11-21, #469)
 * and drags them out of bed (owner, 2026-11-29), whether it succeeded or not. An area attack (grenade) also drags every
 * other lying person in the room out of bed. Covert and private aggressive actions don't: the victim leaving the Icarus
 * or bed would give them away.
 */
function knockOffTarget(next: GameState, def: ActionDef<Action>, action: Action, actor: Readonly<PlayerState>, room: string): void {
  if (def.visibility !== "public" || !def.tagsFor(next, action).includes("aggressive")) return;
  const target = (action as { target?: unknown }).target;
  if (typeof target === "string") {
    const victim = next.players.find((p) => p.id === target);
    if (!victim) return;
    if (victim.boardedIcarus) knockOffIcarus(next, victim);
    dragFromBed(next, victim);
    return;
  }
  if (action.type === "attack") {
    for (const victim of next.players) {
      if (victim.id !== actor.id && victim.room === room) dragFromBed(next, victim);
    }
  }
}

// The summons walk performs live moves through performAction (actions/summon.ts can't import it: an import cycle).
bindPerformAction(performAction);

/**
 * Switches a development cheat on or off for a player and tops up the stat at once. The server decides whether
 * cheats are allowed at all; the rules only apply them.
 */
export function setCheat(state: GameState, playerId: PlayerId, cheat: Cheat, on: boolean): ActionResult {
  if (state.phase !== "playing") return fail("game_over");
  if (!findPlayer(state, playerId)) return fail("unknown_player");
  const next = cloneState(state);
  const p = findPlayer(next, playerId)!;
  p.cheats = p.cheats.filter((c) => c !== cheat);
  if (on) p.cheats.push(cheat);
  applyCheats(next, p);
  return { ok: true, state: next };
}

/** Switches a player's role at once (development cheat). Like setCheat, the server gates it. */
export function setRoleCheat(state: GameState, playerId: PlayerId, role: RoleCheat): ActionResult {
  if (state.phase !== "playing") return fail("game_over");
  if (!findPlayer(state, playerId)) return fail("unknown_player");
  const next = cloneState(state);
  const p = findPlayer(next, playerId)!;
  if (role === "mush" && p.role === "human") convert(next, p);
  else if (role === "human") makeHuman(p, next.cycle);
  updateMaxValues(next, p); // a role change changes which diseases the cap folds count (#267)
  applyCheats(next, p);
  return { ok: true, state: next };
}

/**
 * Takes the player to the cheat room (#170, development cheat, gated by the server like setCheat). Not a move: no door,
 * no cost, no log line, so the room they leave sees them vanish in place. Out of bed first; refused while pushing or
 * being pushed (that would need a push to end, which logs), and from off the ship. Mutates nothing it was given.
 */
export function cheatRoomCheat(state: GameState, playerId: PlayerId): ActionResult {
  const p = findPlayer(state, playerId);
  if (!p) return fail("unknown_player");
  if (state.phase !== "playing") return fail("game_over");
  if (!state.config.cheatRoom) return fail("no_cheat_room");
  if (!p.alive) return fail("dead");
  if (p.room === CHEAT_ROOM) return fail("already_there");
  if (offShip(p.room) || onExpedition(state, p)) return fail("off_ship");
  const blocked = teleportBlocked(state, p);
  if (blocked) return fail(blocked);
  const next = cloneState(state);
  teleport(next, findPlayer(next, playerId)!, CHEAT_ROOM);
  return { ok: true, state: next };
}

/**
 * The server's clock passed a cycle boundary (00:00, 03:00, … GMT) at server time `at`: the cycle ends for everyone,
 * ready or not. Without `at` (tests) the inactivity check is skipped. `seen` are the bodies connected as it ends: they
 * were there for all of it, so they are marked seen at `at` first (#607).
 */
export function newCycle(state: GameState, at?: number, seen?: readonly PlayerId[], doubled?: readonly PlayerId[]): ActionResult {
  if (state.phase !== "playing") return fail("game_over");
  const next = cloneState(state);
  // Only forward: someone who connected after the boundary (a cycle retried after a failure) keeps that later time.
  if (seen !== undefined && at !== undefined) {
    markSeen(next, seen.filter((id) => (findPlayer(next, id)?.lastSeenAt ?? -Infinity) < at), at);
  }
  advanceCycle(next, at, doubled);
  return { ok: true, state: next };
}

function chargesFor(config: DeepReadonly<GameConfig>, type: ItemTypeId): { charges?: number } {
  const charges = startCharges(config, type);
  return charges === undefined ? {} : { charges };
}

/**
 * Mutates a state that the caller already cloned. `at` is the clock cycle's server time; a cycle ended by everyone
 * being ready (single player) has none, and no inactivity check: whoever ended it was there. `doubled`: the seats with
 * two tickets if this cycle picks the Mush (`selectMush`).
 */
function advanceCycle(state: GameState, at?: number, doubled?: readonly PlayerId[]): void {
  // Intergalactic travel under way (#480, owner 2026-11-22): the game ends at the cycle change with no processing at all.
  if (state.launched !== null) {
    const winner = state.launched.destination === "eden" ? "humans" : winnerOnArrival(state);
    endGame(state, winner, state.launched.destination);
    return;
  }
  // The ending cycle's Hopeless humans; those still Hopeless once the cycle change is done die at its end (morale.ts).
  let hopeless = hopelessAtCycleEnd(state);
  state.cycle += 1;
  endDefacing(state);
  pruneLog(state);
  // Inactive players in a bed are forced to get up on cycle change (owner, 2026-11-28).
  for (const p of state.players) {
    if (p.alive && isInactive(p) && (p.lyingIn !== undefined || p.modifiers.includes("lying_down"))) getUp(p);
  }
  for (const p of state.players) {
    if (p.alive) {
      recordStat(state, p, "cycles_survived");
      if (p.lyingIn !== undefined || p.modifiers.includes("lying_down")) recordStat(state, p, "cycles_slept");
    }
    changeAP(state, p, apRefill(state, p));
    changeMP(state, p, mpGain(state, p));
    p.ready = false;
  }
  if (at !== undefined) {
    inactivityCycle(state, at);
    if (state.phase !== "playing") return;
    // Pre-selection frees seats held by players gone a whole cycle (#714); only clock cycles, so never single player.
    kickInactive(state);
  }
  // +1 glory to every active living player, whatever the role (owner, 2026-11-28, #543); inactive players get none.
  for (const p of state.players) if (p.alive && !isInactive(p)) grantGlory(state, "CYCLE_HUMAN", p.id);
  coupCycle(state);
  for (const [room, left] of Object.entries(state.ceasefires)) {
    if (left <= 1) delete state.ceasefires[room];
    else state.ceasefires[room] = left - 1;
  }
  diseaseTrackerCycleChange(state);
  cycleChanged(state, { rabiesBite });
  // Disorders from witnessing or dealing a human's death since the last cycle change, or from low morale (sanity.ts).
  sanityCycle(state);
  // A repaired Gravity Simulator is back, before incidents, so this cycle change's tremors have gravity.
  gravityCycle(state);
  const oxygenSaved = rollOxygenSaved(state);
  burnOxygen(state, oxygenSaved);
  commsCycle(state);
  botanyCycle(state);
  rechargeScooters(state);
  rechargeGuns(state);
  // Gains above (a Shrink by your bed) end Hopeless before the day's loss could put it back (owner, 2026-12-06).
  hopeless = hopeless.filter((id) => findPlayer(state, id)?.morale === 0);
  const { cyclesPerDay } = state.config;
  const newDay = (state.cycle - 1) % cyclesPerDay === 0;
  if (state.config.drugDispenser.resetCycles.includes(((state.cycle - 1) % cyclesPerDay) + 1) && hasDrugDispenser(state)) resetDrugDispenser(state);
  if (newDay) {
    // Chun's +1 per day alive (#547; owner, 2026-12-03: active or not).
    grantGlory(state, "CHUN_LIVES", "all");
    state.sporesToday = 0;
    for (const ring of state.fairyRings) delete ring.tapped;
    state.missionIssuedToday = false;
    state.pheromodemUsedToday = false;
    // Every right to retell a joke ends with the day (owner, 2026-11-28), so the day's jokes go.
    state.jokes = [];
    for (const p of state.players) {
      delete p.boringToday;
      delete p.fertileToday;
      delete p.doormanToday;
      delete p.chitchatToday;
      delete p.jokeToldToday;
      delete p.showeredToday;
      delete p.interrogatedToday;
      delete p.delogToday;
      delete p.radioHackToday;
      delete p.snoopedToday;
      delete p.mycoscannedToday;
      delete p.solTriedToday;
      p.cpuPriorityChangedToday = false;
    }
    const losses = state.players.map((p) => dailyMoraleLoss(state, p));
    state.players.forEach((p, i) => {
      if (losses[i]! > 0) gainMorale(state, p, -losses[i]!);
    });
    for (const p of state.players) healDaily(state, p);
    grantCarePoints(state);
    rechargeMicrowaves(state);
    botanyDay(state);
    spoilFood(state);
    neronDestroyFood(state);
    expirePlans(state);
  }
  for (const p of state.players) {
    if (!p.alive) continue;
    if (p.satiety > 0) {
      p.satiety = Math.max(0, p.satiety - satietyLoss(state, p));
      // Mush count too, for their satiety card; only humans get hungry (`isHungry`).
      if (p.satiety === 0) p.satietyZeroSince = state.cycle;
    }
    if (isHungry(state, p)) damage(state, p, state.config.hunger.hpPerCycle, "starvation");
  }
  for (const p of state.players) applyCheats(state, p);
  const { day } = dayOf(state);
  arriveShip(state);
  huntersCycle(state, day);
  boardingCycle(state);
  merchantsCycle(state);
  // A fire acts in the cycle it starts.
  neronParticipationCycle(state);
  ignitePending(state);
  const gardenProtected = isGardenProtected(state);
  incidentsCycle(state, day);
  fireCycle(state, gardenProtected);
  leakOxygen(state, oxygenSaved);
  jellyCycle(state);
  npcCycle(state);
  hostileCycle(state);
  preselectionCycle(state, doubled);
  strikeSlots(state);
  hopelessCycle(state, hopeless);
  // After hunters and incidents, so a new day's first cycle change still weighs the whole day before (#241, as eMush).
  if (newDay) state.apSpentToday = 0;
}

/** Day-start skill points: every living player gains what their skills grant, up to each kind's cap (`addPoints`). Mutates a state the caller already cloned. */
function grantCarePoints(state: GameState): void {
  for (const p of state.players) if (p.alive) {
    addPoints(state, p, "heal", carePointsGain(state, p));
    addPoints(state, p, "comp", computerPointsGain(state, p));
    addPoints(state, p, "shoot", shootPointsGain(state, p));
    addPoints(state, p, "core", designerPointsGain(state, p));
    addPoints(state, p, "eng", engineerPointsGain(state, p));
    addPoints(state, p, "pilgred", pilgredPointsGain(state, p));
    addPoints(state, p, "garden", gardenPointsGain(state, p));
    addPoints(state, p, "cook", cookPointsGain(state, p));
  }
}

/**
 * A chat message as a view carries it: field by field, so a name stored by an older build never goes out, with its
 * ticks from `marks` (`GameState.chatMarks`) drawn into the text (`markedText`).
 */
export function messageView({ id, seq, cycle, at, channel, from, isBot, text, system, announcement, projects, trade }: Readonly<ChatMessage>, marks: Readonly<GameState["chatMarks"]>): ChatMessage {
  const key = chatMarkKey(channel, seq);
  const shown = markedText(text, Object.hasOwn(marks, key) ? marks[key] : undefined);
  return { id, seq, cycle, ...(at !== undefined && { at }), channel, from, isBot, text: shown, ...(system && { system }), ...(announcement !== undefined && { announcement }), ...(projects && { projects: projects.map((c) => ({ ...c })) }), ...(trade && { trade: copySharedTrade(trade) }) };
}

/**
 * Where page `page` of `channel` is for a player asking for it (#355): in the state (the open page or the tail), in
 * storage, or null when they may not have it: a channel they can't read now (`readChannels`: left, no iTrackie, dead,
 * a human asking for the Mush channel) or a page not begun. One null for every refusal, so asking says nothing about a
 * channel you can't read. The server reads storage only after this says "stored".
 */
export function chatPageSource(state: Readonly<GameState>, playerId: PlayerId, channel: ChannelId, page: number): "state" | "stored" | null {
  const you = findPlayer(state, playerId);
  const bounds = you && readableFrom(state, you).get(channel);
  if (!you || !bounds || !Number.isSafeInteger(page) || page < 0) return null;
  const visible = readableCount(state, channel, bounds);
  if (visible === 0) return null;
  const lastVisible = chatPageOf(visible - 1);
  // A channel read through a Radio Piracy hack starts at the hack; a dead player's death room stops at death (#605).
  if (page > lastVisible || page < chatPageOf(bounds.from)) return null;
  const lastInState = chatPageOf((state.chatSeq[channel] ?? 0) - 1);
  return page >= lastInState - 1 ? "state" : "stored";
}

/**
 * Page `page` of `channel` as `playerId` may read it (#355), projected like a live view's chat (`messageView`, ticks
 * drawn in, no `id`), or null for every refusal (`chatPageSource`). `stored` is the page as the server stored it, read
 * only for a "stored" page; the access check runs again here, so a read that waited on storage can't outlast it.
 */
export function chatPageView(state: Readonly<GameState>, playerId: PlayerId, channel: ChannelId, page: number, stored?: readonly ChatMessage[]): ChatLine[] | null {
  const source = chatPageSource(state, playerId, channel, page);
  const messages = source === "state" ? state.chat : source === "stored" ? stored : undefined;
  const you = findPlayer(state, playerId);
  if (!messages || !you) return null;
  const bounds = readableFrom(state, you).get(channel);
  return messages.filter((m) => m.channel === channel && chatPageOf(m.seq) === page && inReadableBounds(bounds, m.seq) && heardBy(you, m)).map((m) => {
    const { id: _id, ...line } = messageView(m, state.chatMarks);
    return line;
  });
}

/**
 * Your unheard messages in the channels you read now (`PlayerView.chatUnheard`), or nothing when there are none. A
 * channel read through a Radio Piracy hack (`from` above 0) counts everything before the hack as unheard, so it never
 * shows as unread. Ranges are clamped to `[from, to)` so a dead player's frozen death room never leaks post-death seqs.
 */
function unheardView(you: Readonly<PlayerState>, channels: ReadonlyMap<ChannelId, ReadableBounds>): Pick<PlayerView, "chatUnheard"> {
  const entries = [...channels].flatMap(([c, { from, to }]) => {
    const ranges: SeqRange[] = [
      ...(from > 0 && (to === undefined || to > 0) ? [[0, to === undefined ? from : Math.min(from, to)] as SeqRange] : []),
      ...(you.unheard?.[c] ?? [])
        .map(([a, b]): SeqRange => [Math.max(a, from), to === undefined ? b : Math.min(b, to)])
        .filter(([a, b]) => b > a),
    ];
    return ranges.length > 0 ? [[c, ranges]] : [];
  });
  return entries.length > 0 ? { chatUnheard: Object.fromEntries(entries) } : {};
}

/** Every thread, as a view carries it (for readers of global chat). */
export function threadsView(state: Readonly<Pick<GameState, "threads">>): PlayerView["threads"] {
  return state.threads.map(({ id, name, from, createdBy, cycle }) => ({ id, name, ...(from !== undefined && { from }), createdBy, cycle }));
}

/**
 * An expedition report as `viewer` may read it: never who went by body, and cut at the line where the viewer got lost,
 * if they did (owner, 2026-11-08, #357). No viewer (the replay's full view) reads it all.
 */
function reportView(report: Readonly<ExpeditionReport>, viewer: PlayerId | null): ExpeditionReportView {
  const { members: _members, lostAt, ...rest } = report;
  const cut = viewer === null ? undefined : lostAt?.[viewer];
  return clone({ ...rest, events: cut === undefined ? rest.events : rest.events.slice(0, cut) });
}

/**
 * Every shared planet, as a view carries it (for readers of the Astrophysics feature), with its published expedition
 * reports (owner, 2026-12-09, #676) as `viewer` may read them. Never `planet`: which planet an entry came from stays
 * its finder's.
 */
export function sharedPlanetsView(state: Readonly<Pick<GameState, "sharedPlanets" | "expeditions">>, viewer: PlayerId | null): PlayerView["sharedPlanets"] {
  return state.sharedPlanets.map(({ id, name, sectors, text, by, day, cycleOfDay, stale, reports }) => ({
    id,
    name,
    sectors: [...sectors],
    text,
    by,
    day,
    cycleOfDay,
    stale,
    reports: reports.flatMap((r) => {
      const report = state.expeditions.find((e) => e.id === r);
      return report ? [reportView(report, viewer)] : [];
    }),
  }));
}

/**
 * The only way game data leaves the server. Everything hidden (other players'
 * roles, private log entries, RNG state) must be stripped here. It is
 * `seatViewFor` without log ids (`PlayerView.log` says why).
 */
export function viewFor(state: GameState, playerId: PlayerId): PlayerView {
  const view = seatViewFor(state, playerId);
  return { ...view, log: view.log.map(({ id: _id, ...line }) => line), chat: view.chat.map(({ id: _id, ...line }) => line) };
}

/**
 * `viewFor` with each log line's id, for the replay (`perspective`). Never send one to a live player: Biome forbids it
 * in `server/src`.
 */
export function seatViewFor(state: GameState, playerId: PlayerId): SeatView {
  return withItemsFrozen(() => buildSeatView(state, playerId));
}

function buildSeatView(state: GameState, playerId: PlayerId): SeatView {
  const you = findPlayer(state, playerId);
  if (!you) throw new Error(`Unknown player ${playerId}`);
  // Comatose while the game runs (#489): total blindness — room and ship-wide state stripped; end screen still works once ended.
  const blind = state.phase === "playing" && isComatose(state, you);
  const others = state.players.filter((p) => p.id !== playerId);
  // Your own channels, and the ones you read only through a Radio Piracy hack, each from its first readable message.
  const readable = readableFrom(state, you);
  const channels = [...readable.keys()];
  const own = readChannels(state, you);
  const hack = activeHack(state, you);
  // Without ACTOPI, anyone outside your room is a room-only dot: no identity, so no room on their entry.
  const actopi = state.bios.actopi;
  // The dead see nothing that depends on a room (decided 2026-10-16, #45): no
  // room log, items, equipment, or anyone's location or room-only details.
  const present = (room: RoomId) => !blind && you.alive && room === you.room;
  // Beyond your own room you track the ship only through an iTrackie you carry (owner, 2026-12-08): other people's
  // places (ACTOPI's names and the unidentified dots alike), fires, broken equipment and broken doors.
  const tracking = !blind && you.alive && carriesITrackie(state, you);
  const located = (room: RoomId) => !blind && you.alive && ((actopi && tracking) || room === you.room);
  // A dead body is a corpse item, not a person in a room: nobody gets a dead player's room.
  const living = others.filter((o) => o.alive);
  const logWindow = logWindowOf(state, you);
  // At a turret or flying a ship: sees what is in space to shoot at.
  const gunner = !blind && you.alive && (turretsHere(state, you).length > 0 || shipAboard(you) !== undefined);
  const tracker = hasSkill(you, "hunt");
  const protectingOf = (id: PlayerId) => state.players.find((p) => p.alive && p.protectedBy === id)?.id;
  const yourProtecting = protectingOf(you.id);
  // Nobody's account name goes out while the game runs, not even your own: people are known by character.
  // Who cursed you is never sent, even to you; nor which seat plays you, whether you used Transfer, or your action
  // history (only Interrogate and Chitchat reveal it, history.ts), nor Lethargy's count (`lyingSince`; only its AP shows).
  const {
    name: _name,
    outcastBy: _outcastBy,
    mind: _mind,
    transferUsed: _transferUsed,
    epigeneticsUsed: _epigeneticsUsed,
    massMoulderingUsed: _massMoulderingUsed,
    fairyRingUsed: _fairyRingUsed,
    history: _history,
    lastSeenAt: _lastSeenAt,
    inactivity: _inactivity,
    inactiveFrom: _inactiveFrom,
    lyingSince: _lyingSince,
    enteredFrom: _enteredFrom,
    enteredRoomAt: _enteredRoomAt,
    treatDiseaseUntil: _treatDiseaseUntil,
    energizeUntil: _energizeUntil,
    perceptionUntil: _perceptionUntil,
    pendingDiseases: _pendingDiseases,
    diseaseImmunity: _diseaseImmunity,
    comaUntil: _comaUntil,
    missedLogs: _missedLogs,
    privateLogSeq: _privateLogSeq,
    unheard: _unheard,
    chatMentions: _chatMentions, // filtered by readable channels and sent as `you.mentions`
    radioHack: _radioHack, // the view's `radioHack` says what the hacker may use
    deathCutoff: _deathCutoff, // never sent; `viewFor` applies it to the death room's log and chat (#605)
    compulsionGrace: _compulsionGrace, // Pyromania's grace is hidden even from its owner
    glory: _glory, // only its totals go out (below); the breakdown and sealed gains wait for the end
    stats: _stats, // never sent on `you`; everyone's stats reach `crew` once `phase === "ended"` (#565)
    ...yours
  } = you;
  const orbitShared = !blind && channels.includes("astrophysics") && state.navigation.orbit !== null ? state.sharedPlanets.find((e) => e.planet === state.navigation.orbit)?.id : undefined;
  return {
    you: {
      ...yours,
      ...(yourProtecting !== undefined ? { protecting: yourProtecting } : {}),
      // Your own curses are never sent, in any form (curses.ts).
      modifiers: withoutCurses(you.modifiers),
      diseaseTrackers: you.diseaseTrackers.filter((t) => !isCurseId(t.name)).map((t) => ({ ...t })),
      statuses: withoutCurses(you.statuses),
      mushSkills: [...you.mushSkills],
      current: you.current && { action: you.current.action, since: you.current.since, until: you.current.until },
      queue: you.queue.map((q) => q.action),
      glory: blind ? null : { score: you.glory.score, asHuman: you.glory.asHuman },
      mentions: mentionsView(you, readable),
    },
    statuses: withoutCurses(statusesOf(state, you)),
    drugEffects: blind ? null : drugEffectsSeenBy(state, you),
    fruitEffects: blind ? null : fruitEffectsSeenBy(state, you),
    jokes: blind ? [] : retellableJokes(state, you).map(({ id, text }) => ({ id, text })),
    players: blind
      ? []
      : others.map((o) => {
          const { id, isBot, botKind, character, room, alive, ready } = o;
          const here = o.alive && present(room);
          const contamination = here ? contaminationSeenBy(state, you, o) : undefined;
          return {
            id,
            isBot,
            ...(botKind && { botKind }),
            character,
            ...(o.alive && located(room) ? { room } : {}),
            alive,
            // Who is unclaimed is public to the whole ship (#529, owner 2026-11-28): the crew bar shows it.
            ...(o.unclaimed ? { unclaimed: true as const } : {}),
            // Who has no free channel slot is public to everyone, never how many channels (#515, owner 2026-11-27).
            ...(channelsFull(state, o) ? { channelsFull: true as const } : {}),
            ready,
            // Public statuses are what you can see on someone standing in your room; nobody else's.
            // A Mush also sees their curses there (owner, 2026-11-22).
            statuses: here ? [...publicStatusesOf(state, o), ...curseStatusesSeenBy(you, o)] : [],
            // Skills are public, but like statuses only to people who can see the player.
            skills: here ? [...o.skills] : [],
            ...(here && o.bookSkill !== undefined ? { bookSkill: o.bookSkill } : {}),
            // Mush see other living Mush's Mush skills in the same room (owner, 2026-11-23).
            ...(here && you.role === "mush" && o.role === "mush" ? { mushSkills: [...o.mushSkills] } : {}),
            // Who is in bed, and which bed, is visible to the room (owner, 2026-10-18).
            ...(here && o.lyingIn ? { lying: o.lyingIn } : {}),
            // Who is aboard the docked Icarus is visible to the bay (#469).
            ...(here && o.boardedIcarus ? { boarded: true as const } : {}),
            // Where they stand, and whether they sit, is visible to the room (owner, 2026-10-20). Standing at the door they
            // came in by would say where they came from: only a Tracker sees that spot (owner, 2026-11-21, `moveLineFor`).
            ...(here && o.spot && state.config.sharedSpots && (o.spot.kind !== "door" || tracker) ? { spot: { ...o.spot } } : {}),
            // Who pushes whose wheelchair is public to the room (owner, 2026-10-19).
            ...(here && o.pushedBy !== undefined ? { pushedBy: o.pushedBy } : {}),
            // Who protects whom (Bodyguard) is public to the room (owner, 2026-11-14).
            ...(here && o.protectedBy !== undefined ? { protectedBy: o.protectedBy } : {}),
            ...(here && protectingOf(o.id) !== undefined ? { protecting: protectingOf(o.id) } : {}),
            // Mush see a contaminated human's level, like a status, on people in their room.
            ...(contamination !== undefined ? { contamination } : {}),
            // Mush know who the other Mush are, living or dead (owner, 2026-11-21); everyone sees all dead Mush (alpha and beta; owner, 2026-12-03).
            ...(o.role === "mush" && (you.role === "mush" || !o.alive) ? { mush: true as const } : {}),
            // A busy bar, never the action: only when its log entry could reach you, and never on a ninja, whose lines
            // say "Someone" (owner, 2026-11-22): the bar ending as the line appears would name them.
            ...(here && o.current && !isNinja(o) && activitySeen(state, room, actionVisibility(o.current.action.type, o, actionItemType(state.items, o.current.action)), o)
              ? { busy: { since: o.current.since, until: o.current.until } }
              : {}),
          };
        }),
    unidentified: blind
      ? []
      : living
          // The lost are left out: their place names them (`LOST:<id>`), and `lost` already says who and where.
          .filter((p) => tracking && !located(p.room) && !isLostPlace(p.room))
          .map((p) => p.room)
          .sort(),
    cycle: blind ? 0 : state.cycle,
    ...(blind ? { day: 0, cycleOfDay: 0 } : dayOf(state)),
    phase: state.phase,
    preselection: blind ? false : state.preselection,
    livingAlphaMush: blind || state.preselection ? 0 : state.players.filter((p) => p.alive && p.role === "mush" && p.alpha).length,
    sleepers: blind || !state.preselection ? [] : state.lineup.filter((c) => !state.players.some((p) => p.character === c)),
    winner: state.winner,
    ending: state.ending,
    // Names and roles are hidden while the game runs, and when staff retire a ship (#353: neutral notice, no role reveal).
    crew:
      state.phase === "ended" && state.ending !== "retired"
        ? state.players.map(({ id, name, isBot, botKind, character, role, alive, glory, stats }) => ({
            id,
            name: moderateName(name),
            isBot,
            ...(botKind && { botKind }),
            character,
            role,
            alive,
            // The real score only; the human ledger is never revealed (owner, 2026-11-30).
            glory: { score: glory.score, byCause: clone(glory.byCause) },
            stats: clone(stats),
          }))
        : null,
    shipStats: state.phase === "ended" && state.ending !== "retired" ? clone(state.shipStats) : null,
    rooms: state.config.rooms,
    inventory: blind ? [] : itemsIn(state, { kind: "player", id: you.id }).map((item) => itemView(state, item, you)),
    inventorySlots: inventorySlots(state, you),
    hostiles: blind
      ? []
      : hostilesHere(state, you).map(({ id, kind, name, hp, maxHp, mush }) => ({
          id,
          kind,
          ...(name !== undefined && { name }),
          hp,
          maxHp,
          // A Mush vermin (owner, 2026-12-08): only a Mush sees it.
          ...(mush && you.role === "mush" && { mush: true as const }),
        })),
    roomItems: !blind && you.alive ? visibleItemsIn(state, { kind: "room", id: you.room }, you).map((item) => itemView(state, item, you)) : [],
    roomEquipment: !blind && you.alive ? (state.equipment[you.room] ?? []).map((e) => equipmentView(state, e, you)) : [],
    // Your room's doors (#330): a door's state reaches only the living on either side of it.
    doors: !blind && you.alive ? doorsOf(state, you.room) : [],
    roomOnFire: !blind && you.alive && isOnFire(state, you.room),
    roomCeasefire: !blind && you.alive ? (state.ceasefires[you.room] ?? null) : null,
    // Whether your current room is booby-trapped (#473): living Mush in that room only; other rooms, humans, and the dead never see it.
    roomTrapped: !blind && you.alive && you.role === "mush" && isRoomTrapped(state, you.room),
    // Whether your current room has a Fairy Ring (Mycelium Spirit): living Mush in that room only, like a trap.
    roomFairyRing: !blind && you.alive && you.role === "mush" && fairyRingIn(state, you.room) !== undefined,
    // Reported fires, by players or Fire detectors (#444); an unreported fire's room reaches nobody.
    // Without an iTrackie, only your own room's (`tracking`).
    burningRooms: !blind && you.alive ? state.fires.filter((room) => fireReported(state, room) && (tracking || room === you.room)) : [],
    // Broken doors aboard, only once Defective piston sensors is complete (#330); without an iTrackie, your room's.
    brokenDoors: !blind && you.alive && doorsDetected(state) ? brokenDoors(state).filter((d) => tracking || doorTouches(d, you.room)) : [],
    alerts: !blind && you.alive ? (tracking ? alertsFor(state) : alertsInRoom(alertsFor(state), state, you.room)) : { fires: 0, broken: 0, doors: 0, reports: [], gravity: null, lowOxygen: false, lowHull: false, famine: false },
    // `seesLine` (log.ts) says which lines are yours; room lines only within your window (#365), your private lines
    // within `privateLogWindow` (16 cycles for everyone, #578).
    // A private line names only you in the view: no one learns who else saw it (`leaked` marks a secret line others saw).
    // `kind` and `leaked` go with every line you see (#366). A crew move's direction only with Tracker (`moveLineFor`).
    // `maskedActor`, `defaced`, `actor`, and `privateSeq` are stripped here (`own: true` is set only when `actor === you.id`).
    log: blind
      ? []
      : state.log
          .filter((e) => seesLine(state, e, you) && inReaderWindow(state, e, logWindow))
          .map((e) => {
            const { maskedActor: _maskedActor, defaced: _defaced, actor, privateSeq, ...visible } = e;
            const seq = visible.visibleTo === "all" ? visible.seq : (privateSeq?.[you.id] ?? 0);
            const own = actor === you.id ? ({ own: true as const }) : {};
            return moveLineFor(visible.visibleTo === "all" ? { ...visible, seq, ...own } : { ...visible, seq, visibleTo: [you.id], ...own }, you);
          }),
    logSeen: you.logSeen,
    logWindows: { room: logWindow, private: privateLogWindow(state) },
    chat: state.chat.filter((m) => inReadableBounds(readable.get(m.channel), m.seq) && heardBy(you, m)).map((m) => messageView(m, state.chatMarks)),
    chatCounts: Object.fromEntries(
      channels.flatMap((c) => {
        const count = readableCount(state, c, readable.get(c)!);
        return count > 0 ? [[c, count]] : [];
      }),
    ),
    ...unheardView(you, readable),
    chatChannels: chatChannels(state, you),
    readChannels: channels,
    // A channel read through a hack is listed too, marked `tapped` (its plans stay its members').
    privateChannels: blind
      ? []
      : state.channels
          .filter((c) => c.members.includes(playerId) || readable.has(c.id))
          .map((c) => ({ ...c, members: [...c.members], ...(!c.members.includes(playerId) && { tapped: true as const }) })),
    ...(hack && { radioHack: { target: hack.target.id, channels: hack.channels } }),
    plans: plansView(state, own),
    threads: channels.includes("global") ? threadsView(state) : [],
    sharedPlanets: channels.includes("astrophysics") ? sharedPlanetsView(state, you.id) : [],
    sharedPlants: channels.includes("botany") ? sharedPlantsView(state) : null,
    sharedPilgred: channels.includes("pilgred") ? sharedPilgredView(state) : null,
    sharedProjects: channels.includes("neron") ? sharedProjectsView(state) : null,
    // Public (#393): everyone gets it, the dead and those without an iTrackie included.
    announcement: state.announcement && { ...state.announcement },
    channelLimit: channelLimit(state, you),
    movement: movementRules(state, you),
    bonds: blind
      ? { to: [], from: [] }
      : {
          to: [...(state.bonds[playerId] ?? [])],
          from: state.players.filter((o) => state.bonds[o.id]?.includes(playerId)).map((o) => o.id),
        },
    config: { heavyMpPenalty: state.config.heavy.mpPenalty, actionQueueCap: state.config.action.queueCap, sharedSpots: state.config.sharedSpots, setupId: state.config.setupId, returnToSolAp: state.config.pilgred.returnCost.ap, edenAp: state.config.pilgred.edenCost.ap, turnAp: state.config.navigation.turn.cost.ap, travelAp: state.config.navigation.travel.cost.ap, leaveOrbitAp: state.config.navigation.leaveOrbit.cost.ap, xylophAp: state.config.comms.xyloph.cost.ap, merchantDealAp: state.config.merchants.deal.cost.ap, missionApGranted: state.config.commanderMission.apGranted, researchSpoilChance: state.config.research.spoilChance,
      researchAp: state.config.research.cost.ap, projectAp: state.config.project.cost.ap, pilgredAp: state.config.pilgred.cost.ap,
      hullRepairAp: state.config.hullRepair.cost.ap, turretAp: state.config.turrets.cost.ap,
      takeoffAp: state.config.patrol.takeoff.cost.ap, landAp: state.config.patrol.land.cost.ap, patrolShotAp: state.config.patrol.shot.cost.ap, showerAp: state.config.shower.cost.ap, lieDownAp: state.config.lieDown.cost.ap,
      waterAp: state.config.botany.water.cost.ap, sowAp: state.config.botany.sow.cost.ap, cookAp: state.config.cook.cost.ap,
      scanAp: state.config.astro.scan.cost.ap, astrophysicistScanDiscount: state.config.astrophysicist.scanApDiscount,
      analyzeAp: state.config.astro.analyze.cost.ap, orbitAnalyzeAp: state.config.astro.analyze.orbitCost.ap,
      contactSolAp: state.config.comms.sol.cost.ap, rebelAp: state.config.comms.rebel.cost.ap, neronAp: state.config.comms.neron.cost.ap,
      gardenRoom: state.config.botany.gardenRoom, cyclesPerDay: state.config.cyclesPerDay,
      seats: state.config.preselection?.seats ?? state.players.length,
      planSlotsPerPlan: state.config.plans.slotsPerPlan,
      planExpiryDays: state.config.plans.expiryDays },
    maxAp: you.maxAp,
    maxMp: you.maxMp,
    maxHp: you.maxHp,
    maxMorale: you.maxMorale,
    caps: capBreakdown(state, you),
    // While the BIOS has the shield off, it shows as 0 (Claude's default, 2026-10-24); its points are kept.
    ship: blind ? null : shipView(state),
    // How many, to everyone; each hunter's hp and every turret's charges, to the living in a turret room (owner, 2026-10-24);
    // the hunters' hp also to a living pilot in flight (owner, 2026-10-28).
    hunters: blind
      ? { count: 0, targeting: 0, list: null, merchants: null, turrets: null, gunners: null, hostilesAboard: 0 }
      : {
          count: state.hunters.list.length,
          // How many have picked a target, to everyone (owner, 2026-12-05): whether the ship is in imminent danger. Never
          // what each one aims at, nor which ones.
          targeting: state.hunters.list.filter((h) => h.target !== null).length,
          // Each hunter's kind and an asteroid's countdown along with its hp (owner, 2026-11-12, #388).
          list: gunner ? state.hunters.list.map(({ id, type, hp, countdown }) => ({ id, type, hp, countdown })) : null,
          // The merchants in space, as targets, to the same viewers (owner, 2026-11-21): kind, name and hp. Their kind is
          // public already (NERON announces each arrival); nothing of their hail or deals.
          merchants: gunner ? merchantsInSpace(state).map((m) => ({ id: m.id, kind: m.merchant!.kind, name: signalName(m), hp: m.merchant!.hp })) : null,
          // Every turret's charges, and who sits in each (on its chair, Focused: its window open), to gunners: the living
          // in a turret room or flying a ship (owner, 2026-12-10). Only the character, nothing else about them.
          turrets: gunner ? Object.fromEntries(allTurrets(state).map((t) => [t.id, turretCharges(state, t.id)])) : null,
          gunners: gunner
            ? Object.fromEntries(
                state.players.flatMap(({ alive, spot, character }) =>
                  alive && spot?.kind === "occupancy" && spot.chair !== undefined && allTurrets(state).some((t) => t.id === spot.equipment) ? [[spot.equipment, character]] : [],
                ),
              )
            : null,
          // How many hostile NPCs are aboard, to everyone like the hunter count (owner, 2026-12-06); never where they are.
          hostilesAboard: state.hostiles.length,
        },
    ...(blind
      ? { research: {}, projects: {}, discardedProjects: [], pilgred: null, relay: { research: {}, projects: {}, pilgred: null }, yourTokens: { research: {}, pilgred: 0 } }
      : relayView(state, you)),
    researchNeeds: !blind && you.alive && canWorkResearch(state, you) && equipmentHere(state, you, "RESEARCH_LAB").length > 0 ? researchNeedsView(state, you.room) : null,
    pilgredRepaired: !blind && isPilgredRepaired(state),
    edenComputed: !blind && state.eden.computed,
    humanTankFull: !blind && hasMushDied(state),
    comms: blind ? { linked: false, rebels: {}, terminal: null } : { linked: state.comms.linked, rebels: rebelStatuses(state), terminal: you.alive && comTerminalsHere(state, you).length > 0 ? commsTerminalView(state, you) : null },
    bios: !blind && you.alive && biosTerminalsHere(state, you).length > 0 ? { ...state.bios, disabledProjects: [...state.bios.disabledProjects] } : null,
    cpuPriority: !blind && you.alive ? state.bios.cpu_priority : null,
    // Only the crew sees a report (owner, 2026-10-31), and only while alive, like their private log lines.
    expeditions:
      !blind && you.alive
        ? state.expeditions
            .filter((r) => r.members.includes(you.id))
            .map((report): ExpeditionReportView => {
              // A member who got lost sees the report up to that line (owner, 2026-11-08, #357), and no more of it.
              const away = state.expedition?.report === report.id && report.lostAt?.[you.id] === undefined;
              return { ...reportView(report, you.id), ...(away && { away: true as const }) };
            })
        : [],
    expedition: blind ? null : expeditionView(state, you, channels.includes("astrophysics")),
    icarusSeats: blind ? 0 : maxCrew(state),
    // Who is lost, and where: a public alert (owner, 2026-11-08, #357; phase 2 accepted it).
    lost: blind ? [] : lostPlayers(state).map((p) => ({ name: p.character, planet: orbitName(state) ?? "" })),
    // Your own planets only, and only the tags an analysis revealed (owner, 2026-10-19).
    maxPlanets: state.config.astro.maxPlanets,
    canSharePlanets: canSharePlanets(state, you),
    canSharePlants: canSharePlants(state, you),
    canSharePilgred: canSharePilgred(state, you),
    canShareProjects: canShareProjects(state, you),
    canShareTrades: canShareTrades(state, you),
    announceFrom: announceFrom(state, you),
    planets: blind
      ? []
      : planetsOf(state, playerId).map((p) => ({
          id: p.id,
          name: p.name,
          direction: p.direction,
          distance: p.distance,
          sectors: p.sectors.map((s) => (s.known ? s.tag : null)),
          ...(p.id === state.navigation.orbit && { orbited: true as const }),
        })),
    patrolShip: blind ? null : patrolShipView(state, you),
    navigation: blind
      ? { orbiting: false, traveling: false, orbitPicture: null, orbitName: null, heading: null, lastTurn: null }
      : {
          orbiting: state.navigation.orbit !== null,
          traveling: state.navigation.arriving !== null,
          orbitPicture: orbitPicture(state),
          orbitName: orbitName(state),
          ...(orbitShared !== undefined && { orbitShared }),
          heading: you.alive && commandTerminalsHere(state, you).length > 0 ? state.navigation.heading : null,
          lastTurn: state.navigation.lastTurn,
        },
    titles: blind
      ? []
      : TITLE_IDS.map((id) => {
          const holder = state.players.find((p) => p.id === state.titles[id]);
          return {
            id,
            holder: holder?.character ?? null,
            line: successionLine(state, id).flatMap((c) => state.players.filter((p) => p.character === c).map((p) => p.character)),
          };
        }),
    launchKeys: !blind && you.alive && commandTerminalsHere(state, you).length > 0 ? { ...state.launchKeys } : null,
    launched: blind ? null : state.launched ? { ...state.launched } : null,
    actions: viewActionOptions(state, you),
  };
}

/** Whether you can do an offered action now, rather than lacking the points for it. */
export const affordable = (option: Readonly<ActionOption>): boolean => option.lacks.length === 0;

/** The actions a view lets you do right now: its affordable options. */
export const legalIn = (view: Pick<PlayerView, "actions">): Action[] => view.actions.filter(affordable).map((o) => o.action);

function equipmentView(state: GameState, { id, type, broken, jelly, shield }: Equipment, viewer: Readonly<PlayerState>): EquipmentView {
  // Out and destroyed are known in the bay, where the ship is missing (owner, 2026-10-24); a docked ship's armor too,
  // so Renovate being offered tells nothing new (owner, 2026-10-28).
  const ship = type === PATROL_INTERFACE ? PATROL_SHIPS.find((s) => interfaceId(s) === id) : undefined;
  const shipState = ship && state.patrolShips[ship.id];
  // Its charges too (owner, 2026-12-12), except the unarmed Pasiphae's.
  const docked = shipState && !shipState.out && !shipState.destroyed && { armor: shipState.armor, maxArmor: state.config.patrol.armor[ship.kind], ...(ship.kind !== "pasiphae" && { charges: shipState.charges }) };
  // The Icarus is missing from its bay while away or once lost (owner, 2026-11-07); both are public anyway.
  const out = shipState?.out || (type === ICARUS_EQUIPMENT && ((state.expedition !== null && state.expedition.ship === null) || state.icarusLost));
  // The song playing this cycle, to anyone in the jukebox's room (they hear it); a broken jukebox plays nothing.
  const song = type === JUKEBOX_EQUIPMENT && !broken ? songAt(state)?.character : undefined;
  return { id, type, ...(broken && { broken }), ...(song !== undefined && { song }), ...(jelly !== undefined && viewer.role === "mush" && viewer.alive && { jelly }), ...(shield !== undefined && seesShield(viewer) && { shield }), ...(out && { out: true as const }), ...(shipState?.destroyed && { destroyed: true as const }), ...docked };
}

/**
 * The expedition under way, to everyone (owner, 2026-11-07): who is out, the planet, when they are back; the report's
 * id only to a living member, who already has the report.
 */
function expeditionView(state: GameState, you: PlayerState, readsAstrophysics: boolean): PlayerView["expedition"] {
  const away = state.expedition;
  if (!away) return null;
  const report = state.expeditions.find((r) => r.id === away.report)!;
  // The Astrophysics entry shared from the planet being explored, to whoever reads that feature (owner, 2026-11-19):
  // the link stays on the server, so the entries never carry a planet id.
  const shared = readsAstrophysics ? state.sharedPlanets.find((e) => e.planet === away.planet)?.id : undefined;
  // The next sector, to a U-turn or Traitor holder still with the crew (owner, 2026-11-17).
  const next = nextSectorFor(state, you);
  const member = withCrew(state, you) && report.members.includes(you.id);
  // Each member's exact HP as of the latest step (`away.hp`), to a member still with the crew, for those still with it
  // (owner, 2026-11-19): a lost member's screen shows them alone, and the crew no longer sees theirs.
  const hp = member
    ? report.members
        .map((id) => state.players.find((p) => p.id === id)!)
        .filter((p) => withCrew(state, p) && away.hp[p.id] !== undefined)
        .map((p) => ({ name: p.character, hp: away.hp[p.id]! }))
    : undefined;
  return {
    crew: [...report.crew],
    planet: report.planet,
    returnAt: expeditionReturnAt(state)!,
    // Public, as the timer already reveals both (docs/plans/archive/expedition-ui.md).
    steps: away.sectors.length,
    nextAt: away.nextAt,
    // The patrol ship that landed (owner, 2026-11-09, #359): public, as its bay shows it out and the crew is named.
    ...(report.ship !== undefined && { ship: report.ship }),
    ...(member && { report: report.id }),
    ...(next !== undefined && { next }),
    ...(hp && { hp }),
    ...(shared !== undefined && { shared }),
  };
}

/** Your own ship's armor and charges, and how much debris is out there (only if it may collect), while you fly it. */
function patrolShipView(state: GameState, you: PlayerState): PlayerView["patrolShip"] {
  const ship = you.alive ? shipAboard(you) : undefined;
  if (!ship) return null;
  const { armor, charges } = state.patrolShips[ship.id]!;
  return { id: ship.id, armor, maxArmor: state.config.patrol.armor[ship.kind], charges: ship.kind === "pasiphae" ? null : charges, debris: canScavenge(state, ship) ? state.space.length : null };
}

/** Alive, not done for the cycle, and the game is running. */
export function canAct(state: Readonly<GameState>, p: Readonly<PlayerState>): boolean {
  return p.alive && !p.ready && state.phase === "playing";
}

