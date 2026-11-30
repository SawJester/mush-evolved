// Botany, Pass 1 (owner, 2026-10-22; docs/scratchpad/archive/botany-plan.md): plants grow in hydropots, anywhere, carried
// too. Thirst is public; sickness is hidden from everyone outside the Botanist role. No plant dies yet: a plant left
// unwatered stops at dried, and a sick one stays sick until treated.

import { neronAnnounce } from "./chat.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import { TREE_POT_ITEM, type ItemTypeId } from "./itemIds.ts";
import { produceItem, spawnInRoom } from "./items.ts";
import { logPublic } from "./log.ts";
import { projectActive } from "./projects.ts";
import { rollFloat } from "./rng.ts";
import { hasSkill } from "./skills.ts";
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
  if (pot.at.kind === "room") return pot.at.id;
  const carrier = state.players.find((p) => p.id === pot.at.id);
  return carrier!.room;
}

/** Garden points pay for a botany action only on a plant in the garden (owner, 2026-10-22), when the actor has one. */
export function paidWithGardenPoint(state: Readonly<GameState>, player: Readonly<PlayerState>, pot: Readonly<ItemState> | undefined): boolean {
  return player.resources.garden > 0 && pot !== undefined && potRoom(state, pot) === state.config.botany.gardenRoom;
}

/** A pot's plant as `viewer` may see it: sickness and diseased duration only for the Botanist role. */
export function plantView(plant: Readonly<PlantState>, viewer: Readonly<PlayerState>): NonNullable<ItemView["plant"]> {
  const { species, age, thirst, sick, sickCycles } = plant;
  return { species, age, thirst, ...(isBotanistRole(viewer) && { sick, ...(sick && { sickCycles: sickCycles ?? 1 }) }) };
}

/** Working Hydroponics center terminals (`PLANT_CONTROLLER`) in `room`. */
export const plantControllerHere = (state: Readonly<GameState>, room: string) =>
  (state.equipment[room] ?? []).filter((e) => e.type === "PLANT_CONTROLLER" && !e.broken);

/** Whether the Hydroponics center (`PLANT_CONTROLLER`) in the garden room is working. */
export const plantControllerWorking = (state: Readonly<GameState>): boolean =>
  plantControllerHere(state, state.config.botany.gardenRoom).length > 0;

/**
 * At every cycle change: young plants age by one (2× in the garden while `HYDROPONIC_INCUBATOR` is complete and
 * `PLANT_CONTROLLER` is working), and each healthy plant, young or adult, may fall sick (`sickChancePerCycle`, seeded)
 * unless `PARASITE_ELIM` is complete, `PLANT_CONTROLLER` is working, and the pot is in the garden. Already-sick plants
 * increment `sickCycles`. Mutates a state the caller already cloned.
 */
export function botanyCycle(state: GameState): void {
  const { botany, project } = state.config;
  const controllerWorking = plantControllerWorking(state);
  const incubatorActive = projectActive(state, "HYDROPONIC_INCUBATOR") && controllerWorking;
  const parasiteElimActive = projectActive(state, "PARASITE_ELIM") && controllerWorking;
  let anySick = false;
  for (const pot of state.items) {
    if (!isPlanted(pot)) continue;
    const { plant } = pot;
    const inGarden = potRoom(state, pot) === botany.gardenRoom;
    if (plant.age !== null) {
      const rate = incubatorActive && inGarden ? project.hydroponicIncubator.growthMultiplier : 1;
      plant.age += rate;
    }
    if (plant.sick) {
      plant.sickCycles = (plant.sickCycles ?? 0) + 1;
      continue;
    }
    if (parasiteElimActive && inGarden) continue;
    if (rollFloat(state) < botany.sickChancePerCycle) {
      plant.sick = true;
      plant.sickCycles = 1;
      anySick = true;
    }
  }
  if (anySick) neronAnnounce(state, "plantDiseased");
}

export function growCyclesFor(state: Readonly<GameState>, species: ItemTypeId): number {
  return state.fruits[species]?.growCycles ?? state.config.botany.growCycles[species] ?? 0;
}

/**
 * At day start, after `botanyCycle`: young plants that have had their cycles become adult; each adult plant that
 * is not thirsty, dried or sick gives oxygen (up to the ship's max) and one fruit of its species; then every plant
 * gets thirstier, stopping at dried. Mutates a state the caller already cloned.
 */
export function botanyDay(state: GameState): void {
  const { botany, ship, project } = state.config;
  const heatLamp = projectActive(state, "HEAT_LAMP") && plantControllerWorking(state);
  for (const pot of state.items.filter(isPlanted)) {
    const { plant } = pot;
    const room = potRoom(state, pot);
    if (plant.age !== null && plant.age >= growCyclesFor(state, plant.species)) {
      plant.age = null;
      if (pot.customName) logPublic(state, room, "namedPlantMatured", { plant: pot.customName });
      else logPublic(state, room, "plantMatured", { item: plant.species });
    }
    if (plant.age === null && plant.thirst === 0 && !plant.sick) {
      state.ship.oxygen = Math.min(ship.oxygen.max, state.ship.oxygen + botany.oxygenPerPlant);
      produceFruit(state, pot);
      if (pot.customName) logPublic(state, room, "namedPlantProduced", { plant: pot.customName });
      else logPublic(state, room, "plantProduced", { item: plant.species });
      if (heatLamp && room === botany.gardenRoom && rollFloat(state) < project.heatLamp.extraFruitChance) {
        produceFruit(state, pot);
        if (pot.customName) logPublic(state, room, "namedPlantExtraFruit", { plant: pot.customName });
        else logPublic(state, room, "plantExtraFruit", { item: plant.species });
      }
    }
    plant.thirst = Math.min(2, plant.thirst + 1) as PlantState["thirst"];
  }
}

/** A floor pot's fruit lands beside it; a carried pot's goes to the carrier (inventory, else their room's floor). */
function produceFruit(state: GameState, pot: PlantedPot): void {
  const { species } = pot.plant;
  if (pot.at.kind === "player") {
    const carrier = state.players.find((p) => p.id === pot.at.id)!;
    produceItem(state, carrier, species);
    return;
  }
  spawnInRoom(state, pot.at.id, species);
}
