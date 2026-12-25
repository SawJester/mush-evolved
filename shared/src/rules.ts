// Pure game rules: no I/O, no clocks, no Math.random. All randomness goes
// through the seeded RNG stored in the state.
//
// The game loop: createGame, applyAction, cycle advancement. The player view
// (viewFor, the only place hidden information is stripped) lives in view.ts,
// legal and disabled actions in actionOptions.ts, action rules in actions.ts,
// chat and private channels in chat.ts. Win conditions and voting are open
// decisions: do not add them without confirming the rules first.

import { canAct } from "./actionOptions.ts";
import { bindExpoPerform } from "./expoPlan.ts";
import { gravityCycle } from "./gravity.ts";
import { pairOf, rollLineup } from "./lineup.ts";
import type { CharacterId } from "./characters.ts";
import { expirePlans, strikeSlots } from "./plans.ts";
import { bindPerformAction } from "./actions/summon.ts";
import { applyCheats, makeHuman, type Cheat, type RoleCheat } from "./cheats.ts";
import { ACTIONS, type ActionCost, type ActionDef, doorTo } from "./actions.ts";
import { dragFromBed, getUp } from "./bed.ts";
import { isNimble } from "./actions/nimble.ts";
import { isNinja } from "./actions/ninja.ts";
import { jellyCycle, leakOxygen } from "./breakage.ts";
import { neronDestroyFood, spoilFood } from "./spoilage.ts";
import { newProjectDeck } from "./projects.ts";
import { breakStartDoors } from "./doors.ts";
import { fireCycle, ignitePending, isGardenProtected } from "./fire.ts";
import { rabiesBite } from "./rabiesBite.ts";
import { incidentsCycle } from "./incidents.ts";
import { initNpc, newNpcState, npcCycle } from "./npcs.ts";
import { boardingCycle, hostileCycle } from "./hostiles.ts";
import { catArrival } from "./schrodinger.ts";
import { CHEAT_ROOM } from "./cheatRoom.ts";
import { teleport, teleportBlocked } from "./kube.ts";
import { newLostAnalysis, rollAtSelection } from "./lostAnalysis.ts";
import { newTheList, recordSelection } from "./theList.ts";
import { hopelessAtCycleEnd, hopelessCycle } from "./morale.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { itemsIn, newItemId } from "./items.ts";
import { rechargeGuns, rechargeMicrowaves, rechargeScooters, startCharges } from "./charges.ts";
import { actionDone, actionFailed, escapeOdds, MAX_ROLLED_CHANCE, recordDodge, recordSkillOdds, rollRefill, restApBonus, mpGain, cycleChanged, dailyMoraleLoss, grantDailyPoints, inventorySlots, movementRules, recordApSaved, recordRoomApAdded, recordRefillStats, satietyLoss, skillOdds } from "./modifiers.ts";
import { contaminateAtSelection, convert } from "./infection.ts";
import { isComatose, isHungry, removeStatus } from "./statuses.ts";
import { coupCycle } from "./coup.ts";
import { inactivityCycle, isInactive, markSeen } from "./inactivity.ts";
import { emptyResources } from "./resources.ts";
import { recordStat } from "./stats.ts";
import { hasSkill, withoutSkill } from "./skills.ts";
import { independentSucceeded } from "./modifiers/skills/unconcerned.ts";
import { soil } from "./dirt.ts";
import { type HasRng, rollFloat, rollInt, rollWeighted, shuffle, streamFor } from "./rng.ts";
import { SHIP_ROOMS } from "./config.ts";
import { clone, cloneState, dayOf, fail, findPlayer, type ActionResult } from "./helpers.ts";

export { dayOf };
import { damage, healDaily } from "./death.ts";
import { endDefacing, logPrivate, pruneLog, startLogSeen, withLogActor, withNimbleActor, withNinjaActor } from "./log.ts";
import { recordAction } from "./history.ts";
import { ringMycoAlarms } from "./mycoalarm.ts";
import { triggerRoomTrap, willTriggerRoomTrap } from "./traps.ts";
import { arriveShip } from "./navigation.ts";
import { newBios } from "./bios.ts";
import { callNextRebel, commsCycle, newComms } from "./comms.ts";
import { botanyCycle, botanyDay } from "./botany.ts";
import { burnOxygen, rollOxygenSaved, startShip } from "./ship.ts";
import { merchantsCycle } from "./merchants.ts";
import { newSignals } from "./signals.ts";
import { huntersCycle, newHunters, startHunters } from "./hunters.ts";
import { knockOffIcarus, onExpedition } from "./expeditions.ts";
import { newPatrolShips, offShip } from "./patrol.ts";
import { kickInactive, preselectionCycle } from "./preselection.ts";
import { sanityCycle } from "./sanity.ts";
import { neronParticipationCycle } from "./projectEffects.ts";
import { ambitiousGlory, assignTitles, initialTitleHistory, noLaunchKeys, noTitles } from "./titles.ts";
import { endGame, winnerOnArrival } from "./victory.ts";
import { emptyGlory, grantGlory } from "./glory.ts";
import type {
  Action,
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
import { drawDrugs, hasDrugDispenser, resetDrugDispenser, stockMedlab } from "./drugs.ts";
import { drawFruits, drawHybrids } from "./fruits.ts";
import { changeAP, changeMP, gainMorale, updateMaxValues } from "./adjustStats.ts";
import { statusCycleChange } from "./diseases.ts";

export type { ActionResult };
export { canAct, legalActions, unaffordableActions } from "./actionOptions.ts";
export { affordable, chatPageSource, chatPageView, legalIn, messageView, seatViewFor, sharedPlanetsView, threadsView, viewFor } from "./view.ts";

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
    titleHistory: [],
    launchKeys: noLaunchKeys(),
    launched: null,
    comms: newComms(config, startBlueprints),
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
  if (!p || !canAct(state, p) || (isComatose(p) && action.type !== "ready")) return { ok: false, error: "illegal_action" };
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
  if (!actor.alive || next.phase !== "playing" || (isComatose(actor) && action.type !== "ready") || !def || def.check(next, actor, action) !== null) return false;
  const cost = def.cost(next, actor, action);
  recordApSaved(next, actor, cost, (p) => def.cost(next, p, action));
  recordRoomApAdded(next, actor, cost, (s) => def.cost(s, findPlayer(s, actor.id)!, action));
  // Odds are read before the cost is paid, as the button showed them.
  const chance = def.chance(next, actor, action);
  const dodge = chance < 1 ? escapeOdds(next, action, (s) => def.chance(s, actor, action)) : undefined;
  const successOdds = chance < 1 ? skillOdds(actor, "oddsSuccess", (p) => def.chance(next, p, action)) : [];
  // Determination (owner, 2026-12-20): used up only by a roll it lifted to 99%.
  const determined = chance < 1 && chance >= MAX_ROLLED_CHANCE && actor.statuses.includes("determination") && def.chanceWithoutDetermination(next, actor, action) < MAX_ROLLED_CHANCE;
  const dirtyChance = def.dirtChanceMods(next, actor, action);
  const dirtyOdds = dirtyChance > 0 ? skillOdds(actor, "oddsDirty", (p) => def.dirtChanceMods(next, p, action)) : [];
  const injuryChance = def.injuryChanceMods(next, actor, action);
  const injuryOdds = injuryChance > 0 ? skillOdds(actor, "oddsInjury", (p) => def.injuryChanceMods(next, p, action)) : [];
  if (def.timed && action.type !== "lie_down") getUp(actor);
  next.apSpentToday += apCounted(next, actor, def, action, cost);
  const moveMp = doorTo(action) !== null ? movementRules(next, actor).mpPerMove : cost.mp;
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
      const roll = rollFloat(next);
      const succeeded = roll < chance;
      def.recordOutcome(next, actor, succeeded);
      if (!succeeded && chance >= MAX_ROLLED_CHANCE) recordStat(next, actor, "rolls_failed_at_99");
      if (determined) {
        removeStatus(actor, "determination");
        recordStat(next, actor, succeeded ? "skill_persistent_determined_successes" : "skill_persistent_determined_failures");
      }
      // Independent's stacks are used up by a success at odds, never by a failure or a sure action (owner, 2026-12-11).
      if (succeeded) independentSucceeded(actor);
      if (succeeded) {
        recordSkillOdds(next, actor, successOdds, roll);
        def.apply(next, actor, action, cost, roll);
      }
      else {
        recordStat(next, actor, "actions_failed");
        recordDodge(next, dodge, roll);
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
    const dirtRoll = rollFloat(next);
    if (dirtRoll < dirtyChance && !actor.statuses.includes("dirty")) {
      soil(next, actor);
      if (actor.statuses.includes("dirty")) recordSkillOdds(next, actor, dirtyOdds, dirtRoll);
    }
  }
  if (injuryChance > 0) {
    const injuryRoll = rollFloat(next);
    if (injuryRoll < injuryChance) {
      if (itemsIn(next, { kind: "player", id: actor.id }).some((i) => i.type === "protection_gloves")){
        logPrivate(next, actor.id, "glovesBlockedInjury", { name: actor.character });
      }
      else{
      recordSkillOdds(next, actor, injuryOdds, injuryRoll);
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
// Expo Plans do their skill's action through performAction too (expoPlan.ts), for the same reason.
bindExpoPerform(performAction);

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
      if (isInactive(p)) recordStat(state, p, "cycles_inactive");
      if (isComatose(p)) recordStat(state, p, "cycles_comatose");
      if (hasSkill(p, "hauler") && itemsIn(state, { kind: "player", id: p.id }).length > inventorySlots(state, withoutSkill(p, "hauler"))) {
        recordStat(state, p, "skill_hauler_cycles_four_items");
      }
    }
    const before = { ap: p.ap, mp: p.mp };
    const refill = rollRefill(state, p);
    const apAdded = changeAP(state, p, refill.ap);
    // The bed's share of the refill, up to what the AP cap let through.
    recordStat(state, p, "ap_gained_from_beds", Math.min(restApBonus(state, p, refill), apAdded));
    const mp = mpGain(state, p);
    changeMP(state, p, mp);
    recordRefillStats(state, p, before, refill, mp);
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
  // A Diplomat can no longer end a Ceasefire that has run out (end_ceasefire.ts), nor a later one in that room.
  for (const p of state.players) if (p.ceasefireRoom !== undefined && state.ceasefires[p.ceasefireRoom] === undefined) delete p.ceasefireRoom;
  statusCycleChange(state);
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
      delete p.determinedToday;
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
    if (isHungry(state, p)) {
      recordStat(state, p, "cycles_hungry");
      damage(state, p, state.config.hunger.hpPerCycle, "starvation");
    }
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

/** Day-start skill points: every living player gains what their skills grant, up to each kind's cap (`grantDailyPoints`). Mutates a state the caller already cloned. */
function grantCarePoints(state: GameState): void {
  for (const p of state.players) if (p.alive) grantDailyPoints(state, p);
}
