// Shared visibility projection for `buildSeatView` (`view.ts`) and `roomViewFor` (`replayView.ts`) (#752).
// Internal to `shared/src` (not re-exported from `index.ts`): `viewFor` stays the only place hidden information is
// stripped for live players, and callers build a `Sight` describing what their viewer may see.

import { actionVisibility } from "./actions.ts";
import { hostileStatuses } from "./actions/guard.ts";
import { isNinja } from "./actions/ninja.ts";
import { channelsFull } from "./chat.ts";
import { doorsOf } from "./doors.ts";
import { projectEquipment, type EquipmentSight } from "./equipmentView.ts";
import { fairyRingIn } from "./fairyRings.ts";
import { isOnFire } from "./fire.ts";
import { CORPSE_ITEM } from "./itemIds.ts";
import { iTrackieRoom, itemsIn } from "./items.ts";
import { seemsAlive } from "./helpers.ts";
import { projectItem, type ItemSight } from "./itemView.ts";
import { activitySeen, isDefaced, moveLineFor } from "./log.ts";
import { isLostPlace, isSpacePlace } from "./patrol.ts";
import { hostileCell } from "./spot.ts";
import { publicStatusesOf } from "./statuses.ts";
import { isRoomTrapped } from "./traps.ts";
import type { GameState, InvalidMarker, ItemState, LogEntry, OtherPlayerView, PlayerId, PlayerState, RoomId, SeatView } from "./types.ts";

/** What a viewer (a live seat or a replay room camera) can see about other people and a room's contents. */
export interface Sight {
  /** Sees room-only details (statuses, skills, spot, busy, room contents) of `room`. */
  here(room: RoomId): boolean;
  /** The room shown for living `o`, if any (`placePeople`). */
  placed(o: Readonly<PlayerState>): RoomId | undefined;
  /** Sees `door` spots (Tracker, or all-seeing). */
  doorSpots: boolean;
  /** Curse statuses on `o` visible to this viewer (called only when `o.alive && here(o.room)`). */
  curses(o: Readonly<PlayerState>): string[];
  /** Knows whether `o` is alive (`deathKnown`). False only for a dead player it takes for a living one (#464). */
  knowsDeath(o: Readonly<PlayerState>): boolean;
  /** Sees the `mush` flag on a living Mush (known dead Mush are public). */
  seesLivingMush: boolean;
  /** Sees `mushSkills` on a living Mush in a room where `here` is true. */
  mushSkills: boolean;
  /** Contamination level seen on `o` (called only when `o.alive && here(o.room)`). */
  contamination(o: Readonly<PlayerState>): number | undefined;
  /** Sees every busy bar (even ninja/covert), not just what `activitySeen` allows. */
  allBusy: boolean;
  /** Whether a room item is visible to this viewer (`hiddenBy`). */
  seesItem(item: Readonly<ItemState>): boolean;
  /** How visible items are projected. */
  items: ItemSight;
  /** How room equipment is projected. */
  equipment: EquipmentSight;
  /** Sees room secrets: booby-traps, Fairy Rings, Mush vermin. */
  roomSecrets: boolean;
}

export type RoomContentsView = Pick<
  SeatView,
  "roomItems" | "roomEquipment" | "hostiles" | "doors" | "roomOnFire" | "roomDefaced" | "roomCeasefire" | "roomTrapped" | "roomFairyRing"
>;

/**
 * Whether a viewer knows if `o` is alive (#464). `truth`: the Mush, the dead and an all-seeing replay always do; anyone
 * else takes an unknown death for a living player.
 */
export const deathKnown = (o: Readonly<PlayerState>, truth: boolean): boolean => truth || o.alive || !o.deathUnknown;

/** Whether the viewer knows `o` to be dead. */
const knownDead = (o: Readonly<PlayerState>, sight: Pick<Sight, "knowsDeath">): boolean => !o.alive && sight.knowsDeath(o);

/** Everyone the viewer takes for living: the living, and those whose death they don't know of. For `placePeople`. */
export const seemingAlive = <P extends Readonly<PlayerState>>(people: readonly P[], sight: Pick<Sight, "knowsDeath">): P[] =>
  people.filter((p) => !knownDead(p, sight));

/** How many alpha Mush the viewer takes for living; 0 before the Mush are chosen. */
export const livingAlphaMushSeen = (state: Readonly<GameState>, sight: Pick<Sight, "knowsDeath">): number =>
  state.preselection ? 0 : seemingAlive(state.players, sight).filter((p) => p.role === "mush" && p.alpha).length;

/** Where the minimap puts people: the named, the unidentified dots, and the markers the viewer knows are wrong. */
export interface Placement {
  rooms: ReadonlyMap<PlayerId, RoomId>;
  unidentified: RoomId[];
  invalidMarkers: InvalidMarker[];
}

/**
 * Places `people` (`seemingAlive`: never someone the viewer knows is dead) for a viewer who sees into `inSight` (owner, 2026-12-22, #802). People in the viewer's own
 * room are where they are; anyone else is where their iTrackie is, and only for a `tracking` viewer (one carrying an
 * iTrackie). A mismatch shows only when the viewer's own room proves it, so nothing here may depend on the real room of
 * someone outside it. `allSeeing` (a replay) gets every real room and every mismatch. `inSight` is every room the
 * viewer sees into (`perceivedRooms`): one watched through a camera counts as their own.
 *
 * Someone whose death the viewer doesn't know of is placed by their iTrackie like anyone else (owner, 2026-12-27, #464).
 * They are never seen in person, so their marker is wrong in a room the viewer sees into, or, with ACTOPI on, elsewhere
 * while the viewer sees their body: in plain sight in such a room (`seesItem`), or carried by the viewer (`self`).
 */
export function placePeople(
  state: Readonly<GameState>,
  people: readonly Readonly<PlayerState>[],
  viewer: { self?: PlayerId; inSight: readonly RoomId[]; actopi: boolean; tracking: boolean; seesItem: Sight["seesItem"]; allSeeing?: boolean },
): Placement {
  const { self, inSight, actopi, tracking, seesItem, allSeeing = false } = viewer;
  const rooms = new Map<PlayerId, RoomId>();
  const unidentified: RoomId[] = [];
  const invalidMarkers: InvalidMarker[] = [];
  const bodySeen = (id: PlayerId) =>
    state.items.some(
      (i) =>
        i.type === CORPSE_ITEM &&
        i.of === id &&
        ((i.at.kind === "room" && inSight.includes(i.at.id) && seesItem(i)) || (i.at.kind === "player" && i.at.id === self)),
    );
  for (const p of people) {
    const present = p.alive && inSight.includes(p.room);
    if (present || (allSeeing && p.alive)) rooms.set(p.id, p.room);
    const marker = tracking || allSeeing ? iTrackieRoom(state, p) : undefined;
    // In space (#390) nobody is shown anywhere.
    if (marker === undefined || isSpacePlace(marker)) continue;
    const onMap = !isLostPlace(marker);
    if (allSeeing) {
      if (onMap && marker !== p.room) invalidMarkers.push({ room: marker, character: p.character });
    } else if (inSight.includes(marker)) {
      if (!present || marker !== p.room) invalidMarkers.push({ room: marker, ...(actopi && { character: p.character }) });
    } else if (!actopi) {
      // Never a hint that its owner is in your room: that would say whose it is. A lost player's place names them, and
      // `lost` already says who and where.
      if (onMap) unidentified.push(marker);
    } else if (!present && (p.alive || !bodySeen(p.id))) rooms.set(p.id, marker);
    else if (onMap) invalidMarkers.push({ room: marker, character: p.character });
  }
  unidentified.sort();
  const key = (m: InvalidMarker) => `${m.room}:${m.character ?? ""}`;
  invalidMarkers.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return { rooms, unidentified, invalidMarkers };
}

/** Who `id` is currently protecting (Bodyguard), if anyone not known to be dead (#465). */
export function protectingOf(state: Readonly<GameState>, id: PlayerId): PlayerId | undefined {
  return state.players.find((p) => seemsAlive(p) && p.protectedBy === id)?.id;
}

/** One crewmate as seen through `sight`. Lists fields explicitly; never spreads `PlayerState`. */
export function otherPlayerView(state: Readonly<GameState>, o: Readonly<PlayerState>, sight: Sight): OtherPlayerView {
  const { id, isBot, botKind, character, room } = o;
  // An unknown death shows as a living player who isn't here, and always as ready (owner, 2026-12-27, #464).
  const alive = !knownDead(o, sight);
  const ready = o.alive ? o.ready : alive;
  const here = o.alive && sight.here(room);
  const placed = alive ? sight.placed(o) : undefined;
  const contamination = here ? sight.contamination(o) : undefined;
  // A busy bar, never the action: only when its log entry could reach you, and never on a ninja, whose lines
  // say "Someone" (owner, 2026-11-22): the bar ending as the line appears would name them.
  const busy =
    here &&
    o.current &&
    (sight.allBusy || (!isNinja(o) && activitySeen(state, room, actionVisibility(o.current.action.type, o), o)))
      ? { since: o.current.since, until: o.current.until }
      : undefined;
  const protecting = here ? protectingOf(state, id) : undefined;
  return {
    id,
    isBot,
    ...(botKind && { botKind }),
    character,
    // Nobody learns where an ejected Mush is (owner, 2026-12-18, #390): ACTOPI included, a player in space has no room.
    ...(placed !== undefined && !isSpacePlace(placed) ? { room: placed } : {}),
    alive,
    // Who is unclaimed is public to the whole ship (#529, owner 2026-11-28): the crew bar shows it.
    ...(o.unclaimed ? { unclaimed: true as const } : {}),
    // Who has no free channel slot is public to everyone, never how many channels (#515, owner 2026-11-27).
    ...(alive && channelsFull(state, o) ? { channelsFull: true as const } : {}),
    ready,
    // Public statuses are what you can see on someone standing in your room; nobody else's.
    // A Mush also sees their curses there (owner, 2026-11-22).
    statuses: here ? [...publicStatusesOf(state, o), ...sight.curses(o)] : [],
    // Skills are public, but like statuses only to people who can see the player.
    skills: here ? [...o.skills] : [],
    ...(here && o.bookSkill !== undefined ? { bookSkill: o.bookSkill } : {}),
    // Mush see other living Mush's Mush skills in the same room (owner, 2026-11-23).
    ...(here && o.role === "mush" && sight.mushSkills ? { mushSkills: [...o.mushSkills] } : {}),
    // Who is in bed, and which bed, is visible to the room (owner, 2026-10-18).
    ...(here && o.lyingIn ? { lying: o.lyingIn } : {}),
    // Who is aboard the docked Icarus is visible to the bay (#469).
    ...(here && o.boardedIcarus ? { boarded: true as const } : {}),
    // Where they stand, and whether they sit, is visible to the room (owner, 2026-10-20). Standing at the door they
    // came in by would say where they came from: only a Tracker sees that spot (owner, 2026-11-21, `moveLineFor`).
    ...(here && o.spot && (o.spot.kind !== "door" || sight.doorSpots) ? { spot: { ...o.spot } } : {}),
    // Who pushes whose wheelchair is public to the room (owner, 2026-10-19).
    ...(here && o.pushedBy !== undefined ? { pushedBy: o.pushedBy } : {}),
    // Who protects whom (Bodyguard) is public to the room (owner, 2026-11-14).
    ...(here && o.protectedBy !== undefined ? { protectedBy: o.protectedBy } : {}),
    ...(protecting !== undefined ? { protecting } : {}),
    // Mush see a contaminated human's level, like a status, on people in their room.
    ...(contamination !== undefined ? { contamination } : {}),
    // Mush know who the other Mush are, living or dead (owner, 2026-11-21); everyone sees all dead Mush (alpha and beta; owner, 2026-12-03) whose death is known.
    ...(o.role === "mush" && (!alive || sight.seesLivingMush) ? { mush: true as const } : {}),
    ...(busy && { busy }),
  };
}

/** A room's contents for someone who can't see into it. */
export function unseenRoomContents(): RoomContentsView {
  return {
    roomItems: [],
    roomEquipment: [],
    hostiles: [],
    doors: [],
    roomOnFire: false,
    roomDefaced: false,
    roomCeasefire: null,
    roomTrapped: false,
    roomFairyRing: false,
  };
}

/** A room's contents (items, equipment, hostiles, doors, fire, defacing, ceasefire, trap, Fairy Ring) as seen through `sight`. */
export function roomContentsView(state: Readonly<GameState>, room: RoomId, sight: Sight): RoomContentsView {
  if (!sight.here(room)) return unseenRoomContents();
  return {
    roomItems: itemsIn(state, { kind: "room", id: room })
      .filter((item) => sight.seesItem(item))
      .map((item) => projectItem(state, item, sight.items)),
    roomEquipment: (state.equipment[room] ?? []).map((e) => projectEquipment(state, e, sight.equipment)),
    hostiles: state.hostiles
      .filter((h) => h.room === room)
      .map((h) => ({ ...h, cell: hostileCell(h) }))
      .map(({ id, kind, name, hp, maxHp, mush, cell }) => ({
        id,
        kind,
        ...(name !== undefined && { name }),
        hp,
        maxHp,
        ...(cell && { cell }),
        ...(hostileStatuses(state, kind).length > 0 && { statuses: hostileStatuses(state, kind) }),
        // A Mush vermin (owner, 2026-12-08): only a Mush sees it.
        ...(mush && sight.roomSecrets && { mush: true as const }),
      })),
    // Your room's doors (#330): a door's state reaches only the living on either side of it.
    doors: doorsOf(state, room),
    roomOnFire: isOnFire(state, room),
    // Public to the room, like the `delogged` notice (owner, 2026-12-22, #827): never who did it, nor any other room.
    roomDefaced: isDefaced(state, room),
    roomCeasefire: state.ceasefires[room] ?? null,
    // Whether the room is booby-trapped (#473): living Mush in that room only; other rooms, humans, and the dead never see it.
    roomTrapped: sight.roomSecrets && isRoomTrapped(state, room),
    // Whether the room has a Fairy Ring (Mycelium Spirit): living Mush in that room only, like a trap.
    roomFairyRing: sight.roomSecrets && fairyRingIn(state, room) !== undefined,
  };
}

/**
 * Strips server-only log fields (`maskedActor`, `defaced`, `actor`, `privateSeq`), hides co-recipients of private
 * lines, marks `own` for the actor, and drops move directions unless `reader` is a Tracker (`moveLineFor`) or
 * `tracked` (a line a Watchman sees as a Tracker does: of the room they watch, or their own with a working camera, #713).
 * Pass `null` for a plain public observer (no Tracker skill, no private lines, never `own`).
 */
export function publicLogLine(e: Readonly<LogEntry>, reader: Readonly<PlayerState> | null, tracked = false): LogEntry {
  const { maskedActor: _maskedActor, defaced: _defaced, aggressive: _aggressive, actor, privateSeq, ...visible } = e;
  if (!reader) return moveLineFor(visible, null);
  const seq = visible.visibleTo === "all" ? visible.seq : (privateSeq?.[reader.id] ?? 0);
  const own = actor === reader.id ? { own: true as const } : {};
  const line = visible.visibleTo === "all" ? { ...visible, seq, ...own } : { ...visible, seq, visibleTo: [reader.id], ...own };
  return tracked ? line : moveLineFor(line, reader);
}
