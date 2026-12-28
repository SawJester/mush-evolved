// The odds of an expedition's draws, without a running game: which sector is picked and which event it brings, from the
// config and what the crew has. The rules (expeditions.ts) draw with them and the wiki shows them (#892), so the two can't
// disagree. Pure: no state, no RNG.

import { PLANET_TAGS, type PlanetTag } from "./planets.ts";
import type { ExpeditionEvent, ExpeditionEventRule, GameConfig } from "./types.ts";
import type { DeepReadonly } from "./types/config.ts";

type ExpeditionRules = DeepReadonly<GameConfig["expedition"]>;

/** What the members still with the crew have that changes the odds. */
export interface ExpeditionCrew {
  /** Item types of which at least one of them carries a working copy. */
  carried: ReadonlySet<string>;
  /** Every one of them carries a working compass (false with nobody left). */
  allHaveCompass: boolean;
  /** One of them is a Tracker (`hunt`). */
  tracker: boolean;
  /** One of them is a Diplomat or Skilful. A Polymath doesn't count. */
  diplomat: boolean;
}

/** One line of a sector's table for a crew: what it gives (`kind`, not `rule.kind` when a Fight is avoided) and its weight, 0 if it can't be drawn. */
export interface SectorEventOdds {
  rule: DeepReadonly<ExpeditionEventRule>;
  kind: ExpeditionEvent["kind"];
  weight: number;
}

/**
 * A sector's table (`sector` is a planet tag or LANDING) as this crew draws from it, line for line. A cancelled event
 * can't be drawn: the sector rolls among its others, or is Nothing if none is left (owner, 2026-11-08). An avoided Fight
 * isn't cancelled: its replacement takes its place, at its weight (owner, 2026-11-26). `sabotaged` by a Traitor, only the
 * negative events can be drawn (owner, 2026-11-08, #358), and an avoided Fight isn't one.
 */
export function sectorEventOdds(rules: ExpeditionRules, sector: string, table: readonly DeepReadonly<ExpeditionEventRule>[], crew: ExpeditionCrew, sabotaged: boolean): SectorEventOdds[] {
  return table.map((rule) => {
    const avoided = pacified(rules, sector, rule, crew);
    const out = cancelled(rules, rule, crew) || (sabotaged && (avoided !== null || !rule.negative));
    return { rule, kind: avoided ?? rule.kind, weight: out ? 0 : eventWeight(rules, sector, rule, crew) };
  });
}

/**
 * How likely an expedition is to pick a sector with this tag, against the others': its `explo` weight. A finder
 * (echolocator, thermosensor) the crew carries makes its tags `factor` times as likely (owner, 2026-11-08, #357).
 */
export function sectorPickWeight(rules: ExpeditionRules, tag: PlanetTag, carried: ReadonlySet<string>): number {
  return rules.gear.finders.reduce<number>((w, f) => (carried.has(f.item) && f.tags.includes(tag) ? w * f.factor : w), PLANET_TAGS[tag].explo);
}

/**
 * Whether an event is cancelled for this crew (owner, 2026-11-08, #357, #358): a Tracker cancels Found dead; a compass
 * cancels Again, and Lost when every member who explores carries one. Fight is never cancelled here: see `pacified`.
 */
function cancelled({ gear }: ExpeditionRules, rule: DeepReadonly<ExpeditionEventRule>, crew: ExpeditionCrew): boolean {
  switch (rule.kind) {
    case "foundDead":
      return crew.tracker;
    case "again":
      return crew.carried.has(gear.compass);
    case "lost":
      return crew.allHaveCompass;
    default:
      return false;
  }
}

/**
 * What an avoided Fight becomes, or `null` when it happens (owner, 2026-11-08, #358; 2026-11-26, from eMushpedia's
 * Diplomatie): in the white flag's sector (Intelligent life), New Sector, with a white flag or a Diplomat or Skilful
 * member still with the crew; in `expedition.diplomacyTags` (Wreckage, Ruins, Insects, Ruminants, Predators, Mankarog,
 * Crystalite), Nothing to report, with a Diplomat or Skilful member only.
 */
function pacified({ gear, diplomacyTags }: ExpeditionRules, sector: string, rule: DeepReadonly<ExpeditionEventRule>, crew: ExpeditionCrew): "newSector" | "nothing" | null {
  if (rule.kind !== "fight") return null;
  if (sector === gear.whiteFlag.tag) return crew.diplomat || crew.carried.has(gear.whiteFlag.item) ? "newSector" : null;
  return crew.diplomat && (diplomacyTags as readonly string[]).includes(sector) ? "nothing" : null;
}

/** An event's weight for this crew: the Babel module makes Artifact more likely in its sector (owner, 2026-11-08). */
function eventWeight({ gear: { babel } }: ExpeditionRules, sector: string, rule: DeepReadonly<ExpeditionEventRule>, crew: ExpeditionCrew): number {
  return rule.kind === "artifact" && sector === babel.tag && crew.carried.has(babel.item) ? rule.weight * babel.artifactFactor : rule.weight;
}
