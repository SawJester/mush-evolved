// ---- The Mush's daily record ---------------------------------------------------
// What the Mush did on each day, for statements about past days (Statements/; owner, 2026-12-26): spores pulled, spores
// used, and AP paid for Mush-only actions. Server-only: it is in no view. A day spent wholly in
// pre-selection has no record; the day pre-selection ends does (owner). Nor does a day that was under way when a game
// stored before the ledger was loaded.
// Which Mush-only actions were used is kept per day, and for the whole game in `GameState.mushActions`; `GameState.mushRooms`
// counts them, and the Mush's entries through doors, by room.
// Mush chat is counted by cycle in the same way (`GameState.mushChat`), since old chat pages leave the state.

import { dayOf } from "./helpers.ts";
import type { GameState, MushCycle, MushDay, PlayerState, RoomId } from "./types.ts";

/** Starts today's record, unless there is one or it is still pre-selection. Called as each day begins and when the Mush are chosen. Mutates a state the caller already cloned. */
export function openMushDay(state: GameState): void {
  const { day } = dayOf(state);
  if (state.preselection || state.mushLedger.some((d) => d.day === day)) return;
  state.mushLedger.push({ day, pulled: 0, used: 0, ap: 0, actions: {}, met: [] });
}

/** Starts this cycle's Mush chat count, as `openMushDay` does the day's: as each cycle begins and when the Mush are chosen. Mutates a state the caller already cloned. */
export function openMushCycle(state: GameState): void {
  if (state.preselection || state.mushChat.some((c) => c.cycle === state.cycle)) return;
  state.mushChat.push({ cycle: state.cycle, sent: 0 });
}

/**
 * A cycle ends, before anything it brings: who shares one of `rooms` with a living Mush. The caller passes the Daedalus's
 * own, leaving out patrol ships and the Icarus (owner, 2026-12-26); importing them here would be an import cycle. Each human counts once a day; two Mush in one room count the cycle once. Mutates
 * a state the caller already cloned.
 */
export function recordCycleEnd(state: GameState, rooms: readonly RoomId[]): void {
  const { day } = dayOf(state);
  const today = state.mushLedger.find((d) => d.day === day);
  let together = false;
  for (const room of rooms) {
    const here = state.players.filter((p) => p.alive && p.room === room);
    const mush = here.filter((p) => p.role === "mush").length;
    if (mush === 0) continue;
    if (mush >= 2) together = true;
    for (const p of here) if (today && p.role === "human" && !today.met.includes(p.id)) today.met.push(p.id);
  }
  if (together && state.mushTogether !== null) state.mushTogether += 1;
}

/** The counted cycles before this one, oldest first. */
export function finishedMushCycles(state: Readonly<GameState>): MushCycle[] {
  return state.mushChat.filter((c) => c.cycle < state.cycle);
}

/** A player posts in the Mush channel. */
export function recordMushMessage(state: GameState): void {
  const now = state.mushChat.find((c) => c.cycle === state.cycle);
  if (now) now.sent += 1;
}

/** The recorded days before today, oldest first. */
export function finishedMushDays(state: Readonly<GameState>): MushDay[] {
  const { day } = dayOf(state);
  return state.mushLedger.filter((d) => d.day < day);
}

function record(state: GameState, field: "pulled" | "used" | "ap", amount: number): void {
  const { day } = dayOf(state);
  const today = state.mushLedger.find((d) => d.day === day);
  if (today) today[field] += amount;
}

/** A Mush pulls spores, by extraction or from a Fairy Ring: held by them, and counted in the faction's day. */
export function pullSpores(state: GameState, mush: PlayerState, amount: number): void {
  mush.spores += amount;
  state.sporesToday += amount;
  record(state, "pulled", amount);
}

/**
 * A Mush finds a spore in an expedition's Mush trap (#888). Not an extraction, so it counts toward neither the
 * faction's daily limit nor the day's record. Returns false, with nothing gained, at the holding limit.
 */
export function findSpore(state: GameState, mush: PlayerState): boolean {
  if (mush.spores >= state.config.spores.max) return false;
  mush.spores += 1;
  return true;
}

/** A Mush uses spores, whatever for. The one place spores are spent (a cure just drops them, infection.ts). */
export function spendSpores(state: GameState, mush: PlayerState, amount: number): void {
  mush.spores -= amount;
  record(state, "used", amount);
}

/** The name an action goes by in the record. The three iTrackie hacks read the same to players ("Hack an iTrackie"), so they are one action. */
export const mushActionName = (type: string): string => (type === "radio_piracy_room" || type === "radio_piracy_item" ? "radio_piracy" : type);

/** A Mush does a Mush-only action that its history keeps (`Action.mushOnly`, `Action.recorded`); a failed one counts, as there. `room` is where they were as they began it. */
export function recordMushAction(state: GameState, type: string, room: RoomId): void {
  const name = mushActionName(type);
  const { mushActions, mushRooms } = state;
  if (mushRooms.actions) mushRooms.actions[room] = (mushRooms.actions[room] ?? 0) + 1;
  mushActions.last = name;
  if (mushActions.totals) mushActions.totals[name] = (mushActions.totals[name] ?? 0) + 1;
  const { day } = dayOf(state);
  const today = state.mushLedger.find((d) => d.day === day);
  if (today) today.actions[name] = (today.actions[name] ?? 0) + 1;
}

/** A Mush comes into `room` through a door (spot.ts `arrive`): walking, thrown out or wheeled there (owner, 2026-12-26). Not by landing a ship. */
export function recordMushEntry(state: GameState, room: RoomId): void {
  const { entries } = state.mushRooms;
  if (entries) entries[room] = (entries[room] ?? 0) + 1;
}

/** Every Mush action used this game, as far as the record goes back. */
export function usedMushActions(state: Readonly<GameState>): ReadonlySet<string> {
  const { last, totals } = state.mushActions;
  return new Set([...Object.keys(totals ?? {}), ...state.mushLedger.flatMap((d) => Object.keys(d.actions)), ...(last === null ? [] : [last])]);
}

/** A Mush pays AP for a Mush-only action (`Action.mushOnly`). */
export function recordMushAp(state: GameState, ap: number): void {
  record(state, "ap", ap);
}
