// ---- Pre-selection ----------------------------------------------------------
// Decided 2026-10-13 (docs/rules/rules-design.md, "Joining and Mush selection"). A multiplayer ship launches with nobody
// Mush (`config.preselection`). Players join it (`joinShip`, a server input) until it fills or the deadline cycle
// begins, whichever comes first; then `selectMush` picks the Mush from whoever joined, `mushCount` of them (Auto:
// `twoMushAbove` or fewer players get 1, more get 2; a fixed count is capped at the players minus 2). Titles and the first rebel call wait for selection too. Meanwhile there are no spore
// actions and no combat (punch, weapons): their actions refuse with `IN_PRESELECTION` (actions/action.ts).
//
// Stopgap (owner, 2026-10-24): with fewer than `minPlayers` aboard at selection, every human dies at once, so the
// game ends with the Mush win.
//
// Leaving (#529, owner 2026-11-28): a living player can leave during pre-selection (`leaveShip`, a server input). The
// body stays where it is, unclaimed and inactive, with its bonds, channels and skills; what it carried drops into its
// room, except its private and owned items (the iTrackie, an owned blaster). The next joiner who picks that character takes the body over where it was left (`joinShip`). Unclaimed bodies
// don't count toward the seats, the Mush count or the stopgap, are never chosen as Mush, and one left at selection
// stays aboard for good as an inactive human.
//
// Kicked for inactivity (#714, owner 2026-12-13): from day 3, cycle 2 until the deadline cycle, a player already
// inactive when the previous cycle began leaves as with Leave ship, at the cycle change (`kickInactive`).

import { updateMaxValues } from "./adjustStats.ts";
import { neronAnnounce, pushChat } from "./chat.ts";
import { newItemId } from "./items.ts";
import { endIfAllInactive, killPlayer } from "./death.ts";
import { cloneState, fail, findPlayer, type ActionResult } from "./helpers.ts";
import { goInactive } from "./inactivity.ts";
import { sameContainer } from "./items.ts";
import { logPrivate, logPublic, startLogSeen } from "./log.ts";
import { callNextRebel } from "./comms.ts";
import { grantCleanExtractions } from "./cleanExtraction.ts";
import { rollAtSelection } from "./lostAnalysis.ts";
import { recordSelection } from "./theList.ts";
import { startHumansLeft } from "./humansLeft.ts";
import { startHunters } from "./hunters.ts";
import { recordPublicMoment } from "./moments.ts";
import { rollShuffle, streamFor } from "./rng.ts";
import { catArrival } from "./schrodinger.ts";
import { newPlayer, spawnSelectionItems, startInventory } from "./gameInit.ts";
import { MUSH_SEAT_MARGIN } from "./setups.ts";
import { hasImmunityTrait, removeStatus } from "./statuses.ts";
import { ambitiousGlory, assignTitles, initialTitleHistory } from "./titles.ts";
import { endGame } from "./victory.ts";
import type { GameState, PlayerId, PlayerState, PreselectionRules, Seat } from "./types.ts";
import { openMushCycle, openMushDay } from "./mushLedger.ts";

/** A body whose player left during pre-selection, which a joiner can take over (#529). */
export function isUnclaimed(p: Readonly<PlayerState>): boolean {
  return p.unclaimed === true;
}

/** The players a ship counts as aboard for its seats, its Mush count and the stopgap: everyone but unclaimed bodies. */
export function claimedPlayers(state: Readonly<GameState>): PlayerState[] {
  return state.players.filter((p) => !isUnclaimed(p));
}

/**
 * A player boards the ship. `doubled`: the seats with two tickets if this join fills the ship (`selectMush`). Only in pre-selection, with a seat free and a character of its lineup nobody aboard plays. Picking the
 * character of an unclaimed body takes that body over (#529): `seat.id` must be the body's.
 */
export function joinShip(state: GameState, seat: Seat, doubled?: readonly PlayerId[]): ActionResult {
  const rules = state.config.preselection;
  if (!rules || !state.preselection || state.phase !== "playing" || claimedPlayers(state).length >= rules.seats) return fail("ship_closed");
  // A character the ship's lineup doesn't offer (an alternate not rolled in, or the one it replaced) is as good as
  // taken: the lobby asks the joiner to pick again.
  if (!state.lineup.includes(seat.character)) return fail("character_taken");
  const body = state.players.find((p) => p.character === seat.character);
  if (body && !isUnclaimed(body)) return fail("character_taken");
  if (body ? body.id !== seat.id : state.players.some((p) => p.id === seat.id)) return fail("duplicate_seat");
  const next = cloneState(state);
  if (body) takeOver(next, findPlayer(next, body.id)!, seat);
  else {
    const player = newPlayer(seat, next.config, next.cycle, "human");
    next.players.push(player);
    updateMaxValues(next, player); // `newPlayer` stores the configured caps; fold in starting skills and modifiers (#267)
    startLogSeen(next, player);
    for (const item of [...startInventory(next.config, seat.id), ...catArrival(next.config, seat.character, seat.id)]) next.items.push({ id: newItemId(next), ...item });
    logPublic(next, player.room, "crewAwoke", { name: player.character }); // NEW_CREW_MEMBER (#869); a takeover has its own line
  }
  if (claimedPlayers(next).length >= rules.seats) selectMush(next, doubled);
  return { ok: true, state: next };
}

/**
 * The joiner plays the unclaimed body from where it was left: its vitals, gameplay `stats` (kept from pre-selection),
 * skills, bonds, channels and room. Both statuses end (connecting would end the inactivity anyway); the room sees a
 * line naming only the character.
 */
function takeOver(state: GameState, body: PlayerState, seat: Seat): void {
  delete body.unclaimed;
  delete body.inactivity;
  delete body.inactiveFrom;
  // The new player's absence counts from their own first sighting (inactivity.ts).
  delete body.lastSeenAt;
  body.name = seat.name;
  body.isBot = seat.isBot;
  if (seat.botKind !== undefined) body.botKind = seat.botKind;
  else delete body.botKind;
  logPublic(state, body.room, "tookOverBody", { name: body.character });
}

/**
 * The `leave` input (#529): the server takes `id`'s player off the ship. Only a living, claimed player on a ship in
 * pre-selection (single player has none). The body stays, unclaimed and inactive at once (and gets up from any bed);
 * what it carries drops into its room, except its private and owned items, and the room sees a line naming only the
 * character. Its action under way and queue are dropped.
 */
export function leaveShip(state: GameState, id: PlayerId): ActionResult {
  if (!state.config.preselection || !state.preselection || state.phase !== "playing") return fail("ship_closed");
  const p = findPlayer(state, id);
  if (!p) return fail("no_player");
  // Dead players leaving is #182.
  if (!p.alive) return fail("dead");
  if (isUnclaimed(p)) return fail("unclaimed");
  const next = cloneState(state);
  vacate(next, findPlayer(next, id)!, next.cycle + 1);
  return { ok: true, state: next };
}

/**
 * The body changes of leaving the ship (`leaveShip`, `kickInactive`): unclaimed and inactive (`inactiveFrom` as in
 * `goInactive`), what it carries dropped into its room but its own items, its action and queue gone, and the room's
 * `leftShip` line naming only the character. Mutates a state the caller already cloned.
 */
function vacate(state: GameState, body: PlayerState, inactiveFrom: number): void {
  const id = body.id;
  const mine = { kind: "player", id } as const;
  for (const item of state.items) {
    // Its own items stay on the body for whoever takes it over (owner, 2026-11-28): the iTrackie, an owned blaster.
    if (!sameContainer(item.at, mine) || item.owner === id) continue;
    delete item.hiddenBy;
    item.at = { kind: "room", id: body.room };
  }
  body.current = null;
  body.queue = [];
  body.unclaimed = true;
  // A super inactive player kicked for inactivity (#714) stays super inactive.
  goInactive(state, body, body.inactivity ?? "inactive", inactiveFrom);
  logPublic(state, body.room, "leftShip", { name: body.character });
}

/**
 * Called as each clock cycle begins, after the inactivity check (#714, owner 2026-12-13): from `inactiveKickFrom` until
 * the cycle before the deadline, every living, claimed player already inactive when the previous cycle began
 * (`inactiveFrom` at most the previous cycle) leaves the ship as with `leaveShip`, and the room sees the same line. So
 * each one shows as inactive for a whole cycle first. Never at the deadline cycle or after selection, and never in single
 * player, which has no clock cycles. Returns the bodies left, in seat order, for the server to free their seats.
 * Mutates a state the caller already cloned.
 */
export function kickInactive(state: GameState): PlayerId[] {
  const rules = state.config.preselection;
  if (!rules || !state.preselection || state.phase !== "playing") return [];
  if (state.cycle < cycleNumber(state, rules.inactiveKickFrom) || state.cycle >= preselectionDeadline(state, rules)) return [];
  const kicked = state.players.filter((p) => p.alive && !isUnclaimed(p) && p.inactiveFrom !== undefined && p.inactiveFrom <= state.cycle - 1);
  for (const p of kicked) vacate(state, p, p.inactiveFrom!);
  return kicked.map((p) => p.id);
}

/** The global cycle number of a day and cycle of the game's calendar (day 1, cycle 1 is cycle 1). */
function cycleNumber(state: Readonly<GameState>, at: { day: number; cycle: number }): number {
  return (at.day - 1) * state.config.cyclesPerDay + at.cycle;
}

/** The global cycle at whose start Mush are chosen, if the ship hasn't filled first. */
export function preselectionDeadline(state: Readonly<GameState>, rules: PreselectionRules): number {
  return cycleNumber(state, rules.endsOn);
}

/**
 * Called as each cycle begins: picks the Mush once the deadline cycle has come, with `doubled` as in `selectMush`.
 * Mutates a state the caller already cloned.
 */
export function preselectionCycle(state: GameState, doubled?: readonly PlayerId[]): void {
  const rules = state.config.preselection;
  if (rules && state.preselection && state.phase === "playing" && state.cycle >= preselectionDeadline(state, rules)) selectMush(state, doubled);
}

/**
 * Whether a `join` or `cycle` applied to `state` now would pick the Mush (#689): a join that fills the last seat, or the
 * cycle that reaches the deadline. May say yes for one the rules then refuse; never no for one that picks.
 */
export function selectsMush(state: Readonly<GameState>, kind: "join" | "cycle"): boolean {
  const rules = state.config.preselection;
  if (!rules || !state.preselection || state.phase !== "playing") return false;
  // A join always adds a claimed player, new or taking over an unclaimed body.
  if (kind === "join") return claimedPlayers(state).length + 1 >= rules.seats;
  return state.cycle + 1 >= preselectionDeadline(state, rules);
}

/**
 * The accounts whose double-ticket setting the Mush draw needs (#690) if a `kind` input applied to `state` picks the
 * Mush; null when it doesn't, or when no seat has an account. `seatAccounts`: each seat's account, a joining one included.
 */
export function doubleTicketAccounts(state: Readonly<GameState>, kind: "join" | "cycle", seatAccounts: Readonly<Record<PlayerId, string>>): string[] | null {
  if (!selectsMush(state, kind)) return null;
  const ids = [...new Set(Object.values(seatAccounts))];
  return ids.length > 0 ? ids : null;
}

/** The seats whose account is in `on`: the selecting input's `doubled`. */
export function doubledSeats(seatAccounts: Readonly<Record<PlayerId, string>>, on: ReadonlySet<string>): PlayerId[] {
  return Object.entries(seatAccounts)
    .filter(([, accountId]) => on.has(accountId))
    .map(([seat]) => seat);
}

/** How many Mush `selectMush` makes from `aboard` players (`PreselectionRules.mushCount`). */
export function mushWanted(rules: PreselectionRules, aboard: number): number {
  if (rules.mushCount === "auto") return aboard > rules.twoMushAbove ? 2 : 1;
  return Math.max(1, Math.min(rules.mushCount, aboard - MUSH_SEAT_MARGIN));
}

/**
 * The Mush draw (#689): one ticket for each eligible human, two for those in `doubled` (the accounts with the
 * double-ticket setting on, read by the server; ids that aren't eligible get nothing). The tickets are shuffled with the
 * seeded RNG and names are taken in order, skipping one already picked. With none doubled the tickets are exactly the
 * eligible list, so every seed picks what it did before.
 */
export function drawMush(state: GameState, eligible: readonly PlayerState[], wanted: number, doubled: readonly PlayerId[]): PlayerState[] {
  const twice = new Set(doubled);
  const tickets = [...eligible, ...eligible.filter((p) => twice.has(p.id))];
  const picked: PlayerState[] = [];
  for (const p of rollShuffle(state, tickets)) {
    // Not `>=`: like the `slice` this replaced, a count that isn't a number (a malformed stored config) picks nobody.
    if (!(picked.length < wanted)) break;
    if (!picked.includes(p)) picked.push(p);
  }
  return picked;
}

/**
 * Ends pre-selection: picks the Mush with the seeded RNG from the living humans (`drawMush`, `doubled` getting two
 * tickets each; it is never stored), issues the titles, and the first
 * rebel base calls. Each new Mush is told privately; the crew gets a system message in global chat that the Mush
 * have been chosen, without names. Mutates a state the caller already cloned.
 */
export function selectMush(state: GameState, doubled: readonly PlayerId[] = []): void {
  const rules = state.config.preselection;
  if (!rules || !state.preselection) return;
  state.preselection = false;
  // The day pre-selection ends counts (owner, 2026-12-26).
  openMushDay(state);
  openMushCycle(state);
  // Unclaimed bodies (#529) count for nothing here and are never made Mush: they stay aboard as inactive humans.
  const aboard = claimedPlayers(state).filter((p) => p.alive);
  // Owner, 2026-12-16: everyone alive starts the game proper on the same AP, whatever they had (unclaimed bodies too).
  for (const p of state.players) if (p.alive) p.ap = Math.min(p.maxAp, state.config.selectionAp);
  // Owner, 2026-12-30: everyone starts clean, so no new Mush can extract spores under dirt they already had. Silent.
  for (const p of state.players) removeStatus(p, "dirty");
  const wanted = mushWanted(rules, aboard.length);
  // A Mush made by the dev role cheat already counts.
  const already = aboard.filter((p) => p.role === "mush").length;
  const eligible = aboard.filter((p) => p.role === "human" && !hasImmunityTrait(p));
  for (const p of drawMush(state, eligible, Math.max(0, wanted - already), doubled)) {
    p.role = "mush";
    p.alpha = true;
    // Satiety and the empty-stomach count carry on as they were (owner, 2026-12-28).
    updateMaxValues(state, p); // the folds now skip their diseases (#267)
    p.convertedNotice = true; // the pop-up with their goal (web hud/ConvertedDialog.tsx)
    logPrivate(state, p.id, "chosenMush");
  }
  startHumansLeft(state);
  recordPublicMoment(state, "mushChosen");
  // Its own stream, derived from the current one without moving it, so later rolls stay where they were.
  grantCleanExtractions(state, { rng: streamFor(state.rng, "clean-extraction") });
  pushChat(state, "global", { from: null, isBot: false, text: "", system: { key: "mushChosen" } });
  neronAnnounce(state, "neronStartGame");
  state.titles = assignTitles(state.players);
  state.titleHistory.push(...initialTitleHistory(state.titles, state.cycle));
  ambitiousGlory(state);
  callNextRebel(state);
  rollAtSelection(state);
  recordSelection(state);
  startHunters(state);
  spawnSelectionItems(state);

  if (aboard.length < rules.minPlayers) {
    endGame(state, "mush", "humans_dead");
    // Every human dies, unclaimed bodies too.
    for (const p of state.players) if (p.alive && p.role === "human") killPlayer(state, p, "daedalus_destroyed");
  } else {
    endIfAllInactive(state);
  }
}
