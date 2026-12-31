// What your character should walk up to for what you're doing: the target of the action you just
// started, or the door for a move (a move takes as long as any action; the room changes at its end). Read from the view's action queue, so the walk follows the queue and never holds it up:
// an action sent while idle walks at once; one waiting in the queue walks when the view shows it
// begun (a timed one as `current`, an instant one by leaving the queue once nothing is under way).
// Clearing the queue walks nowhere. Your roommates see the walk only for a public action (owner, 2026-10-20):
// walking up to what a private, secret or covert action is on would give it away.
// A public take or drop walks you to the room's shelf (owner, 2026-12-31). Bodies and support drones lie on the floor
// instead: taking one walks you up to it, and dropping one leaves you where you are.

import { useCallback, useEffect, useRef, useState } from "react";
import { ACTIONS, CORPSE_ITEM, SUPPORT_DRONE_ITEM, actionTarget, actionVisibility, doorTo, endsAccommodation, type Action, type ItemView, type PlayerView, type RoomId, type Target } from "@mush2/shared";

/**
 * A walk request: up to a target, to the door of a room you're moving to, or to the room's shelf. `n` changes on every
 * request, so acting on the same thing again walks back to it.
 */
export interface ActingOn {
  target: Target | { kind: "door"; to: RoomId } | { kind: "shelf" };
  n: number;
  /** The action is public, so the walk is sent to the server for your roommates to see. */
  share: boolean;
  /**
   * Going about with someone (party.ts), whether you `bring` them along (a move takes both through the door), `leave` them
   * (the action ends a wheelchair push, `endsAccommodation`) or `stay` with them, walking nowhere.
   */
  party: "bring" | "leave" | "stay";
  /** Opening a terminal (`access`): the server seats you there (#192), so the walk up to it isn't sent. */
  seats?: boolean;
}

/** The items you hold and the ones in your room, as separate lists. */
type ItemLists = readonly (readonly Pick<ItemView, "id" | "type">[])[];

/** Whether `action` moves an ordinary item to or from the room's shelf, rather than something that lies on the floor. */
function usesShelf(action: Action, items: ItemLists): boolean {
  if (action.type !== "take" && action.type !== "drop") return false;
  const item = items.flat().find((i) => i.id === action.item);
  return item?.type !== CORPSE_ITEM && item?.type !== SUPPORT_DRONE_ITEM;
}

type Queue = Pick<PlayerView["you"], "current" | "queue">;

/**
 * The action that began between two views of your queue, if any: a new action under way, or, once
 * nothing is under way any more, the last of the instant actions that left the queue. Clearing the
 * queue begins nothing (what's under way stays).
 */
export function begun(prev: Queue, next: Queue): Action | undefined {
  if (next.current) return next.current.since !== prev.current?.since ? next.current.action : undefined;
  if (prev.current && next.queue.length < prev.queue.length) return prev.queue[prev.queue.length - next.queue.length - 1];
  return undefined;
}

export function useActingOn(
  you: PlayerView["you"] | undefined,
  statuses?: readonly string[],
  /** Watching another room through a camera: what doesn't end that walks you nowhere, then or once it ends (#861). */
  watching = false,
  items: ItemLists = [],
): { actingOn: ActingOn | null; sentCount: number; sent: (action: Action) => void; /** Drops the last request, so nothing walks for it any more. */ forget: () => void } {
  const [actingOn, setActingOn] = useState<ActingOn | null>(null);
  /** Actions sent so far, queued or not: sending any of them gets you up from a chair (IsoRoom). */
  const [sentCount, setSentCount] = useState(0);
  /** Never starts over, so a request is told from an older one even after `forget`. */
  const requests = useRef(0);
  const walkFor = (action: Action | undefined) => {
    if (action && watching && !ACTIONS[action.type].endsWatching) return;
    const to = action && doorTo(action);
    const named = to ? { kind: "door" as const, to } : action && actionTarget(action);
    if (!action || !named) return;
    const visibility = actionVisibility(action.type, statuses ? { statuses } : undefined);
    const shelf = visibility === "public" && usesShelf(action, items);
    const target = shelf ? { kind: "shelf" as const } : named;
    const party = to ? "bring" : you && endsAccommodation(action, you.id, visibility) ? "leave" : "stay";
    const n = ++requests.current;
    setActingOn({ target, n, share: visibility === "public", party, ...(action.type === "access" && { seats: true }) });
  };

  const before = useRef(you);
  // biome-ignore lint/correctness/useExhaustiveDependencies: walkFor only sets state.
  useEffect(() => {
    const prev = before.current;
    before.current = you;
    if (prev && you) walkFor(begun(prev, you));
  }, [you]);

  /** Call on sending an action: if nothing is under way or waiting, it starts now. */
  const sent = (action: Action) => {
    setSentCount((n) => n + 1);
    if (you && !you.current && you.queue.length === 0) walkFor(action);
  };
  const forget = useCallback(() => setActingOn(null), []);
  return { actingOn, sentCount, sent, forget };
}
