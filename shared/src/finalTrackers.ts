// Post-game trackers (#767): once a game has ended (and was not retired by staff), every seat's view carries the ship's
// real research, project, garden plant, PILGRED and shared-planet state so the post-game tracker tabs show the true
// final report instead of players' (possibly lying) shares. Always null while playing or when retired.

import { diseaseCyclesLeft, isPlanted } from "./botany.ts";
import { humanConsumeDeltas } from "./consumeEffects.ts";
import { itemsIn } from "./items.ts";
import { offeredProjects, retiredProjects } from "./projectEffects.ts";
import { sharedPlanetsView } from "./sharedPlanets.ts";
import type { FinalPlantRow, FinalTrackers, GameState, Planet, SharedPlanetView } from "./types.ts";

/**
 * The true final state for every tracker tab once the game has ended (not retired); null while playing or retired.
 * Every seat gets the same report, including the dead and those without an iTrackie.
 */
export function finalTrackersView(state: Readonly<GameState>): FinalTrackers | null {
  if (state.phase !== "ended" || state.ending === "retired") return null;

  const research: Record<string, number> = { ...state.research };

  const projects: Record<string, number> = {};
  for (const id of offeredProjects(state)) projects[id] = state.projects[id] ?? 0;
  for (const [id, percent] of Object.entries(state.projects)) {
    if (percent > 0) projects[id] = percent;
  }

  const plants: FinalPlantRow[] = itemsIn(state, { kind: "room", id: state.config.botany.gardenRoom })
    .filter(isPlanted)
    .map((pot): FinalPlantRow => {
      const { species, thirst, sick, age } = pot.plant;
      const fruit = state.fruits[species];
      const deltas = humanConsumeDeltas(state, species, undefined, fruit) ?? {};
      return {
        species,
        thirst,
        cyclesLeft: sick ? diseaseCyclesLeft(state, pot.plant) : null,
        young: age !== null,
        deltas,
        ...(fruit && { fruit: { buffs: [...fruit.buffs], diseases: fruit.diseases.map((d) => ({ ...d })) } }),
      };
    });

  const planetById = new Map<string, Planet>();
  for (const list of Object.values(state.planets)) {
    for (const p of list) planetById.set(p.id, p);
  }
  const basePlanets = sharedPlanetsView(state, null);
  const planets: SharedPlanetView[] = state.sharedPlanets.map((entry, i) => {
    const real = planetById.get(entry.planet);
    return {
      ...basePlanets[i]!,
      sectors: real ? real.sectors.map((s) => s.tag) : basePlanets[i]!.sectors,
      // Nothing is left to travel to, so the final report lists every planet alike, lost ones included (owner, 2026-12-22).
      stale: false,
    };
  });

  return {
    research,
    projects,
    discardedProjects: retiredProjects(state),
    plants,
    pilgred: state.pilgred.progress,
    planets,
  };
}
