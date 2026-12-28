// Pure game rules: no I/O, no clocks, no Math.random. All randomness goes
// through the seeded RNG stored in the state.
//
// The game loop: applyAction, cycle advancement. Creating a game (createGame)
// lives in gameInit.ts, the player view (viewFor, the only place hidden
// information is stripped) in view.ts, legal and disabled actions in
// actionOptions.ts, action rules in actions.ts, chat and private channels in
// chat.ts. Win conditions and voting are open decisions: do not add them
// without confirming the rules first.

import { canAct } from "./actionOptions.ts";
import { bindExpoPerform } from "./expoPlan.ts";
import { grantCarePoints } from "./gameInit.ts";
import { gravityCycle } from "./gravity.ts";
import { expirePlans, strikeSlots } from "./plans.ts";
import { bindPerformAction } from "./actions/summon.ts";
import { applyCheats, makeHuman, SHIP_CHEATS, type Cheat, type RoleCheat } from "./cheats.ts";
import { ACTIONS, type ActionCost, type ActionDef, doorTo } from "./actions.ts";
import { endByActing, wasAttacked } from "./preoccupation.ts";
import { getUp } from "./bed.ts";
import { isNimble } from "./actions/nimble.ts";
import { isNinja } from "./actions/ninja.ts";
import { jellyCycle, leakOxygen } from "./breakage.ts";
import { neronDestroyFood, spoilFood } from "./spoilage.ts";
import { daedalusRooms, fireCycle, ignitePending, isGardenProtected } from "./fire.ts";
import { rabiesBite } from "./rabiesBite.ts";
import { incidentsCycle } from "./incidents.ts";
import { npcCycle } from "./npcs.ts";
import { boardingCycle, hostileCycle } from "./hostiles.ts";
import { CHEAT_ROOM } from "./cheatRoom.ts";
import { teleport, teleportBlocked } from "./kube.ts";
import { hopelessAtCycleEnd, hopelessCycle } from "./morale.ts";
import { itemsIn } from "./items.ts";
import { rechargeGuns, rechargeMicrowaves, rechargeScooters } from "./charges.ts";
import { actionDone, actionFailed, escapeOdds, MAX_ROLLED_CHANCE, recordDodge, recordSkillOdds, rollRefill, restApBonus, mpGain, cycleChanged, dailyMoraleLoss, inventorySlots, movementRules, recordApSaved, recordRoomApAdded, recordRefillStats, satietyLoss, skillOdds } from "./modifiers.ts";
import { recordHumansMoment } from "./humansLeft.ts";
import { recordRoleMoment } from "./moments.ts";
import { convert } from "./infection.ts";
import { isComatose, isHungry, removeStatus } from "./statuses.ts";
import { coupCycle } from "./coup.ts";
import { inactivityCycle, isInactive, markSeen } from "./inactivity.ts";
import { recordStat } from "./stats.ts";
import { hasSkill, withoutSkill } from "./skills.ts";
import { independentSucceeded } from "./modifiers/skills/unconcerned.ts";
import { soil } from "./dirt.ts";
import { rollFloat } from "./rng.ts";
import { cloneState, dayOf, fail, findPlayer, type ActionResult } from "./helpers.ts";

export { dayOf };
import { damage, healDaily } from "./death.ts";
import { endDefacing, logPrivate, pruneLog, withLogActor, withNimbleActor, withNinjaActor } from "./log.ts";
import { recordAction } from "./history.ts";
import { openMushCycle, openMushDay, recordCycleEnd, recordMushAction, recordMushAp } from "./mushLedger.ts";
import { ringMycoAlarms } from "./mycoalarm.ts";
import { triggerRoomTrap, willTriggerRoomTrap } from "./traps.ts";
import { arriveShip } from "./navigation.ts";
import { commsCycle } from "./comms.ts";
import { minigameCycle, minigameDay } from "./minigames.ts";
import { botanyCycle, botanyDay } from "./botany.ts";
import { burnOxygen, rollOxygenSaved } from "./ship.ts";
import { merchantsCycle } from "./merchants.ts";
import { huntersCycle } from "./hunters.ts";
import { knockOffIcarus, onExpedition } from "./expeditions.ts";
import { offShip } from "./patrol.ts";
import { kickInactive, preselectionCycle } from "./preselection.ts";
import { sanityCycle } from "./sanity.ts";
import { neronParticipationCycle } from "./projectEffects.ts";
import { endGame, winnerOnArrival } from "./victory.ts";
import { grantGlory } from "./glory.ts";
import type { Action, GameState, PlayerId, PlayerState } from "./types.ts";
import { hasDrugDispenser, resetDrugDispenser } from "./drugs.ts";
import { changeAP, changeMP, gainMorale, updateMaxValues } from "./adjustStats.ts";
import { statusCycleChange } from "./diseases.ts";

export type { ActionResult };
export { canAct, legalActions, unaffordableActions } from "./actionOptions.ts";
export { createGame, newPlayer, spawnSelectionItems, startInventory } from "./gameInit.ts";
export { affordable, chatPageSource, chatPageView, legalIn, messageView, seatViewFor, sharedPlanetsView, threadsView, viewFor } from "./view.ts";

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
  endByActing(next, actor, { action, def, visibility: def.visibility }, "performed");
  next.apSpentToday += apCounted(next, actor, def, action, cost);
  const moveMp = doorTo(action) !== null ? movementRules(next, actor).mpPerMove : cost.mp;
  actor.ap -= cost.ap;
  actor.mp -= cost.mp;
  if (cost.paidBy) actor.resources[cost.paidBy] -= 1;
  recordStat(next, actor, "ap_spent", cost.ap);
  recordStat(next, actor, "mp_spent", moveMp);
  // Read now: a Transfer changes who is Mush.
  const mushAction = def.mushOnly && actor.role === "mush";
  if (mushAction) recordMushAp(next, cost.ap);
  if (action.type !== "ready" && action.type !== "access") recordStat(next, actor, "actions_performed");
  const room = actor.room;
  const mind = actor.mind;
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
  if (def.recorded && mushAction) recordMushAction(next, action.type, room);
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
  // A Transfer or character swap moved the player, and their cheats, to another body.
  if (actor.mind !== mind) applyCheats(next, next.players.find((p) => p.mind === mind)!);
  // Not once the action has ended the game (the last human killed or converted).
  if (next.phase === "playing" && cycleEndsByReady(next)) advanceCycle(next);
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
 * and ends what they are preoccupied with (`wasAttacked`; owner, 2026-12-25, #861), whether it succeeded or not; an
 * area attack (grenade) does so to everyone else in the room. Covert and private aggressive actions do none of it: the
 * victim leaving the Icarus or bed, or their view changing, would give them away.
 */
function knockOffTarget(next: GameState, def: ActionDef<Action>, action: Action, actor: Readonly<PlayerState>, room: string): void {
  if (def.visibility !== "public" || !def.tagsFor(next, action).includes("aggressive")) return;
  const target = (action as { target?: unknown }).target;
  if (typeof target === "string") {
    const victim = next.players.find((p) => p.id === target);
    if (!victim) return;
    if (victim.boardedIcarus) knockOffIcarus(next, victim);
    wasAttacked(next, victim);
    return;
  }
  if (action.type === "attack") {
    for (const victim of next.players) {
      if (victim.id !== actor.id && victim.room === room) wasAttacked(next, victim);
    }
  }
}

// The summons walk performs live moves through performAction (actions/summon.ts can't import it: an import cycle).
bindPerformAction(performAction);
// Expo Plans do their skill's action through performAction too (expoPlan.ts), for the same reason.
bindExpoPerform(performAction);

/**
 * Switches a development cheat on or off for a player and tops up the stat at once. The server decides whether
 * cheats are allowed at all; the rules only apply them. A ship-wide cheat (`SHIP_CHEATS`) switches for every seat, so
 * anyone can turn off what someone else turned on, and every player's checkbox shows what the ship is doing.
 */
export function setCheat(state: GameState, playerId: PlayerId, cheat: Cheat, on: boolean): ActionResult {
  if (state.phase !== "playing") return fail("game_over");
  if (!findPlayer(state, playerId)) return fail("unknown_player");
  const next = cloneState(state);
  const p = findPlayer(next, playerId)!;
  for (const seat of SHIP_CHEATS.includes(cheat) ? next.players : [p]) {
    seat.cheats = seat.cheats.filter((c) => c !== cheat);
    if (on) seat.cheats.push(cheat);
  }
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
  else if (role === "human") {
    if (p.role === "mush" && p.alive) {
      recordHumansMoment(next, p, "cured");
      recordRoleMoment(next, p, "cured");
    }
    makeHuman(p, next.cycle);
  }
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
  recordCycleEnd(state, daedalusRooms(state));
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
      delete p.fungalVisionToday;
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
    minigameDay(state);
  } else {
    minigameCycle(state);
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
  if (newDay) {
    state.apSpentToday = 0;
    openMushDay(state);
  }
  openMushCycle(state);
}
