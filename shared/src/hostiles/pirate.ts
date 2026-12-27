// The pirate (owner, 2026-12-06): the second hostile kind. It spawns with a name from its kind's `names` (a placeholder
// list) and shows in logs as "Pirate (Steve)". It acts like the intruder (one action a turn; moves only when it has no
// one to fight; answers a melee attack at once) but fights with the weapons it holds before its fists, in this order:
//   1. a Grenade or Rocket Launcher (an area or self-damaging weapon), only with 2 or more living players in its room;
//   2. a gun with a charge left;
//   3. a Knife (a melee weapon without charges);
//   4. a Stun Stick with a charge left (a melee weapon with charges);
//   5. a punch.
// Within a step it picks at random among the weapons and targets. Its numbers copy the intruder's (placeholders), except
// its 10 HP (owner, 2026-12-09).
//
// It spawns holding one weapon drawn from its kind's `startWeapons`: Stun Stick 70, Stun Gun 30, and from day 10 the Knife 5
// (owner, 2026-12-07, day 10 since 2026-12-09; `pirateStartWeapon`). With nobody in its room it picks up one item from the floor a turn
// (`HOSTILE_TAKE`; its turn's action, before moving on), the one it wants most, by `PICKUP_ORDER`: weapons, Plastenite
// Armor, Sniper Helmet, NCC Lens, other items, scraps, consumables; never the Hacker Kit, the Mad Kube, Schrodinger, a
// support drone or a corpse. Full, it drops its lowest item to take a weapon, armor, helmet or lens, but never drops one of those four
// for anything. It moves on once there's nothing it wants. Its armor, helmets and lens work for it (gear.ts).
//
// Full, in a bay, with a pirate ship among the hunters, it departs with its loot for 2 AP before doing anything else
// (owner, 2026-12-06; actions/depart.ts). Full while such a ship is out there (owner, 2026-12-11), instead of a random
// move it heads for the closest of that ship's bays by open doors, and in a bay it waits for the ship (ends its turn
// rather than moving); with no pirate ship out there it moves as usual. Its moves cost MP, not AP (owner, 2026-12-11).
// The wiki's NPC page words this behaviour by hand (`wiki.npc.pirate.*` in wiki/src/content/i18n/, #893): change it there too.

import type { HostileOption } from "./actions/action.ts";
import { HOSTILE_ATTACK } from "./actions/attack.ts";
import { HOSTILE_DEPART } from "./actions/depart.ts";
import { HOSTILE_MOVE } from "./actions/move.ts";
import { HOSTILE_PUNCH } from "./actions/punch.ts";
import { HOSTILE_TAKE } from "./actions/take.ts";
import { HostileNpc, type HostileState } from "./hostile.ts";
import { hostileHasRoom } from "../hostiles.ts";
import { isDoorBroken } from "../doors.ts";
import { shortestPath } from "../paths.ts";
import { startCharges } from "../charges.ts";
import { CAT_ITEM, CORPSE_ITEM, HACKER_KIT_ITEM, MAD_KUBE_ITEM, NCC_LENS_ITEM, PLASTENITE_ARMOR_ITEM, SNIPER_HELMET_ITEM, SUPPORT_DRONE_ITEM } from "../itemIds.ts";
import { ITEM_TYPES } from "../itemTypes.ts";
import { newItemId } from "../items.ts";
import { dayOf } from "../helpers.ts";
import { rollWeighted } from "../rng.ts";
import type { ItemTypeId } from "../itemIds.ts";
import type { GameState, ItemState, PlayerState } from "../types.ts";

export const PIRATE = "pirate";

/** The weapon a pirate spawning now starts with: one of its kind's `startWeapons` whose `fromDay` has come, drawn by weight. */
export function pirateStartWeapon(state: GameState, kind: string): ItemTypeId | null {
  const { day } = dayOf(state);
  const pool = (state.config.hostiles.kinds[kind]?.startWeapons ?? []).filter((w) => w.weight > 0 && day >= w.fromDay);
  return pool.length === 0 ? null : pool[rollWeighted(state, pool.map((w) => w.weight))]!.item;
}

/** Items it never takes (owner, 2026-12-06). */
export const NEVER_TAKES: ReadonlySet<string> = new Set([HACKER_KIT_ITEM, MAD_KUBE_ITEM, CAT_ITEM, SUPPORT_DRONE_ITEM, CORPSE_ITEM]);

const SCRAPS: ReadonlySet<string> = new Set(["metal_scraps", "plastic_scraps"]);

/** Its pickup order, most wanted first. The first four are gear it never drops to make room. */
export const PICKUP_ORDER = ["weapon", "armor", "helmet", "lens", "other", "scrap", "consumable"] as const;
export const KEPT = 4;

/** Where an item type falls in `PICKUP_ORDER` (its index), or null for one it never takes. */
export function pickupRank(state: Readonly<GameState>, type: ItemTypeId): number | null {
  if (NEVER_TAKES.has(type)) return null;
  const t = ITEM_TYPES[type];
  const kind =
    state.config.weapons.types[type as keyof typeof state.config.weapons.types] ? "weapon"
    : type === PLASTENITE_ARMOR_ITEM ? "armor"
    : type === SNIPER_HELMET_ITEM ? "helmet"
    : type === NCC_LENS_ITEM ? "lens"
    : SCRAPS.has(type) ? "scrap"
    : t?.consume || t?.drug || t?.fruit ? "consumable"
    : "other";
  return PICKUP_ORDER.indexOf(kind);
}

/** The take options it wants most: its best-ranked item; a swap only for kept gear, dropping its lowest-ranked item that isn't. */
function bestTakes(state: Readonly<GameState>, options: readonly HostileOption[]): HostileOption[] {
  const rankOf = (id: string | undefined) => {
    const item = id === undefined ? undefined : state.items.find((i) => i.id === id);
    return item ? pickupRank(state, item.type) : null;
  };
  const wanted = options.filter((o) => {
    if (o.data.type !== "take") return false;
    const rank = rankOf(o.data.item);
    if (rank === null) return false;
    if (o.data.drop === undefined) return true;
    const dropped = rankOf(o.data.drop);
    return rank < KEPT && dropped !== null && dropped >= KEPT;
  });
  if (wanted.length === 0) return [];
  // A swap drops its lowest-ranked item only.
  const worstHeld = Math.max(...wanted.map((o) => (o.data.type === "take" && o.data.drop !== undefined ? rankOf(o.data.drop)! : -1)));
  const fair = wanted.filter((o) => o.data.type === "take" && (o.data.drop === undefined || rankOf(o.data.drop) === worstHeld));
  const top = Math.min(...fair.map((o) => rankOf((o.data as { item: string }).item)!));
  return fair.filter((o) => rankOf((o.data as { item: string }).item) === top);
}

/** Its order of preference for an option, lowest first; null for one it doesn't fight with (a move). */
function rank(state: Readonly<GameState>, self: Readonly<HostileState>, option: HostileOption): number | null {
  const { data } = option;
  if (data.type === "punch") return 5;
  if (data.type !== "attack") return null;
  const weapon = state.items.find((i) => i.id === data.weapon);
  const stats = weapon && state.config.weapons.types[weapon.type];
  if (!stats) return null;
  if (stats.area || stats.selfDamage) {
    const people = state.players.filter((p) => p.alive && p.room === self.room).length;
    return people >= 2 ? 1 : null;
  }
  if (stats.gun) return 2;
  if (stats.melee) return stats.charges === undefined ? 3 : 4;
  return 5;
}

/** The options of its best rank, or none. */
function best(state: Readonly<GameState>, self: Readonly<HostileState>, options: readonly HostileOption[]): HostileOption[] {
  const ranked = options.map((o) => [rank(state, self, o), o] as const).filter((r): r is readonly [number, HostileOption] => r[0] !== null);
  const top = Math.min(...ranked.map(([r]) => r));
  return ranked.filter(([r]) => r === top).map(([, o]) => o);
}

/** The bays of the ships out there that take this kind aboard (any pirate ship, as for Depart): none without one. */
function baysFor(state: Readonly<GameState>, kind: string): Set<string> {
  return new Set(
    state.hunters.list.flatMap((h) => {
      const boarding = state.config.hunters.types[h.type].boarding;
      return boarding?.hostile === kind ? boarding.rooms : [];
    }),
  );
}

/**
 * Where a full pirate goes when it would move (owner, 2026-12-11): "wait" in a bay while a pirate ship is out there;
 * elsewhere, the moves that bring it closest to one of that ship's bays, counting doors through unbroken ones. Null
 * (move as usual) with no pirate ship out there, or no bay reachable.
 */
export function bayPlan(state: Readonly<GameState>, self: Readonly<HostileState>, moves: readonly HostileOption[]): "wait" | HostileOption[] | null {
  const bays = baysFor(state, self.kind);
  if (bays.size === 0) return null;
  if (bays.has(self.room)) return "wait";
  const open = (from: string, to: string) => !isDoorBroken(state, from, to);
  const scored = moves.flatMap((o) => {
    if (o.data.type !== "move") return [];
    const path = shortestPath(state.config.rooms, o.data.to, (room) => bays.has(room), open);
    return path === null ? [] : [[path.length, o] as const];
  });
  if (scored.length === 0) return null;
  const closest = Math.min(...scored.map(([d]) => d));
  return scored.filter(([d]) => d === closest).map(([, o]) => o);
}

export class Pirate extends HostileNpc {
  readonly kind = PIRATE;

  override readonly actionsPerTurn = 1;

  override actions() {
    return [HOSTILE_DEPART, HOSTILE_ATTACK, HOSTILE_PUNCH, HOSTILE_TAKE, HOSTILE_MOVE];
  }

  /** It spawns holding its drawn starting weapon, charged. */
  override onSpawn(state: GameState, self: HostileState): void {
    const type = pirateStartWeapon(state, self.kind);
    if (!type) return;
    const charges = startCharges(state.config, type);
    const item: ItemState = { id: newItemId(state), type, at: { kind: "hostile", id: self.id }, ...(charges !== undefined && { charges }) };
    state.items.push(item);
  }

  /**
   * Departing first, when it can (full, in a bay, a pirate ship out there; owner, 2026-12-06); else out of a burning
   * room (to a room not on fire if it can; owner, 2026-12-09); else its best weapon (or fist) at a random player here;
   * else, alone, the item it wants most; otherwise, full with a pirate ship out there, a move toward the closest bay or,
   * in one, waiting (owner, 2026-12-11); otherwise a random move.
   */
  override choose(state: GameState, self: Readonly<HostileState>, options: readonly HostileOption[]): HostileOption | null {
    const depart = options.find((o) => o.data.type === "depart");
    if (depart) return depart;
    const escapes = this.fireEscapes(state, self, options);
    if (escapes.length > 0) return super.choose(state, self, escapes);
    const fights = best(state, self, options);
    if (fights.length > 0) return super.choose(state, self, fights);
    const takes = bestTakes(state, options);
    if (takes.length > 0) return super.choose(state, self, takes);
    const moves = options.filter((o) => o.data.type === "move");
    const plan = hostileHasRoom(state, self) ? null : bayPlan(state, self, moves);
    if (plan === "wait") return null;
    return super.choose(state, self, plan ?? moves);
  }

  /** A melee attack on it, landed or not: it answers the attacker at once with its best weapon or fist, if it can now. */
  override onAttacked(state: GameState, self: HostileState, attacker: Readonly<PlayerState>, melee: boolean): void {
    if (!melee) return;
    const atAttacker = this.options(state, self).filter((o) => !("target" in o.data) || o.data.target === attacker.id);
    const counters = best(state, self, atAttacker);
    if (counters.length > 0) this.perform(state, self, super.choose(state, self, counters)!);
  }
}
