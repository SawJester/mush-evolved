// Steering the Daedalus from the Command terminal (owner, 2026-10-22, the wiki's Terminal de Commandement): the ship faces
// one of the planets' four directions, the Commander turns it and sends it some distance that way, and arriving where a
// known planet lies puts it in orbit. `GameState.navigation`; the actions are actions/turn_ship.ts, travel.ts and
// leave_orbit.ts.
import { neronAnnounce } from "./chat.ts";
import { recordPublicMoment } from "./moments.ts";
import { isBrokenIn } from "./equipment.ts";
import { grantGlory } from "./glory.ts";
import { logPrivate } from "./log.ts";
import { PLANET_DIRECTIONS, planetPicture, type PlanetDirection } from "./planets.ts";
import { hasTitleAccess } from "./titles.ts";
import { ensureOrbitEntry } from "./sharedPlanets.ts";
import { recordShipStat } from "./stats.ts";
import type { GameState, Planet, PlayerId, PlayerState, PlayerView } from "./types.ts";

export type TurnSide = "left" | "right";
export const TURN_SIDES: readonly TurnSide[] = ["left", "right"];
export const isTurnSide = (value: unknown): value is TurnSide => TURN_SIDES.some((side) => side === value);

/** The heading after a quarter turn. `PLANET_DIRECTIONS` runs north, west, south, east: anticlockwise, so left is the next one. */
export function turned(heading: PlanetDirection, side: TurnSide): PlanetDirection {
  const i = PLANET_DIRECTIONS.indexOf(heading);
  const n = PLANET_DIRECTIONS.length;
  return PLANET_DIRECTIONS[(i + (side === "left" ? 1 : n - 1)) % n]!;
}

/** The lateral reactor (ROTATIONAL_REACTOR, Motor Room) that makes each turn (owner, 2026-11-08): reac_a turns left, reac_b right. */
export const TURN_REACTORS: Readonly<Record<TurnSide, string>> = { left: "MOTOR_ROOM:reac_a", right: "MOTOR_ROOM:reac_b" };

/** Whether the ship can turn this way: its lateral reactor is not broken (owner, 2026-11-08). */
export const canTurn = (state: Readonly<GameState>, side: TurnSide): boolean => !isBrokenIn(state, "MOTOR_ROOM", TURN_REACTORS[side]);

/** The Emergency reactor (Motor Room) the ship needs to travel (owner, 2026-11-08). */
export const TRAVEL_REACTOR = "MOTOR_ROOM:EMERGENCY_REACTOR";

/** Whether the ship can travel: its Emergency reactor is not broken (owner, 2026-11-08). Turning and leaving orbit are unaffected. */
export const canTravel = (state: Readonly<GameState>): boolean => !isBrokenIn(state, "MOTOR_ROOM", TRAVEL_REACTOR);

/** Whether this player may steer: the Commander (Mush included), or whoever `hasTitleAccess` lets through. */
export const canSteer = (state: Readonly<GameState>, player: Readonly<PlayerState>): boolean => hasTitleAccess(state, player, "commander");

/** The planet at this position, whoever found it. */
export function planetAt(state: Readonly<GameState>, direction: PlanetDirection, distance: number): [owner: PlayerId, planet: Planet] | null {
  for (const [owner, planets] of Object.entries(state.planets)) {
    const planet = planets.find((p) => p.direction === direction && p.distance === distance);
    if (planet) return [owner, planet];
  }
  return null;
}

/** The picture of the planet the ship orbits (public, cosmetic: `planetPicture`), or null out of orbit. */
export function orbitPicture(state: Readonly<GameState>): number | null {
  const id = state.navigation.orbit;
  const planet = id === null ? undefined : Object.values(state.planets).flat().find((p) => p.id === id);
  return planet ? planetPicture(planet) : null;
}

/**
 * The orbited planet's name, public to everyone once the ship is in orbit (owner, 2026-10-31), or null out of orbit.
 * `orbit` is set only at the arrival (`arriveShip`), so the destination's name isn't sent while the ship travels. Only
 * the name: its sectors and its finder stay private. (A shared entry for the destination stays applicable when the
 * others go stale, which shows the crew that entry and who shared it: accepted, sharedPlanets.ts.)
 */
export function orbitName(state: Readonly<GameState>): string | null {
  const id = state.navigation.orbit;
  return (id === null ? undefined : Object.values(state.planets).flat().find((p) => p.id === id))?.name ?? null;
}

/** Whether the ship is between one place and the next (owner, 2026-10-29): the Command terminal, scanning and patrol takeoff wait for the arrival. */
export const isTraveling = (state: Readonly<GameState>): boolean => state.navigation.arriving !== null;

/**
 * End a jump in progress (owner, 2026-10-29), at the cycle change: the ship arrives, in the orbit of the planet it was
 * heading for, if any. Everyone learns of an orbit; its finder alone learns which planet. Does nothing when not traveling.
 */
export function arriveShip(state: GameState): void {
  const arriving = state.navigation.arriving;
  if (!arriving) return;
  state.navigation.arriving = null;
  recordShipStat(state, "jumps_completed");
  if (arriving.planet === null) return;
  const owner = Object.keys(state.planets).find((id) => state.planets[id]!.some((p) => p.id === arriving.planet));
  const planet = owner === undefined ? undefined : state.planets[owner]!.find((p) => p.id === arriving.planet);
  if (owner === undefined || !planet) return;
  state.navigation.orbit = planet.id;
  ensureOrbitEntry(state, planet); // #675: the orbited planet's Astrophysics entry and thread
  recordShipStat(state, "planets_orbited");
  neronAnnounce(state, "shipInOrbit");
  recordPublicMoment(state, "orbited");
  logPrivate(state, owner, "orbitingPlanet", { planet: planet.name });
  grantGlory(state, "NEW_PLANET", "humans"); // #544
  // #548: Frieda's, and Jin Su's while he is Commander.
  grantGlory(state, "PLANET_FINDER", "all");
  const commander = state.titles.commander;
  if (commander !== null) grantGlory(state, "FAST_FORWARD", commander);
}

/** Ship navigation state (`PlayerView.navigation`). */
export function navigationView(
  state: Readonly<GameState>,
  { seesHeading, readsAstrophysics }: { seesHeading: boolean; readsAstrophysics: boolean },
): PlayerView["navigation"] {
  const orbitShared = readsAstrophysics && state.navigation.orbit !== null ? state.sharedPlanets.find((e) => e.planet === state.navigation.orbit)?.id : undefined;
  return {
    orbiting: state.navigation.orbit !== null,
    traveling: state.navigation.arriving !== null,
    orbitPicture: orbitPicture(state),
    orbitName: orbitName(state),
    ...(orbitShared !== undefined && { orbitShared }),
    heading: seesHeading ? state.navigation.heading : null,
    lastTurn: state.navigation.lastTurn,
  };
}
