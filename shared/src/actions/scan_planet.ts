import { Action, isString } from "./action.ts";
import { isBrokenIn } from "../equipment.ts";
import { dayOf } from "../helpers.ts";
import { LIQUID_MAP_ITEM } from "../itemIds.ts";
import { isWorking, itemsIn } from "../items.ts";
import { grantGlory } from "../glory.ts";
import { logPrivate, logPublic } from "../log.ts";
import { isTraveling } from "../navigation.ts";
import { astroTerminalsHere, freePositions, generatePlanet, pickPosition, pickSeekSector, planetsOf, sizeRangeOn } from "../planets.ts";
import { projectActive } from "../projects.ts";
import { roll } from "../rng.ts";
import { recordStat } from "../stats.ts";
import type { GameState, Planet, PlayerState } from "../types.ts";

export type ScanPlanetActionData = { type: "scan_planet"; equipment: string };

/**
 * Scan for a planet at the Astro terminal (owner, 2026-10-19, docs/plans/archive/astro.md): 3 AP, 80% success (50% while the Planet scanner is broken; owner, 2026-11-08), and each failed scan
 * in a row multiplies the player's next chance by 1.25 until a success resets it. A found planet is the scanner's alone
 * (`GameState.planets`), at most 2 each, at a direction and distance no other planet on the ship holds, sized by the day
 * (owner, 2026-10-22; planets.ts), and never while the ship is in orbit. Living, not-dirty players, Mush included. The room log says only that someone scanned,
 * success or not (but see the maps below); the scanner learns the result and the planet's name privately.
 * Magellan Liquid Maps (owner, 2026-11-29): each working one lying visible on the Bridge floor (`config.liquidMap.room`)
 * reveals its own roll of `config.liquidMap.sectors` (1 or 2) of the found planet's sectors, picked like an analysis.
 * When one does, a public line says so, which tells the room this scan found a planet (owner, 2026-12-26, #869).
 */
export class ScanPlanetAction extends Action<ScanPlanetActionData> {
  override terminal = true;

  constructor() {
    super("scan_planet", { equipment: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.astro.scan.cost.ap, mp: 0 };
  }

  override getSuccessChance(state: Readonly<GameState>): number {
    const { chance, brokenScannerChance } = state.config.astro.scan;
    if (isBrokenIn(state, "MOTOR_ROOM", "MOTOR_ROOM:PLANET_SCANNER")) return brokenScannerChance;
    const bonus = projectActive(state, "QUANTUM_SENSORS") ? state.config.project.quantumSensors.scanChanceBonus : 0;
    return Math.min(1, chance + bonus);
  }

  override getFailureMultiplier(state: Readonly<GameState>): number {
    return state.config.astro.scan.failureMultiplier;
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): ScanPlanetActionData[] {
    return astroTerminalsHere(state, player.room).map((terminal) => ({ type: "scan_planet", equipment: terminal.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: ScanPlanetActionData): string | null {
    if (!astroTerminalsHere(state, player.room).some((terminal) => terminal.id === target.equipment)) return "cant_scan";
    if (planetsOf(state, player.id).length >= state.config.astro.maxPlanets) return "too_many_planets";
    if (freePositions(state).length === 0) return "no_free_position";
    // Not while in orbit (owner, 2026-10-22, the wiki): leave it first.
    if (state.navigation.orbit !== null) return "in_orbit";
    if (isTraveling(state)) return "traveling";
    if (player.statuses.includes("dirty")) return "dirty";
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: ScanPlanetActionData): void {
    const [position, rng] = pickPosition(state.rng, freePositions(state), state.config.astro.distance);
    const [planet, next] = generatePlanet(rng, `planet-${state.nextPlanetId++}`, position!, sizeRangeOn(state.config.astro, dayOf(state).day));
    state.rng = next;
    const revealed = revealWithMaps(state, planet);
    state.planets[player.id] = [...planetsOf(state, player.id), planet];
    recordStat(state, player, "planets_scanned");
    recordStat(state, player, "sectors_revealed", revealed);
    logPublic(state, player.room, "scannedPlanets", { name: player.character });
    logPrivate(state, player.id, "planetFound", { planet: planet.name });
    // Public (owner, 2026-12-26, #869), though it tells the room the scan found a planet.
    if (revealed > 0) logPublic(state, player.room, "liquidMapHelped", { name: player.character });
    grantGlory(state, "PLANET_SEARCHER", player.id); // #548: Frieda's
  }

  override fail(state: GameState, player: PlayerState, target: ScanPlanetActionData): void {
    logPublic(state, player.room, "scannedPlanets", { name: player.character });
    logPrivate(state, player.id, "planetNotFound");
  }
}

/** The Magellan Liquid Maps' sectors on a newly found planet (`ScanPlanetAction`). Mutates a state the caller already cloned. */
function revealWithMaps(state: GameState, planet: Planet): number {
  const { room, sectors } = state.config.liquidMap;
  const maps = itemsIn(state, { kind: "room", id: room }).filter((i) => i.type === LIQUID_MAP_ITEM && isWorking(i) && i.hiddenBy === undefined).length;
  let revealed = 0;
  for (let m = 0; m < maps; m++) {
    for (let n = roll(state, sectors); n > 0; n--) {
      const [index, rng] = pickSeekSector(state.rng, planet);
      state.rng = rng;
      if (index === null) return revealed;
      planet.sectors[index]!.known = true;
      revealed++;
    }
  }
  return revealed;
}
