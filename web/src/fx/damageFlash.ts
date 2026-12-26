// Which sprites flash red because they were just hit in combat (#708). Pure, so it is tested. It reads only new public
// log lines in the room you are in (`freshIn`), never HP changes, so a hit nobody in the room saw (a Mush in the shower,
// a disease tick, starvation) never flashes, and the server sends nothing extra for it.
//
// A flash target is an actor id as the scene keys it: a player's id, or `npc:` and a hostile's id (`HOSTILE_PREFIX`).

import { DEFAULT_CONFIG, type LogLine, type PlayerView } from "@mush2/shared";
import { freshIn, type Seen } from "../announce.ts";
import { HOSTILE_PREFIX } from "../iso/scene.ts";
import { allPeople } from "../viewPeople.ts";

type Weapons = typeof DEFAULT_CONFIG.weapons.types;
/** A weapon's stats by its item type, from a log line's `item` param (any string). */
const weaponStats = (item: string): NonNullable<Weapons[keyof Weapons]> | undefined => (DEFAULT_CONFIG.weapons.types as Record<string, Weapons[keyof Weapons]>)[item];

/** Who a combat line hurts: its `target`, its attacker (`name`, or the hostile for a hostile's line), everyone else in the room. */
interface Hurts {
  target?: boolean;
  attacker?: boolean;
  room?: boolean;
}

/**
 * Lines with a fixed key: punches and hostiles' hits, who they hurt. A weapon line among them (one with an `item`) also
 * hurts its attacker when the weapon hurts its user (`hurtsOf`). The armour-blocked weapon hits hurt only that way: the
 * armour took it all, but a weapon that hurts its user still does. Armour-blocked punches and bites and misses aren't here.
 */
const PLAIN_HITS: Readonly<Record<string, Hurts>> = {
  punched: { target: true },
  punchCrit: { target: true },
  punchNose: { target: true },
  punchedHostile: { target: true },
  punchCritHostile: { target: true },
  attackedHostile: { target: true },
  attackArmor: {},
  hostilePunched: { target: true },
  hostilePunchCrit: { target: true },
  hostilePunchNose: { target: true },
  hostileBit: { target: true },
  hostileAttackHit: { target: true },
  hostileAttackArmor: {},
  hostileAttackArea: { room: true },
};

/**
 * A player's weapon line (its key is the outcome's `log`, with the weapon in `item`): who the outcome hurts. A hit
 * hurts its target, or the whole room for an area weapon (the grenade), and the attacker if the weapon hurts its user
 * (`selfDamage`, on hits only); any outcome with splash damage hurts the others in the room, and a backfire kill
 * (`instantKill: "attacker"`) the attacker. A miss with none of those hurts nobody.
 */
function weaponHurts(weapon: string, key: string): Hurts | undefined {
  const stats = weaponStats(weapon);
  if (!stats) return undefined;
  const hit = stats.hitOutcomes.find((o) => o.log === key);
  const outcome = hit ?? stats.missOutcomes.find((o) => o.log === key);
  if (!outcome) return undefined;
  const effects = outcome.effects;
  const hurts: Hurts = {
    target: !!hit && !stats.area,
    room: (!!hit && !!stats.area) || !!effects?.splashDamage,
    attacker: (!!hit && !!stats.selfDamage) || effects?.instantKill === "attacker",
  };
  return hurts.target || hurts.room || hurts.attacker ? hurts : undefined;
}

/** Who a line hurts, or nothing for a line that isn't a damaging combat hit. */
function hurtsOf(e: LogLine): Hurts | undefined {
  const item = e.params?.item;
  const plain = PLAIN_HITS[e.key];
  if (plain) {
    // A weapon hit (a hostile's, or a player's on a hostile, or one armour blocked) hurts its user too if the weapon says so.
    const hurts = typeof item === "string" && weaponStats(item)?.selfDamage ? { ...plain, attacker: true } : plain;
    return hurts.target || hurts.room || hurts.attacker ? hurts : undefined;
  }
  return typeof item === "string" ? weaponHurts(item, e.key) : undefined;
}

/** The actor ids of everyone a public combat line among `log` hurt, alive and in your room in `view` (without `view.you` when `observer`). */
export function damagedBy(log: readonly LogLine[], view: Pick<PlayerView, "you" | "players" | "hostiles">, observer = false): Set<string> {
  const here = view.you.room;
  const living = allPeople(view, observer).filter((p) => p.alive && p.room === here);
  const byCharacter = new Map(living.map((p) => [p.character as string, p.id]));
  const hostileIds = (e: LogLine): string[] => {
    const id = e.params?.hostileId;
    if (typeof id === "string") return view.hostiles.some((h) => h.id === id) ? [id] : [];
    // Recorded before hostile lines named their hostile: only an unmistakable one (the only one of its kind here).
    const kind = e.params?.hostile;
    const same = view.hostiles.filter((h) => h.kind === kind);
    return same.length === 1 ? [same[0]!.id] : [];
  };
  const player = (character: unknown): string[] => {
    const id = typeof character === "string" ? byCharacter.get(character) : undefined;
    return id ? [id] : [];
  };
  const hostile = (e: LogLine) => hostileIds(e).map((id) => HOSTILE_PREFIX + id);
  const out = new Set<string>();
  for (const e of log) {
    if (e.visibleTo !== "all" || e.kind || e.room !== here) continue;
    const hurts = hurtsOf(e);
    if (!hurts) continue;
    const byHostile = e.key.startsWith("hostile");
    const targetIsHostile = !byHostile && typeof e.params?.hostile === "string";
    const attacker = byHostile ? hostile(e) : player(e.params?.name);
    // Each line on its own, so sparing one line's attacker never cancels another line's hit on them.
    const hit = new Set<string>();
    if (hurts.room) {
      for (const p of living) hit.add(p.id);
      for (const h of view.hostiles) hit.add(HOSTILE_PREFIX + h.id);
      // An area hit spares its attacker unless its weapon says otherwise (`attacker` below).
      for (const id of attacker) hit.delete(id);
    }
    if (hurts.target) for (const id of targetIsHostile ? hostile(e) : player(e.params?.target)) hit.add(id);
    if (hurts.attacker) for (const id of attacker) hit.add(id);
    for (const id of hit) out.add(id);
  }
  return out;
}

/** Hits on one sprite closer together than this make one flash, so a sprite never flashes 3 times a second (WCAG 2.3.1). */
export const FLASH_GAP_MS = 400;

/** Per actor id: how many flashes they have had (a renderer plays one for each rise), and when the last began. */
export interface Flashes {
  counts: ReadonlyMap<string, number>;
  at: ReadonlyMap<string, number>;
}

export const NO_FLASHES: Flashes = { counts: new Map(), at: new Map() };

/** `prev` with a flash for each of `ids` not flashed within `FLASH_GAP_MS` of `now`; `prev` itself when none is new. */
export function addFlashes(prev: Flashes, ids: Iterable<string>, now: number): Flashes {
  let counts: Map<string, number> | undefined;
  let at: Map<string, number> | undefined;
  for (const id of ids) {
    const last = prev.at.get(id);
    if (last !== undefined && now - last < FLASH_GAP_MS) continue;
    counts ??= new Map(prev.counts);
    at ??= new Map(prev.at);
    counts.set(id, (prev.counts.get(id) ?? 0) + 1);
    at.set(id, now);
  }
  return counts && at ? { counts, at } : prev;
}

/** How far flashes have read: the announcer's `Seen`, and the room the view was in. */
export interface FlashSeen {
  seen: Seen;
  room: string;
}

export interface FlashStep {
  /** Actor ids to flash for this view. */
  hit: Set<string>;
  seen: FlashSeen;
}

/**
 * What to flash for `view`, given how far was read before (as for `freshIn`). Nothing for the first view or a new body
 * (a reload, reconnect or Transfer replays no history), nor when the room changed (the log then holds the new room's
 * history, and its newest lines may be old), nor when `snap` (a replay seeking, skipping or stepping back). The read
 * position still moves on, so those lines never flash later.
 */
export function flashStep(prev: FlashSeen | null, view: PlayerView, snap: boolean, observer = false): FlashStep {
  const fresh = freshIn(prev?.seen ?? null, view);
  const seen = { seen: fresh.seen, room: view.you.room };
  const moved = prev !== null && prev.room !== view.you.room;
  return { hit: snap || moved ? new Set() : damagedBy(fresh.log, view, observer), seen };
}
