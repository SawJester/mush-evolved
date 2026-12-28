// Hunters and space combat, first pass (owner, 2026-10-24, #208; docs/plans/archive/space-combat.md). A server-only point pool
// starts with the ship (after its opening wave) and grows each cycle change; a 20% roll spends it on a wave of hunters.
// Each hunter takes one action a cycle: pick the ship as its target, or shoot at it (never during pre-selection). The crew
// shoots back from the six turrets (actions/turret_attack.ts) and patches the hull (actions/repair_hull.ts). At 0 hull
// the Daedalus explodes and everyone aboard dies. Hunters also aim at patrol ships in flight (docs/plans/archive/patrol.md,
// phase 4): at 0 armor a ship is destroyed for good and its pilot dies, as when the Daedalus jumps with ships out.
// Destroyed hunters and ships leave debris in space (`state.space`, phase 5), which patrol ships collect
// (actions/collect_scrap.ts) until the Daedalus jumps.
// Other kinds (owner, 2026-11-12, #388; eMush's numbers in `config.hunters.types`): a wave draws its kinds by weight; the
// Arack stops the ship from jumping (actions/travel.ts, leave_orbit.ts), the D1000 acts three times a cycle and its
// armor takes 1 off each hit it receives, every Trax follows a jump, and the asteroid doesn't shoot but hits the
// Daedalus for its hp once its countdown runs out. The pirate ship (owner, 2026-12-06) doesn't shoot either: once its
// countdown runs out it puts pirates aboard in a bay (`boardingCycle`, hostiles.ts) and stays until no pirates are left aboard (`crewGone`).

import { neronAnnounce } from "./chat.ts";
import { recordPublicMoment } from "./moments.ts";
import { killPlayer } from "./death.ts";
import { scaleByActivity } from "./difficulty.ts";
import { newItemId, sameContainer } from "./items.ts";
import { isItemTypeId } from "./itemTypes.ts";
import { logPrivate, logPublic } from "./log.ts";
import { merchantsInSpace } from "./merchants.ts";
import { followingHuntersShare, hunterPointsPerCycle, waveShrinkChance } from "./modifiers.ts";
import { isSpacePlace, type PatrolShip, patrolShip, rechargePatrolShips, shipsInFlight } from "./patrol.ts";
import { projectActive } from "./projects.ts";
import { RESEARCH_COMPLETE } from "./research.ts";
import { roll, rollFloat, rollInt, rollShuffle, rollWeighted } from "./rng.ts";
import { damageShip, plasmaShieldActive } from "./ship.ts";
import { signalName } from "./signals.ts";
import { hasSkill } from "./skills.ts";
import { recordShipStat, recordStat } from "./stats.ts";
import { type DebrisTable, type DeepReadonly, type GameState, HUNTER_TYPES, type Hunter, type HunterTarget, type HunterType, type PlayerState, type PlayerView } from "./types.ts";
import { endGame } from "./victory.ts";

export const TURRET_EQUIPMENT = "TURRET_COMMAND";

/** An empty pool, before the opening wave. */
export const newHunters = (): GameState["hunters"] => ({ points: 0, since: null, list: [], nextId: 1 });

/**
 * Starts the hunters when the ship starts (`createGame`, with or without pre-selection; owner, 2026-11-28): a one-time
 * opening wave of `openingWave` plain hunters, paid from `points.start` like eMush, and the wave pool. `selectMush`
 * calls it too, for a pre-selection ship stored before the opening wave existed; a no-op once started.
 */
export function startHunters(state: GameState): void {
  if (state.hunters.since !== null) return;
  state.hunters.since = state.cycle;
  const count = state.config.hunters.openingWave;
  state.hunters.points = Math.max(0, state.config.hunters.points.start - count * state.config.hunters.types.hunter.cost);
  if (count <= 0) return;
  for (let i = 0; i < count; i++) state.hunters.list.push(newHunter(state, "hunter"));
  recordShipStat(state, "hunters_arrived", count);
  neronAnnounce(state, "hunterWave", { count });
  recordPublicMoment(state, "hunterWave");
}

/** Turrets in the player's room. */
export function turretsHere(state: Readonly<GameState>, player: Readonly<PlayerState>) {
  return (state.equipment[player.room] ?? []).filter((equipment) => equipment.type === TURRET_EQUIPMENT);
}

/** Every turret on the ship. */
export function allTurrets(state: Readonly<GameState>) {
  return Object.values(state.equipment).flatMap((list) => list.filter((equipment) => equipment.type === TURRET_EQUIPMENT));
}

/** A broken turret shows 0 and keeps its own charges for when it is repaired (owner, 2026-10-25). */
export const turretCharges = (state: Readonly<GameState>, turret: string): number =>
  allTurrets(state).some((t) => t.id === turret && t.broken) ? 0 : state.turrets[turret] ?? state.config.turrets.charges;

/** Charges each working turret regains per cycle: doubled once Inverted pulsator (`TURRET_EXTRA_FIRERATE`) is complete. */
export function turretRechargePerCycle(state: Readonly<Pick<GameState, "config" | "projects" | "bios">>): number {
  const base = state.config.turrets.rechargePerCycle;
  return projectActive(state, "TURRET_EXTRA_FIRERATE") ? base * state.config.project.turretExtraFirerate.rechargeMultiplier : base;
}

/** A new hunter of a kind, at full hp and with no target yet. Mutates a state the caller already cloned. */
export function newHunter(state: GameState, type: HunterType): Hunter {
  const kind = state.config.hunters.types[type];
  return { id: `hunter-${state.hunters.nextId++}`, type, hp: kind.hp, hitChance: kind.hitChance, target: null, countdown: kind.countdown };
}

/** Is an Arack around? It stops the ship from travelling or leaving orbit (owner, 2026-11-12, #388; eMush). */
export const arackAround = (state: Readonly<GameState>): boolean => state.hunters.list.some((h) => h.type === "spider");

/** Hunters that shoot: every kind but the asteroid, which only counts down (eMush's `getAllExceptType(ASTEROID)`). */
export const shootingHunters = (state: Readonly<GameState>): number => state.hunters.list.filter((h) => state.config.hunters.types[h.type].actions > 0).length;

/**
 * Takes `amount`, less the hunter's armor (the D1000's 1), off its hp; at 0 it is destroyed (removed) and leaves debris
 * in space, with any loot it holds (a pirate ship's). Returns whether it was. Mutates a state the caller already cloned.
 */
export function damageHunter(state: GameState, id: string, amount: number, byPlayer = false): boolean {
  const hunter = state.hunters.list.find((h) => h.id === id);
  if (!hunter) return false;
  hunter.hp = Math.max(0, hunter.hp - Math.max(0, amount - state.config.hunters.types[hunter.type].armor));
  if (hunter.hp > 0) return false;
  state.hunters.list = state.hunters.list.filter((h) => h.id !== id);
  if (hunter.type === "asteroid") {
    if (!byPlayer) recordShipStat(state, "asteroids_destroyed");
  } else {
    recordShipStat(state, "hunters_destroyed");
  }
  dropDebris(state, state.config.hunters.types[hunter.type].debris);
  // A pirate ship's loot floats free too, for patrol ships to scrap (owner, 2026-12-06).
  if (hunter.loot) state.space.push(...hunter.loot);
  return true;
}

/**
 * Leaves wreckage in space from `table` (owner, 2026-11-21, #422: eMush's table per hunter kind): a weighted piece
 * count, then a weighted item type for each piece.
 */
export function dropDebris(state: GameState, table: DeepReadonly<DebrisTable>): void {
  const { count, types } = table;
  const kinds = Object.keys(types).filter(isItemTypeId);
  const weights = kinds.map((kind) => types[kind]!);
  for (let i = rollWeighted(state, count); i > 0; i--) state.space.push({ id: newItemId(state), type: kinds[rollWeighted(state, weights)]! });
}

/**
 * Points the pool gains at a cycle change on `day`: day + 6, +1 from day 5, +2 instead from day 10 (eMush's hard and
 * very hard modes), scaled by the activity overload (difficulty.ts, #241) and then through the crew's hooks.
 */
export function huntersPerCyclePoints(state: Readonly<GameState>, day: number): number {
  const { perCycle, hardFromDay, hardBonus, veryHardFromDay, veryHardBonus } = state.config.hunters.points;
  const bonus = day >= veryHardFromDay ? veryHardBonus : day >= hardFromDay ? hardBonus : 0;
  return hunterPointsPerCycle(scaleByActivity(day + perCycle + bonus, state), state);
}

/**
 * At each cycle change, once the hunters started: the hunters act (holding fire during pre-selection), turrets and docked
 * patrol ships recharge, the shield regenerates, the pool grows, and maybe a wave arrives. `day` is the day the new cycle
 * belongs to. Mutates a state the caller already cloned.
 */
export function huntersCycle(state: GameState, day: number): void {
  const { hunters } = state;
  if (state.phase !== "playing" || hunters.since === null) return;
  huntersAct(state);
  if (state.ship.hull === 0) {
    destroyShip(state);
    return;
  }
  const recharge = turretRechargePerCycle(state);
  for (const turret of allTurrets(state).filter((t) => !t.broken)) {
    const charges = Math.min(state.config.turrets.charges, turretCharges(state, turret.id) + recharge);
    if (charges >= state.config.turrets.charges) delete state.turrets[turret.id];
    else state.turrets[turret.id] = charges;
  }
  rechargePatrolShips(state);
  const shield = state.config.ship.plasmaShield;
  if (plasmaShieldActive(state)) state.ship.plasmaShield = Math.min(shield.max, state.ship.plasmaShield + shield.regen);
  hunters.points += huntersPerCyclePoints(state, day);
  spawnWave(state, day);
}

/**
 * Each hunter's actions, as many as its kind has (the D1000's 3): pick a target, or shoot at it. An asteroid instead
 * counts down, and at 0 hits the Daedalus (`asteroidImpact`); a pirate ship counts down, and at 0 boards
 * (`boardingCycle` in hostiles.ts, run right after: importing hostiles.ts here would make an import cycle).
 * A pirate ship that has boarded leaves once no pirates are left aboard (`crewGone`), with a NERON announcement and no
 * debris.
 */
function huntersAct(state: GameState): void {
  for (const hunter of [...state.hunters.list]) {
    if (state.ship.hull === 0 || state.phase !== "playing") return;
    if (!state.hunters.list.some((h) => h.id === hunter.id)) continue;
    if (crewGone(state, hunter)) {
      state.hunters.list = state.hunters.list.filter((h) => h.id !== hunter.id);
      recordShipStat(state, "hunters_escaped");
      neronAnnounce(state, "pirateShipLeft");
      continue;
    }
    if (hunter.countdown !== null) {
      hunter.countdown = Math.max(0, hunter.countdown - 1);
      // A boarding kind waits at 0 for `boardingCycle` (hostiles.ts) to put its party aboard.
      if (hunter.countdown === 0 && !state.config.hunters.types[hunter.type].boarding) asteroidImpact(state, hunter);
      continue;
    }
    for (let i = 0; i < state.config.hunters.types[hunter.type].actions; i++) {
      if (state.ship.hull === 0 || state.phase !== "playing") return;
      if (!state.hunters.list.some((h) => h.id === hunter.id)) break;
      hunterAction(state, hunter);
    }
  }
}

/**
 * One action: pick a target, or shoot at it. A hit on the Daedalus or a teammate hunter (Meridon scrambler) makes it
 * pick again; a hit on a patrol ship (its kind's damage in armor, a line in the ship's room for its pilot; owner,
 * 2026-10-28) keeps its aim until the ship is gone. During pre-selection it aims but holds its fire (owner, 2026-11-28).
 */
function hunterAction(state: GameState, hunter: Hunter): void {
  const config = state.config.hunters;
  const kind = config.types[hunter.type];
  if (hunter.target?.kind === "hunter") {
    const targetId = hunter.target.id;
    if (!state.hunters.list.some((h) => h.id === targetId)) hunter.target = null;
  }
  if (hunter.target === null) {
    hunter.target = pickTarget(state, hunter);
    return;
  }
  if (state.preselection) return;
  if (rollFloat(state) >= hunter.hitChance) {
    hunter.hitChance = Math.min(1, hunter.hitChance + config.missBonus);
    return;
  }
  hunter.hitChance = kind.hitChance;
  const amount = roll(state, kind.damage);
  if (hunter.target.kind === "ship") {
    damageShip(state, amount, "hunter");
    hunter.target = null;
    return;
  }
  if (hunter.target.kind === "hunter") {
    damageHunter(state, hunter.target.id, amount);
    hunter.target = null;
    return;
  }
  const ship = patrolShip(hunter.target.id)!;
  const shipState = state.patrolShips[ship.id]!;
  shipState.armor = Math.max(0, shipState.armor - amount);
  logPublic(state, ship.id, "hunterHitPatrol", { room: ship.id, armor: amount });
  if (shipState.armor === 0) destroyPatrolShip(state, ship, "patrolDestroyed");
}

/**
 * An asteroid's countdown ran out (owner, 2026-11-12, #388): it hits the Daedalus for its hp, through the shield like
 * any hit, and is gone. Like eMush, its debris is left in space as if shot down (owner, 2026-11-21, #422). NERON tells
 * the whole crew.
 */
function asteroidImpact(state: GameState, asteroid: Hunter): void {
  state.hunters.list = state.hunters.list.filter((h) => h.id !== asteroid.id);
  recordShipStat(state, "asteroids_hit");
  damageShip(state, asteroid.hp, "asteroid");
  dropDebris(state, state.config.hunters.types.asteroid.debris);
  neronAnnounce(state, "asteroidImpact");
  recordPublicMoment(state, "asteroidImpact");
}

/**
 * Whether a hunter that boards has done so and no hostile of its boarding kind is left aboard (owner, 2026-12-06): any
 * pirate counts, not only the ones it brought. Dead and departed pirates are gone from `state.hostiles` alike.
 */
function crewGone(state: Readonly<GameState>, hunter: Readonly<Hunter>): boolean {
  const boarding = state.config.hunters.types[hunter.type].boarding;
  return boarding !== null && hunter.countdown === null && !state.hostiles.some((h) => h.kind === boarding.hostile);
}

/**
 * With Meridon scrambler (`FUNGUS_SCRAMBLER`), a 20% chance to aim at another shooting hunter (not self, not an
 * asteroid); otherwise eMush's order: a patrol ship in flight (15%, one at random), else the Daedalus.
 */
function pickTarget(state: GameState, hunter: Readonly<Hunter>): HunterTarget {
  if ((state.research.FUNGUS_SCRAMBLER ?? 0) >= RESEARCH_COMPLETE) {
    const teammates = state.hunters.list.filter((h) => h.id !== hunter.id && state.config.hunters.types[h.type].actions > 0);
    if (teammates.length > 0 && rollFloat(state) < state.config.hunters.meridonScramblerChance) {
      return { kind: "hunter", id: teammates[rollInt(state, teammates.length)]!.id };
    }
  }
  const flying = shipsInFlight(state);
  if (flying.length > 0 && rollFloat(state) < state.config.hunters.patrolTargetChance) return { kind: "patrol", id: flying[rollInt(state, flying.length)]!.id };
  return { kind: "ship" };
}

/** Hunters aiming at `ship` aim at `to` instead: the Daedalus when it lands (eMush), a new pick when it is destroyed. */
export function retargetHunters(state: GameState, ship: PatrolShip, to: HunterTarget | null): void {
  for (const hunter of state.hunters.list) if (hunter.target?.kind === "patrol" && hunter.target.id === ship.id) hunter.target = to;
}

/**
 * Hunters aiming at `ship` pick another target at once (owner, 2026-11-09, #359): it landed on a planet, out of their
 * reach (`shipsInFlight` leaves it out). Mutates a cloned state.
 */
export function retargetNow(state: GameState, ship: PatrolShip): void {
  for (const hunter of state.hunters.list) if (hunter.target?.kind === "patrol" && hunter.target.id === ship.id) hunter.target = pickTarget(state, hunter);
}

/**
 * A patrol ship is destroyed for good (owner, 2026-10-28): NERON tells the whole crew (`key` says how: shot down, or left
 * behind by a jump), and everyone aboard dies, since there are no spacesuits yet. Everything in the wreck, their bodies
 * and belongings too, floats off as debris (phase 5), except a drone that was flying it, which is destroyed for good
 * (owner, 2026-12-27, #415). Mutates a state the caller already cloned.
 */
export function destroyPatrolShip(state: GameState, ship: PatrolShip, key: "patrolDestroyed" | "patrolLost"): void {
  const shipState = state.patrolShips[ship.id]!;
  shipState.destroyed = true;
  shipState.armor = 0;
  recordShipStat(state, "patrol_ships_lost");
  retargetHunters(state, ship, null);
  neronAnnounce(state, key, { room: ship.id });
  for (const p of state.players) if (p.alive && p.room === ship.id) killPlayer(state, p, key === "patrolLost" ? "abandoned" : "space_battle");
  const wreck = { kind: "room", id: ship.id } as const;
  state.items = state.items.filter((i) => i.drone?.flight?.ship !== ship.id);
  for (const { at: _at, hiddenBy: _hiddenBy, installed: _installed, spot: _spot, ...item } of state.items.filter((i) => sameContainer(i.at, wreck))) state.space.push(item);
  state.items = state.items.filter((i) => !sameContainer(i.at, wreck));
}

/**
 * The Daedalus jumps (travel or leaving orbit): each ship a player took out is lost with its pilot (owner, 2026-10-24, answer 5), and
 * the debris around the ship, the wrecks' included, is left behind. Ships flown by drones, and with
 * Magnetic net the others too, were already pulled aboard (`pullShipsAboard`, actions/land.ts), so only the debris goes.
 */
export function loseShipsInFlight(state: GameState): void {
  for (const ship of shipsInFlight(state)) destroyPatrolShip(state, ship, "patrolLost");
  abandonSpace(state);
  state.space = [];
}

/**
 * The Daedalus jumps: everyone out in space after ejecting dies there (owner, 2026-12-18, #390), the same death as being
 * left behind by a jump, and what they carried (and their bodies) is gone with them. Mutates a cloned state.
 */
function abandonSpace(state: GameState): void {
  for (const p of state.players) if (p.alive && isSpacePlace(p.room)) killPlayer(state, p, "abandoned");
  state.items = state.items.filter((i) => !(i.at.kind === "room" && isSpacePlace(i.at.id)));
}

/** Kinds a wave on `day` may draw at all: a weight above 0 and `fromDay` reached. */
const drawable = (state: Readonly<GameState>, day: number): HunterType[] =>
  HUNTER_TYPES.filter((type) => state.config.hunters.types[type].weight > 0 && day >= state.config.hunters.types[type].fromDay);

/**
 * The 20% roll, once the pool can pay for its cheapest kind. On a hit, hunters are drawn one at a time by weight among
 * the kinds still affordable and under their per-wave cap (owner, 2026-11-12, #388; eMush), until none is left; the
 * remainder is carried over, and NERON tells the crew.
 */
function spawnWave(state: GameState, day: number): void {
  const { hunters } = state;
  const config = state.config.hunters;
  const kinds = drawable(state, day);
  if (!kinds.some((type) => config.types[type].cost <= hunters.points)) return;
  if (config.waveChance <= 0 || rollFloat(state) >= config.waveChance) return;
  const wave: HunterType[] = [];
  for (;;) {
    const open = kinds.filter((type) => {
      const kind = config.types[type];
      return kind.cost <= hunters.points && (kind.maxPerWave === null || wave.filter((t) => t === type).length < kind.maxPerWave);
    });
    if (open.length === 0) break;
    // One kind left needs no roll, so a wave of plain hunters (before day 5) draws nothing.
    const type = open.length === 1 ? open[0]! : open[rollWeighted(state, open.map((t) => config.types[t].weight))]!;
    hunters.points -= config.types[type].cost;
    wave.push(type);
  }
  let size = wave.length;
  // Space Tactics (owner, 2026-10-25): the points are spent in full; the hunters that don't come are rounded down, the last drawn first.
  const shrinkChance = waveShrinkChance(state);
  if (shrinkChance > 0) {
    if (rollFloat(state) < shrinkChance) size -= Math.floor(wave.length * state.config.spaceTactics.shrink);
  }
  // Only Space Tactics shrinks a wave: each living holder counts every hunter that didn't come (#762).
  // Each is told privately (#868).
  if (size < wave.length) {
    for (const p of state.players) {
      if (!p.alive || !hasSkill(p, "space_tactics")) continue;
      recordStat(state, p, "skill_space_tactics_hunters_avoided", wave.length - size);
      logPrivate(state, p.id, "spaceTacticsWorked", { skill: "space_tactics" });
    }
  }
  const spawned = wave.slice(0, size);
  for (const type of spawned) hunters.list.push(newHunter(state, type));
  const asteroids = spawned.filter((t) => t === "asteroid").length;
  const nonAsteroids = spawned.length - asteroids;
  if (nonAsteroids > 0) recordShipStat(state, "hunters_arrived", nonAsteroids);
  if (asteroids > 0) recordShipStat(state, "asteroids_arrived", asteroids);
  neronAnnounce(state, "hunterWave", { count: size });
  recordPublicMoment(state, "hunterWave");
}

/**
 * The ship jumps (travel or leaving orbit; owner, 2026-10-24, #240): half the plain hunters and Aracks, rounded up,
 * follow, every Trax follows, and asteroids and D1000s never do (owner, 2026-11-12, #388); the rest are lost. The
 * followers in the half are picked at random. All of them keep their hp, cost the pool nothing, and lose their aim, so
 * they pick the ship again before they next shoot. Mutates a state the caller already cloned.
 */
export function huntersFollow(state: GameState): void {
  const { list } = state.hunters;
  const { types } = state.config.hunters;
  const share = list.filter((h) => types[h.type].follows === "share");
  const count = Math.ceil(followingHuntersShare(state.config.hunters.followShare, state) * share.length);
  const kept = new Set([...list.filter((h) => types[h.type].follows === "all"), ...rollShuffle(state, share).slice(0, count)]);
  state.hunters.list = list.filter((h) => kept.has(h));
  const escaped = list.filter((h) => !kept.has(h));
  const asteroidsEscaped = escaped.filter((h) => h.type === "asteroid").length;
  const huntersEscaped = escaped.length - asteroidsEscaped;
  if (huntersEscaped > 0) recordShipStat(state, "hunters_escaped", huntersEscaped);
  if (asteroidsEscaped > 0) recordShipStat(state, "asteroids_escaped", asteroidsEscaped);
  for (const hunter of state.hunters.list) {
    hunter.target = null;
    hunter.hitChance = types[hunter.type].hitChance;
  }
}

/**
 * Hull 0: the Daedalus explodes and everyone aboard dies. Like any death of the last human it's a Mush win, with its
 * own ending (owner, 2026-10-24); the game ends first so killPlayer doesn't end it as `humans_dead`.
 */
export function destroyShip(state: GameState): void {
  neronAnnounce(state, "shipDestroyed");
  endGame(state, "mush", "ship_destroyed");
  for (const p of state.players) killPlayer(state, p, "daedalus_destroyed");
}

/** Space threats and turret state (`PlayerView.hunters`); `gunner` gates per-hunter, merchant, turret and gunner details. */
export function huntersView(state: Readonly<GameState>, gunner: boolean): PlayerView["hunters"] {
  return {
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
  };
}
