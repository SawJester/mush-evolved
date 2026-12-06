// The Invertebrate Shell (owner, 2026-11-29, from eMushpedia), an alien artifact found on expeditions. Its turret bonus
// is its item modifier (modifiers/items/insectoid_shell.ts). Breaking it, whatever breaks it (a cycle-change breakdown, fire, green jelly, a
// grenade's critical), destroys it (`isDestroyedWhenBroken`) and sets it off here: the grenade's full hit outcome
// table rolled with nobody throwing, then a fire in the room.

import { addDisease } from "./diseases.ts";
import { combatDamage } from "./modifiers.ts";
import { breakItem } from "./breakage.ts";
import { damage } from "./death.ts";
import { daedalusRooms, startFire } from "./fire.ts";
import { damageHostile } from "./hostiles.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import { itemsIn } from "./items.ts";
import { logPublic } from "./log.ts";
import { roll, rollFloat, rollInt, rollShuffle, rollWeighted } from "./rng.ts";
import { containerRoom } from "./containerRoom.ts";
import type { GameState, ItemState, RoomId } from "./types.ts";

/** Where an item is: its room, or its holder's. */
const roomOf = (state: Readonly<GameState>, item: Readonly<ItemState>): RoomId | undefined => containerRoom(state, item.at) ?? undefined;

/**
 * Called by `breakItem` once a shell is broken (and so already removed). Mutates a state the caller already cloned.
 *
 * The blast is `config.weapons.types.grenade`'s, rolled from its hit outcomes with their plain weights (no thrower, so no
 * skill changes them): everyone living in the room, the holder included, and every hostile there, takes their own roll
 * of the grenade's damage range (shifted by the outcome's deltas), and armor protects except on a critical. Of the
 * outcome's effects, those on the splash (injuries, splash damage) hit everyone in the room and
 * `breakRandomItems` breaks items on its floor (a shell among them goes off in turn); those on a thrower or the weapon
 * have nobody to apply to. Deaths are `injury`, like a tremor's. Then the room catches fire (aboard the Daedalus only).
 */
export function shellExplodes(state: GameState, shell: Readonly<ItemState>): void {
  const room = roomOf(state, shell);
  if (room === undefined) return;
  const stats = state.config.weapons.types.grenade!;
  const outcome = stats.hitOutcomes[rollWeighted(state, stats.hitOutcomes.map((o) => o.weight))]!;
  const effects = outcome.effects;
  logPublic(state, room, outcome.critical ? "shellExplodedCritical" : "shellExploded");

  const min = Math.max(0, stats.damage[0] + (effects?.damageDelta ?? 0));
  const range: [number, number] = [min, Math.max(min, stats.damage[1] + (effects?.damageDelta ?? 0) + (effects?.maxDamageDelta ?? 0))];
  const victims = state.players.filter((p) => p.alive && p.room === room);
  for (const v of victims) {
    const hit = roll(state, range);
    damage(state, v, outcome.critical ? hit : combatDamage(state, v, hit, "hit"), "injury");
  }
  for (const h of state.hostiles.filter((x) => x.room === room)) damageHostile(state, h, roll(state, range));

  if (effects?.splashDamage && rollFloat(state) < (effects.splashDamage.chance ?? 1)) {
    for (const v of victims) damage(state, v, effects.splashDamage.amount, "injury");
  }
  const kind = stats.injuryPool;
  const pool = kind ? state.config.diseases[`${kind}Injuries` as const] : state.config.diseases.combatInjuries;
  for (const inj of effects?.injuries?.filter((i) => i.who === "splash") ?? []) {
    for (const v of victims) {
      for (let i = 0; i < (inj.count ?? 1); i++) {
        if (!v.alive || rollFloat(state) >= inj.chance) continue;
        addDisease(state, v, inj.injury === "random" ? pool[rollInt(state, pool.length)]! : inj.injury);
      }
    }
  }
  if (effects?.breakRandomItems) {
    const breakable = itemsIn(state, { kind: "room", id: room }).filter((i) => !i.broken && ITEM_TYPES[i.type]?.canBreak);
    for (const item of rollShuffle(state, breakable).slice(0, effects.breakRandomItems)) breakItem(state, item);
  }
  if (daedalusRooms(state).includes(room)) startFire(state, room);
}
