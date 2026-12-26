// Inactive and super inactive (#145; owner, 2026-10-31; AP-full check dropped 2026-11-23 to match eMush). Measured in real
// time, not cycles: at a cycle change, a player who hasn't connected for `inactivity.inactiveAfterHours` goes inactive
// regardless of AP; once `inactivity.superAfterHours` have passed since they last connected, an inactive player is super
// inactive. Connecting clears both at once. The rules read no clock: the server says who is connected and when (`seen`), and
// when each clock cycle begins (the `cycle` input's `at`). Single player has no clock cycles, so nobody there goes inactive.
// Going inactive costs titles (titles.ts), ends an Outcast's curse, and gets them out of bed (bed.ts). Going super inactive leaves critical items behind (critical.ts). Both statuses are public.
// The room sees a public line when someone goes inactive (`fellAsleep`) and when they come back (`wokeUp`; owner, 2026-12-25, #875), none for super inactive.

import { getUp } from "./bed.ts";
import { leaveBehind } from "./critical.ts";
import { endIfAllInactive } from "./death.ts";
import { fail, findPlayer, cloneState, type ActionResult } from "./helpers.ts";
import { logPrivate, logPublic } from "./log.ts";
import { refreshTitles } from "./titles.ts";
import type { GameState, Inactivity, PlayerId, PlayerState } from "./types.ts";

export type { Inactivity };

const HOUR_MS = 3_600_000;

/** Inactive or worse: no title, a punch on them lands more often, and no Transfer onto them. */
export function isInactive(p: Readonly<PlayerState>): boolean {
  return p.inactivity !== undefined;
}

/** Super inactive: Logistics skips them. */
export function isSuperInactive(p: Readonly<PlayerState>): boolean {
  return p.inactivity === "super_inactive";
}

/** The player's inactivity status, if any (statuses.ts). */
export function inactivityOf(p: Readonly<PlayerState>): Inactivity | null {
  return p.inactivity ?? null;
}

/**
 * Makes `p` inactive (or worse) now. `from`: the first cycle they are inactive at the start of (`inactiveFrom`): the
 * cycle just begun at a cycle change, the next one otherwise. Mutates a state the caller already cloned; the caller
 * refreshes titles, and logs it: `fellAsleep`, or the `leftShip` line of someone leaving in pre-selection.
 */
export function goInactive(state: GameState, p: PlayerState, level: Inactivity, from: number): void {
  p.inactivity = level;
  p.inactiveFrom = from;
  // An Outcast's curse ends when they go inactive (eMush; owner, 2026-10-31).
  if (p.outcastBy !== undefined) {
    delete p.outcastBy;
    logPrivate(state, p.id, "outcastEnded");
  }
  // Free any bed they were lying in (abdication, ban, or cycle inactivity; owner, 2026-11-28).
  getUp(p);
}

/**
 * Called as a clock cycle begins at server time `at`. A living player (human or Mush, not a bot) not seen for
 * `inactiveAfterHours` goes inactive regardless of AP; an inactive one not seen for `superAfterHours` goes super
 * inactive. A player the rules haven't seen yet starts counting now. Mutates a state the caller already cloned.
 */
export function inactivityCycle(state: GameState, at: number): void {
  const { inactiveAfterHours, superAfterHours } = state.config.inactivity;
  let changed = false;
  for (const p of state.players) {
    if (!p.alive || p.isBot) continue;
    if (p.lastSeenAt === undefined) {
      p.lastSeenAt = at;
      continue;
    }
    const away = at - p.lastSeenAt;
    if (p.inactivity === undefined) {
      if (away < inactiveAfterHours * HOUR_MS) continue;
      goInactive(state, p, "inactive", state.cycle);
      logPublic(state, p.room, "fellAsleep", { name: p.character });
      changed = true;
    }
    // Checked straight after, so a long gap between cycles goes straight to super inactive.
    if (p.inactivity === "inactive" && away >= superAfterHours * HOUR_MS) {
      p.inactivity = "super_inactive";
      // They leave every critical and supercritical item in their room, Mush or not (critical.ts, #517).
      leaveBehind(state, p, p.room, false);
    }
  }
  if (changed) {
    refreshTitles(state);
    endIfAllInactive(state);
  }
}

/**
 * These players are connected at server time `at`: either status ends. A title doesn't come back (titles.ts), but a
 * vacant one may now go to them. Returns whether anything changed. Mutates a state the caller already cloned.
 */
export function markSeen(state: GameState, ids: readonly PlayerId[], at: number): boolean {
  let changed = false;
  let woke = false;
  for (const id of ids) {
    const p = findPlayer(state, id);
    // Nobody plays an unclaimed body (#529): only taking it over wakes it.
    if (!p || p.unclaimed) continue;
    if (p.lastSeenAt !== at) {
      p.lastSeenAt = at;
      changed = true;
    }
    if (p.inactivity !== undefined) {
      delete p.inactivity;
      delete p.inactiveFrom;
      if (p.alive) logPublic(state, p.room, "wokeUp", { name: p.character });
      changed = woke = true;
    }
  }
  if (woke) refreshTitles(state);
  return changed;
}

/** The `seen` input: the server's list of connected players (by body) and the time. Fails with `unchanged` when it changes nothing, so it isn't recorded. */
export function seen(state: GameState, ids: readonly PlayerId[], at: number): ActionResult {
  if (state.phase !== "playing") return fail("game_over");
  const next = cloneState(state);
  return markSeen(next, ids, at) ? { ok: true, state: next } : fail("unchanged");
}

/** The `inactivate` input: the server makes a seat inactive at once, without the thresholds (a banned account; #23, owner 2026-10-29). */
export function inactivate(state: GameState, id: PlayerId): ActionResult {
  if (state.phase !== "playing") return fail("game_over");
  const p = findPlayer(state, id);
  if (!p) return fail("no_player");
  if (!p.alive || isInactive(p)) return fail("unchanged");
  const next = cloneState(state);
  const body = findPlayer(next, id)!;
  goInactive(next, body, "inactive", next.cycle + 1);
  logPublic(next, body.room, "fellAsleep", { name: body.character });
  refreshTitles(next);
  endIfAllInactive(next);
  return { ok: true, state: next };
}
