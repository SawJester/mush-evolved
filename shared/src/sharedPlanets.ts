// ---- Shared planets ----------------------------------------------------------
// Sharing a planet in the Astrophysics feature (owner, 2026-10-31, docs/rules/rules-design.md "Sharing planets"). At the
// Astro terminal, a living player with an iTrackie posts free text about one of their own planets. The text is never
// parsed: it may say anything, lies and mistakes included. Each planet gets one entry, which is also a discussion
// thread with the Astrophysics feature's access (chat.ts). Entries are never removed, only marked no longer applicable
// when the planet is lost. Like chat, this is not an Action, and the server moderates the text first.
// Structured shares (owner, 2026-11-19, docs/plans/archive/expedition-ui.md): an entry also carries the planet's true name
// and one sector slot per sector of the planet (its true size), each any tag or unknown as the sharer chose.
// One thread per planet (owner, 2026-12-09, #675): the feature has no general thread. A planet's entry is created by
// its first share, or by entering its orbit if nobody shared it (no sharer, no text, every sector unknown). The game's
// notices (shared, updated, orbit) go in that planet's thread.

import { chatChannels, pushChat } from "./chat.ts";
import { clone, cloneState, dayOf, fail, findPlayer, type ActionResult } from "./helpers.ts";
import { astroTerminalsHere, PLANET_TAGS, planetsOf, type PlanetTag } from "./planets.ts";
import type { ExpeditionReport, ExpeditionReportView, GameState, Planet, PlayerId, PlayerState, PlayerView, SharedPlanetId } from "./types.ts";

/** Longest shared planet text (owner, 2026-10-31). */
export const MAX_SHARED_PLANET_LENGTH = 500;

/** Most lines in a shared planet text; moderation enforces it. */
export const MAX_SHARED_PLANET_LINES = 20;

/**
 * Whether this player may share planets now: alive at an Astro terminal with what opens the Astrophysics feature (an
 * iTrackie, or the rebel base's brain probes; `chatChannels` holds only the living, and only while playing).
 */
export const canSharePlanets = (state: Readonly<GameState>, player: Readonly<PlayerState>): boolean =>
  player.alive && astroTerminalsHere(state, player.room).length > 0 && chatChannels(state, player).includes("astrophysics");

/**
 * Shares one of your own planets, or replaces the sectors and text of its entry when it was shared before (the entry
 * and its thread stay, and it becomes applicable again). Free. `sectors` must have one slot per sector of the planet,
 * each a planet tag or null (unknown); the name comes from the planet. `text` comes moderated.
 */
export function sharePlanet(state: GameState, playerId: PlayerId, planetId: string, sectors: readonly (PlanetTag | null)[], text: string): ActionResult {
  const p = findPlayer(state, playerId);
  if (!p || !canSharePlanets(state, p)) return fail("share_forbidden");
  const planet = planetsOf(state, playerId).find((pl) => pl.id === planetId);
  if (!planet) return fail("planet_not_found");
  if (!Array.isArray(sectors) || sectors.length !== planet.sectors.length || !sectors.every((tag) => tag === null || (typeof tag === "string" && Object.hasOwn(PLANET_TAGS, tag)))) {
    return fail("share_sectors_invalid");
  }
  const body = text.trim();
  if (!body || body.length > MAX_SHARED_PLANET_LENGTH) return fail("share_text_invalid");

  const next = cloneState(state);
  const when = dayOf(next);
  const entry = next.sharedPlanets.find((s) => s.planet === planetId);
  // An entry orbit created has never been shared: this is its first share.
  const update = entry !== undefined && entry.by !== null;
  let id: SharedPlanetId;
  if (entry) {
    Object.assign(entry, { name: planet.name, sectors: [...sectors], text: body, by: playerId, ...when, stale: false });
    id = entry.id;
  } else {
    id = `sp-${next.nextSharedPlanetId++}`;
    next.sharedPlanets.push({ id, planet: planetId, name: planet.name, sectors: [...sectors], text: body, by: playerId, ...when, stale: false, reports: [] });
  }
  pushChat(next, id, { from: null, isBot: false, text: "", system: { key: update ? "planetShareUpdated" : "planetShared", params: { name: p.character } } });
  return { ok: true, state: next };
}

/**
 * The ship enters `planet`'s orbit (owner, 2026-12-09, #675): the planet gets its entry if it has none, with its true
 * name, one unknown slot per sector, no text and no sharer, and its thread opens with a notice. An entry it has (shared
 * before) keeps its sectors and text and applies again. The orbited planet's name is already public, so this reveals
 * nothing more than its size. Mutates a state the caller already cloned.
 */
export function ensureOrbitEntry(state: GameState, planet: Readonly<Planet>): void {
  const entry = state.sharedPlanets.find((s) => s.planet === planet.id);
  if (entry) {
    entry.stale = false;
    return;
  }
  const id: SharedPlanetId = `sp-${state.nextSharedPlanetId++}`;
  const sectors = planet.sectors.map(() => null);
  state.sharedPlanets.push({ id, planet: planet.id, name: planet.name, sectors, text: "", by: null, ...dayOf(state), stale: false, reports: [] });
  pushChat(state, id, { from: null, isBot: false, text: "", system: { key: "planetOrbited" } });
}

/**
 * An expedition ended (owner, 2026-12-09, #676): its report is published under the explored planet's entry, after the
 * reports before it. The expedition landed on the orbited planet, whose entry orbit created (`ensureOrbitEntry`), so
 * it has one. Mutates a state the caller already cloned.
 */
export function publishReport(state: GameState, planet: string, report: string): void {
  const entry = state.sharedPlanets.find((s) => s.planet === planet);
  if (entry && !entry.reports.includes(report)) entry.reports.push(report);
}

/**
 * Marks entries no longer applicable, all but the one shared from `keep` (the planet a travel heads for, which stays
 * in play in orbit). Mutates a state the caller already cloned.
 */
export function markSharedPlanetsStale(state: GameState, keep: string | null = null): void {
  for (const entry of state.sharedPlanets) if (entry.planet !== keep) entry.stale = true;
}

/** One expedition report as `viewer` may read it (without `members` or `lostAt`, cut where `viewer` got lost). */
export function reportView(report: Readonly<ExpeditionReport>, viewer: PlayerId | null): ExpeditionReportView {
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
