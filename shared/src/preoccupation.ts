// Being preoccupied (owner, 2026-12-25, #861): busy with something in your room that other things can end. Four kinds:
// in a bed, at a terminal, watching a camera, and in a wheelchair push (pushing or pushed). Nobody is in two at once:
// whatever starts one calls `beginPreoccupation` when it takes effect, which ends the others.
//
// This file is the one place that says what ends each kind; a new kind is an entry in `KINDS`. Sitting on a chair isn't
// one (cosmetic). A fire ends none (owner, 2026-12-25). The kind is read from the fields that hold it (`lyingIn`,
// `spot`, `watching`, `pushedBy`), never stored or sent: beds, terminals and pushes are public, watching is secret.
// Things that take someone away altogether (leaving the room, death, a coma, a Transfer) are handled where they happen.

import { endPush, pushing } from "./accommodation.ts";
import type { ActionVisibility } from "./actions/action.ts";
import { endsAccommodation } from "./actionTarget.ts";
import { dragFromBed, getUp } from "./bed.ts";
import { withoutActor } from "./log.ts";
import { leaveTerminal } from "./spot.ts";
import type { Action, GameState, PlayerState } from "./types.ts";
import { stopWatching } from "./watching.ts";

export type Preoccupation = "bed" | "terminal" | "camera" | "push";

/** Something the player themselves does. */
export interface OwnAction {
  action: Action;
  def: { readonly timed: boolean; readonly endsWatching: boolean };
  visibility: ActionVisibility;
}

/** When in an action's life it is asked: `queued` (a timed one, on sending), `performed` (any, just before it takes effect) or `doneAtOnce` (one that skipped the queue, just after). */
type Stage = "queued" | "performed" | "doneAtOnce";

interface Kind {
  isIn(state: Readonly<GameState>, p: Readonly<PlayerState>): boolean;
  /** Whether doing `own` ends it at `stage`. */
  endedBy(p: Readonly<PlayerState>, own: OwnAction, stage: Stage): boolean;
  /** Ends it because of something `p` did. Called only while they are in it. */
  end(state: GameState, p: PlayerState): void;
  /** Ends it because `p` was attacked in public, if that differs. */
  attacked?(state: GameState, p: PlayerState): void;
}

const pushOf = (state: GameState, p: PlayerState): PlayerState | undefined => (p.pushedBy !== undefined ? p : pushing(state, p));

const KINDS: Record<Preoccupation, Kind> = {
  // Any timed action ends it, from the moment it is queued. Silent, but an attack writes `draggedFromBed`.
  bed: {
    isIn: (_, p) => p.lyingIn !== undefined || p.modifiers.includes("lying_down"),
    endedBy: (_, { action, def }, stage) => stage !== "doneAtOnce" && def.timed && action.type !== "lie_down" && action.type !== "get_up",
    end: (_, p) => getUp(p),
    attacked: dragFromBed,
  },
  // No action ends it by itself: closing the window does, which is a `walk`. Silent.
  terminal: {
    isIn: (_, p) => p.spot?.kind === "occupancy",
    endedBy: () => false,
    end: leaveTerminal,
    // The dead keep the place their body lay down at.
    attacked: (state, p) => p.alive && leaveTerminal(state, p),
  },
  // Every timed action but picking a skill, every terminal one, and `access` (`Action.endsWatching`). Always silent.
  camera: {
    isIn: (_, p) => p.watching !== undefined,
    endedBy: (_, { def }, stage) => stage !== "doneAtOnce" && def.endsWatching,
    end: (_, p) => stopWatching(p),
  },
  // A public action that walks either of them up to something, on sending only. Writes `accommodationEnded`.
  push: {
    isIn: (state, p) => pushOf(state as GameState, p as PlayerState) !== undefined,
    endedBy: (p, { action, visibility }, stage) => stage !== "performed" && endsAccommodation(action, p.id, visibility),
    end: (state, p) => withoutActor(() => endPush(state, pushOf(state, p)!)),
  },
};
const ALL = Object.keys(KINDS) as Preoccupation[];

/** What `p` is preoccupied with now. For the rules and tests only: "camera" is that player's secret. */
export const preoccupationsOf = (state: Readonly<GameState>, p: Readonly<PlayerState>): Preoccupation[] => ALL.filter((k) => KINDS[k].isIn(state, p));

/**
 * `p` is about to be preoccupied with `kind`: ends what they were in, their old push or camera included. Going straight
 * from one terminal to another ends nothing, since `occupy` moves them. Mutates a cloned state.
 */
export function beginPreoccupation(state: GameState, p: PlayerState, kind: Preoccupation): void {
  for (const k of ALL) if (!(k === "terminal" && kind === "terminal") && KINDS[k].isIn(state, p)) KINDS[k].end(state, p);
}

/** `p` does something themselves: ends what that ends. Mutates a cloned state. */
export function endByActing(state: GameState, p: PlayerState, own: OwnAction, stage: Stage): void {
  for (const k of ALL) if (KINDS[k].isIn(state, p) && KINDS[k].endedBy(p, own, stage)) KINDS[k].end(state, p);
}

/**
 * What being attacked does to `victim`, whoever did it, hit or miss (owner, 2026-12-25, #861): a player's attack
 * (rules.ts `knockOffTarget`), a hostile's, or a Space Rabies carrier's weapon or bite. It ends whatever they are
 * preoccupied with. Never call it for a covert or private attack: that would give it away. Mutates a cloned state.
 */
export function wasAttacked(state: GameState, victim: PlayerState): void {
  for (const k of ALL) if (KINDS[k].isIn(state, victim)) (KINDS[k].attacked ?? KINDS[k].end)(state, victim);
}
