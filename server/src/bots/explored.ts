// What bots know about explored sectors (especially the Commander, for `leave_orbit`): every finished expedition's
// report is published under its planet's entry in the Astrophysics feature (owner, 2026-12-09, #676), and bots read
// the explored sectors straight from `view.sharedPlanets[].reports`. Only readers of that feature (an iTrackie) see them.

import { PLANET_TAGS, type ExpeditionEvent, type PlayerView } from "@mush2/shared";
import { activeSharedPlanet } from "./planetShare.ts";

/** The sector tags an expedition actually explored (landing and `again` events leave the sector unexplored). */
export function exploredSectors(events: readonly ExpeditionEvent[]): string[] {
  return events
    .filter((e) => e.sector !== "LANDING" && e.kind !== "again" && Object.hasOwn(PLANET_TAGS, e.sector))
    .map((e) => e.sector);
}

/** The sector tags the reports published under `planet`'s entries (by name) explored, oldest report first. */
export const exploredOn = (view: PlayerView, planet: string): string[] =>
  view.sharedPlanets.filter((e) => e.name === planet).flatMap((e) => e.reports.flatMap((r) => exploredSectors(r.events)));

/**
 * Whether every sector of the orbited planet is explored, as far as this bot knows (#417): the explored sectors in
 * published reports against the planet's sector count, from the bot's own copy of the planet or its active entry.
 * `null` when not in orbit or the planet's sectors aren't known to the bot.
 */
export function orbitExplored(view: PlayerView): boolean | null {
  const name = view.navigation.orbitName;
  if (!view.navigation.orbiting || !name) return null;
  const own = view.planets.find((p) => p.orbited || p.name === name);
  const shared = activeSharedPlanet(view);
  const count = own?.sectors.length ?? (shared?.name === name ? shared.sectors.length : null);
  if (count === null) return null;
  return exploredOn(view, name).length >= count;
}
