// Botany, Pass 1 (owner, 2026-10-22; docs/scratchpad/archive/botany-plan.md): plants grow in hydropots, anywhere, carried
// too. Thirst is public; sickness is hidden from everyone outside the Botanist role. A plant left unwatered stops at
// dried; a sick one dies untreated after `botany.diseaseDeathCycles` cycle changes (owner, 2026-12-01, eMush's).

import { neronAnnounce } from "./chat.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import { TREE_POT_ITEM, type ItemTypeId } from "./itemIds.ts";
import { produceItem, spawnInRoom, plantParams } from "./items.ts";
import { logPrivate, logPublic } from "./log.ts";
import { projectActive } from "./projects.ts";
import { rollFloat } from "./rng.ts";
import { hasSkill } from "./skills.ts";
import { containerRoom } from "./containerRoom.ts";
import { recordShipStat } from "./stats.ts";
import type { GameState, ItemState, ItemView, PlantState, PlayerState, RoomId } from "./types.ts";

export type PlantedPot = ItemState & { plant: PlantState };

/**
 * Who sees plant sickness (and so may treat only a sick plant): the Botanist and the Skilful, Mush or not
 * (owner, 2026-10-22). Being Mush grants nothing. The view, `treat` and the UI all ask here.
 */
export function isBotanistRole(player: Readonly<PlayerState>): boolean {
  return hasSkill(player, "botanic") || hasSkill(player, "skilful");
}

export const isPot = (item: Readonly<ItemState>): boolean => item.type === TREE_POT_ITEM;

export const isPlanted = (item: Readonly<ItemState>): item is PlantedPot => isPot(item) && item.plant !== undefined;

export const isEmptyPot = (item: Readonly<ItemState>): boolean => isPot(item) && item.plant === undefined;

export const isFruit = (item: Readonly<ItemState>): boolean => !!ITEM_TYPES[item.type]?.fruit;

/** The room a pot is in: its own, or its carrier's. */
export function potRoom(state: Readonly<GameState>, pot: Readonly<ItemState>): RoomId {
  return containerRoom(state, pot.at)!;
}

/** Living `green_thumb` holders in a room, Mush or not (owner, 2026-12-15). */
export function greenThumbsIn(state: Readonly<GameState>, room: RoomId): PlayerState[] {
  return state.players.filter((p) => p.alive && p.room === room && hasSkill(p, "green_thumb"));
}

/** Whether a producing plant in this pot would add oxygen: in the garden, or in a living Green Thumb's room (owner, 2026-12-15). */
export function makesOxygenHere(state: Readonly<GameState>, pot: Readonly<ItemState>): boolean {
  return inGarden(state, pot) || greenThumbsIn(state, potRoom(state, pot)).length > 0;
}

/** Whether a pot is in the Hydroponic Garden (`botany.gardenRoom`), on the floor or carried by someone standing there. */
export function inGarden(state: Readonly<GameState>, pot: Readonly<ItemState>): boolean {
  return potRoom(state, pot) === state.config.botany.gardenRoom;
}

/** Garden points pay for a botany action on any plant (owner, 2026-12-09), when the actor has one. */
export function paidWithGardenPoint(player: Readonly<PlayerState>, pot: Readonly<ItemState> | undefined): boolean {
  return player.resources.garden > 0 && pot !== undefined;
}

/**
 * Cycle changes a sick plant has left before it dies untreated: `diseaseDeathCycles` on the cycle it fell sick, down to
 * 1 on its last; it dies at the next cycle change.
 */
export function diseaseCyclesLeft(state: Readonly<GameState>, plant: Readonly<PlantState>): number {
  return Math.max(1, state.config.botany.diseaseDeathCycles - (plant.sickCycles ?? 1) + 1);
}

/**
 * A pot's plant view: sickness and the cycles it has left only when `seesSick` (`isBotanistRole(viewer)`, or `true` in
 * all-seeing replay views); `outsideGarden` (no oxygen where it stands: outside the garden with no Green Thumb in its
 * room) is public (owner, 2026-12-09; skills are public too) so the client never works out the garden rule itself.
 */
export function plantView(state: Readonly<GameState>, pot: Readonly<PlantedPot>, seesSick: boolean): NonNullable<ItemView["plant"]> {
  const { species, age, thirst, sick } = pot.plant;
  return {
    species,
    age,
    thirst,
    ...(!makesOxygenHere(state, pot) && { outsideGarden: true as const }),
    ...(seesSick && { sick, ...(sick && { cyclesLeft: diseaseCyclesLeft(state, pot.plant) }) }),
  };
}

/** Working Hydroponics center terminals (`PLANT_CONTROLLER`) in `room`. */
export const plantControllerHere = (state: Readonly<GameState>, room: string) =>
  (state.equipment[room] ?? []).filter((e) => e.type === "PLANT_CONTROLLER" && !e.broken);

/** Whether the Hydroponics center (`PLANT_CONTROLLER`) in the garden room is working. */
export const plantControllerWorking = (state: Readonly<GameState>): boolean =>
  plantControllerHere(state, state.config.botany.gardenRoom).length > 0;

/**
 * At every cycle change: young plants age by one (2× in the garden while `HYDROPONIC_INCUBATOR` is complete and
 * `PLANT_CONTROLLER` is working). An already-sick plant first gets one `greenThumb.recoverChance` roll per living Green
 * Thumb in its room (owner, 2026-12-15): one success cures it, told privately to those Green Thumbs; otherwise it
 * increments `sickCycles`. Past `diseaseDeathCycles` the plant
 * dies (owner, 2026-12-01, eMush's): the pot is left empty, with a public `plantDied` line in its room (the carrier's
 * for a carried pot), as fire does. Plants fall sick only through the plant disease incident (`sickenPlants`). Mutates
 * a state the caller already cloned.
 */
export function botanyCycle(state: GameState): void {
  const { botany, project } = state.config;
  const incubatorActive = projectActive(state, "HYDROPONIC_INCUBATOR") && plantControllerWorking(state);
  for (const pot of state.items) {
    if (!isPlanted(pot)) continue;
    const { plant } = pot;
    if (plant.age !== null) {
      const rate = incubatorActive && inGarden(state, pot) ? project.hydroponicIncubator.growthMultiplier : 1;
      plant.age += rate;
    }
    if (!plant.sick) continue;
    const room = potRoom(state, pot);
    const thumbs = greenThumbsIn(state, room);
    let recovered = false;
    for (let i = 0; i < thumbs.length; i++) if (rollFloat(state) < state.config.greenThumb.recoverChance) recovered = true;
    if (recovered) {
      plant.sick = false;
      delete plant.sickCycles;
      for (const t of thumbs) logPrivate(state, t.id, "plantRecovered", plantParams(plant.species, pot.customName));
      continue;
    }
    plant.sickCycles = (plant.sickCycles ?? 0) + 1;
    if (plant.sickCycles > botany.diseaseDeathCycles) {
      const { species } = plant;
      delete (pot as ItemState).plant;
      logPublic(state, room, "plantDied", plantParams(species, pot.customName));
    }
  }
}

/**
 * The healthy plants the plant disease incident would sicken: every one, young or adult, wherever it is, except those
 * in the garden while `PARASITE_ELIM` is complete and `PLANT_CONTROLLER` is working (Nano ladybugs).
 */
export function sickenablePlants(state: Readonly<GameState>): PlantedPot[] {
  const protectedGarden = projectActive(state, "PARASITE_ELIM") && plantControllerWorking(state);
  return state.items.filter(isPlanted).filter((pot) => !pot.plant.sick && !(protectedGarden && inGarden(state, pot)));
}

/** The plant disease incident (owner, 2026-12-01, eMush's): every sickenable plant falls sick at once, and NERON announces it once. */
export function sickenPlants(state: GameState): void {
  const pots = sickenablePlants(state);
  if (pots.length === 0) return;
  for (const { plant } of pots) {
    plant.sick = true;
    plant.sickCycles = 1;
  }
  neronAnnounce(state, "plantDiseased");
}

export function growCyclesFor(state: Readonly<GameState>, species: ItemTypeId): number {
  return state.fruits[species]?.growCycles ?? state.config.botany.growCycles[species] ?? 0;
}

/**
 * At day start, after `botanyCycle`: young plants that have had their cycles become adult; each adult plant that
 * is not thirsty, dried or sick gives one fruit of its species, and oxygen (up to the ship's max) if it is in the
 * Hydroponic Garden (owner, 2026-12-09) or in the same room as a living Green Thumb (owner, 2026-12-15); then every plant gets thirstier, stopping at dried. Mutates a state the
 * caller already cloned.
 */
export function botanyDay(state: GameState): void {
  const { botany, ship, project } = state.config;
  const heatLamp = projectActive(state, "HEAT_LAMP") && plantControllerWorking(state);
  for (const pot of state.items.filter(isPlanted)) {
    const { plant } = pot;
    const room = potRoom(state, pot);
    const garden = inGarden(state, pot);
    if (plant.age !== null && plant.age >= growCyclesFor(state, plant.species)) {
      plant.age = null;
      if (pot.customName) logPublic(state, room, "namedPlantMatured", { plant: pot.customName, item: plant.species });
      else logPublic(state, room, "plantMatured", { item: plant.species });
    }
    if (plant.age === null && plant.thirst === 0 && !plant.sick) {
      const oxygen = makesOxygenHere(state, pot);
      if (oxygen) state.ship.oxygen = Math.min(ship.oxygen.max, state.ship.oxygen + botany.oxygenPerPlant);
      produceFruit(state, pot);
      // The line says oxygen only when the plant made some (owner, 2026-12-15).
      if (pot.customName) logPublic(state, room, oxygen ? "namedPlantProduced" : "namedPlantProducedFruit", { plant: pot.customName, item: plant.species });
      else logPublic(state, room, oxygen ? "plantProduced" : "plantProducedFruit", { item: plant.species });
      if (heatLamp && garden && rollFloat(state) < project.heatLamp.extraFruitChance) {
        produceFruit(state, pot);
        if (pot.customName) logPublic(state, room, "namedPlantExtraFruit", { plant: pot.customName, item: plant.species });
        else logPublic(state, room, "plantExtraFruit", { item: plant.species });
      }
    }
    const wasThirst = plant.thirst;
    plant.thirst = Math.min(2, plant.thirst + 1) as PlantState["thirst"];
    if (wasThirst < 2 && plant.thirst === 2) recordShipStat(state, "plants_dried_out");
  }
}

/** A floor pot's fruit lands beside it; a carried pot's goes to the carrier (inventory, else their room's floor). */
function produceFruit(state: GameState, pot: PlantedPot): void {
  const { species } = pot.plant;
  recordShipStat(state, "fruits_harvested");
  if (pot.at.kind === "player") {
    const carrier = state.players.find((p) => p.id === pot.at.id)!;
    produceItem(state, carrier, species);
    return;
  }
  spawnInRoom(state, potRoom(state, pot), species);
}
