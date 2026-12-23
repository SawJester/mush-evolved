// Structural equality helpers for HUD `memo` comparators (#785).
//
// `shareUnchanged` (`shareView.ts`) keeps object identity on every unchanged slice of an incoming `PlayerView`, EXCEPT
// when a nested field changes: walking in the room changes `view.you.spot` (making `view.you` new) or another player's
// `spot` (making `view.players` and that entry new). HUD components don't read `spot` (only the iso room does), so
// comparing `you` / `players` without `spot` — or comparing only the slice of `players` a component actually reads —
// lets `memo` skip on every walker step and every unrelated update.

import type { InvalidMarker, OtherPlayerView, PlayerView, RoomId, YouView } from "@mush2/shared";

/** Own-property shallow equality ignoring one key (`skip`). Relies on `shareUnchanged` preserving nested identities. */
function sameObjectExcept(a: Record<string, unknown>, b: Record<string, unknown>, skip: string): boolean {
  if (a === b) return true;
  let aCount = 0;
  for (const k in a) {
    if (k === skip) continue;
    aCount++;
    if (!(k in b) || a[k] !== b[k]) return false;
  }
  let bCount = 0;
  for (const k in b) {
    if (k === skip) continue;
    bCount++;
  }
  return aCount === bCount;
}

/** Whether two `YouView`s are identical apart from `spot` (where you stand in the room). */
export function sameYouExceptSpot(a: YouView, b: YouView): boolean {
  return sameObjectExcept(a as unknown as Record<string, unknown>, b as unknown as Record<string, unknown>, "spot");
}

/** Whether two `OtherPlayerView`s are identical apart from `spot` (where they stand in the room). */
export function sameOtherExceptSpot(a: OtherPlayerView, b: OtherPlayerView): boolean {
  return sameObjectExcept(a as unknown as Record<string, unknown>, b as unknown as Record<string, unknown>, "spot");
}

/** Whether two `players` lists are identical apart from each player's `spot`. */
export function samePlayersExceptSpot(a: readonly OtherPlayerView[], b: readonly OtherPlayerView[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!sameOtherExceptSpot(a[i]!, b[i]!)) return false;
  }
  return true;
}

/** Whether two `PlayerView`s are identical apart from `you.spot` and every `players[i].spot`. */
export function sameViewExceptSpots(a: PlayerView, b: PlayerView): boolean {
  if (a === b) return true;
  const ao = a as unknown as Record<string, unknown>;
  const bo = b as unknown as Record<string, unknown>;
  let aCount = 0;
  for (const k in ao) {
    aCount++;
    if (k === "you") {
      if (!sameYouExceptSpot(a.you, b.you)) return false;
    } else if (k === "players") {
      if (!samePlayersExceptSpot(a.players, b.players)) return false;
    } else if (!(k in bo) || ao[k] !== bo[k]) {
      return false;
    }
  }
  let bCount = 0;
  for (const _ in bo) bCount++;
  return aCount === bCount;
}

/** Same player ids and characters in the same order (for chat feeds, search, and sender lookups). */
export function sameRoster(a: readonly OtherPlayerView[], b: readonly OtherPlayerView[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!;
    const q = b[i]!;
    if (p !== q && (p.id !== q.id || p.character !== q.character)) return false;
  }
  return true;
}

/** Same crew bar / top bar player fields (`id`, `character`, `alive`, `mush`, `unclaimed`). */
export function sameCrewState(a: readonly OtherPlayerView[], b: readonly OtherPlayerView[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!;
    const q = b[i]!;
    if (p !== q && (p.id !== q.id || p.character !== q.character || p.alive !== q.alive || p.mush !== q.mush || p.unclaimed !== q.unclaimed)) {
      return false;
    }
  }
  return true;
}

/** Same fields the iTrackie reads from `players` (`id`, `character`, `alive`, `channelsFull`, `mush`). */
export function sameTrackiePlayers(a: readonly OtherPlayerView[], b: readonly OtherPlayerView[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!;
    const q = b[i]!;
    if (p !== q && (p.id !== q.id || p.character !== q.character || p.alive !== q.alive || p.channelsFull !== q.channelsFull || p.mush !== q.mush)) {
      return false;
    }
  }
  return true;
}

/** Same minimap person entries (`id`, `isBot`, `character`, `room`). */
export function sameMinimapPeople(
  a: readonly { id: string; isBot: boolean; character: string; room?: RoomId }[],
  b: readonly { id: string; isBot: boolean; character: string; room?: RoomId }[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!;
    const q = b[i]!;
    if (p !== q && (p.id !== q.id || p.isBot !== q.isBot || p.character !== q.character || p.room !== q.room)) return false;
  }
  return true;
}

/** Same players in `room` (`id`, `character`, `lying`), for `RoomList`. */
export function sameRoomListPeople(a: readonly OtherPlayerView[], b: readonly OtherPlayerView[], room: RoomId, selfId: string | null): boolean {
  if (a === b) return true;
  let ia = 0;
  let ib = 0;
  while (true) {
    while (ia < a.length && (a[ia]!.room !== room || a[ia]!.id === selfId)) ia++;
    while (ib < b.length && (b[ib]!.room !== room || b[ib]!.id === selfId)) ib++;
    if (ia === a.length && ib === b.length) return true;
    if (ia === a.length || ib === b.length) return false;
    const p = a[ia++]!;
    const q = b[ib++]!;
    if (p !== q && (p.id !== q.id || p.character !== q.character || p.lying !== q.lying)) return false;
  }
}

/** Shallow element-by-element equality for arrays. */
export function sameArrayShallow<T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Same invalid minimap markers (#802), in the same order. */
export function sameInvalidMarkers(a: readonly InvalidMarker[], b: readonly InvalidMarker[]): boolean {
  return a === b || (a.length === b.length && a.every((m, i) => m.room === b[i]!.room && m.character === b[i]!.character));
}

/** Element-by-element equality for Sets. */
export function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}
