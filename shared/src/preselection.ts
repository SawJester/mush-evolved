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

import { updateMaxValues } from "./adjustStats.ts";
import { neronAnnounce, pushChat } from "./chat.ts";
import { newItemId } from "./items.ts";
import { endIfAllInactive, killPlayer } from "./death.ts";
import { cloneState, fail, findPlayer, type ActionResult } from "./helpers.ts";
import { goInactive } from "./inactivity.ts";
import { sameContainer } from "./items.ts";
import { logPrivate, logPublic, startLogSeen } from "./log.ts";
import { callNextRebel } from "./comms.ts";
import { contaminateAtSelection } from "./infection.ts";
import { rollAtSelection } from "./lostAnalysis.ts";
import { recordSelection } from "./theList.ts";
import { startHunters } from "./hunters.ts";
import { rollShuffle, streamFor } from "./rng.ts";
import { catArrival } from "./schrodinger.ts";
import { newPlayer, spawnSelectionItems, startInventory } from "./rules.ts";
import { MUSH_SEAT_MARGIN } from "./setups.ts";
import { hasImmunityTrait } from "./statuses.ts";
import { ambitiousGlory, assignTitles } from "./titles.ts";
import { endGame } from "./victory.ts";
import type { GameState, PlayerId, PlayerState, PreselectionRules, Seat } from "./types.ts";

/** A body whose player left during pre-selection, which a joiner can take over (#529). */
export function isUnclaimed(p: Readonly<PlayerState>): boolean {
  return p.unclaimed === true;
}

/** The players a ship counts as aboard for its seats, its Mush count and the stopgap: everyone but unclaimed bodies. */
export function claimedPlayers(state: Readonly<GameState>): PlayerState[] {
  return state.players.filter((p) => !isUnclaimed(p));
}

/**
 * A player boards the ship. Only in pre-selection, with a seat free and a character of its lineup nobody aboard plays. Picking the
 * character of an unclaimed body takes that body over (#529): `seat.id` must be the body's.
 */
export function joinShip(state: GameState, seat: Seat): ActionResult {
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
  }
  if (claimedPlayers(next).length >= rules.seats) selectMush(next);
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
  const body = findPlayer(next, id)!;
  const mine = { kind: "player", id } as const;
  for (const item of next.items) {
    // Its own items stay on the body for whoever takes it over (owner, 2026-11-28): the iTrackie, an owned blaster.
    if (!sameContainer(item.at, mine) || item.privateTo === id || item.owner === id) continue;
    delete item.hiddenBy;
    item.at = { kind: "room", id: body.room };
  }
  body.current = null;
  body.queue = [];
  body.unclaimed = true;
  goInactive(body, "inactive");
  logPublic(next, body.room, "leftShip", { name: body.character });
  return { ok: true, state: next };
}

/** The global cycle at whose start Mush are chosen, if the ship hasn't filled first. */
export function preselectionDeadline(state: Readonly<GameState>, rules: PreselectionRules): number {
  return (rules.endsOn.day - 1) * state.config.cyclesPerDay + rules.endsOn.cycle;
}

/** Called as each cycle begins: picks the Mush once the deadline cycle has come. Mutates a state the caller already cloned. */
export function preselectionCycle(state: GameState): void {
  const rules = state.config.preselection;
  if (rules && state.preselection && state.phase === "playing" && state.cycle >= preselectionDeadline(state, rules)) selectMush(state);
}

/** How many Mush `selectMush` makes from `aboard` players (`PreselectionRules.mushCount`). */
export function mushWanted(rules: PreselectionRules, aboard: number): number {
  if (rules.mushCount === "auto") return aboard > rules.twoMushAbove ? 2 : 1;
  return Math.max(1, Math.min(rules.mushCount, aboard - MUSH_SEAT_MARGIN));
}

/**
 * Ends pre-selection: picks the Mush with the seeded RNG from the living humans, issues the titles, and the first
 * rebel base calls. Each new Mush is told privately; the crew gets a system message in global chat that the Mush
 * have been chosen, without names. Mutates a state the caller already cloned.
 */
export function selectMush(state: GameState): void {
  const rules = state.config.preselection;
  if (!rules || !state.preselection) return;
  state.preselection = false;
  // Unclaimed bodies (#529) count for nothing here and are never made Mush: they stay aboard as inactive humans.
  const aboard = claimedPlayers(state).filter((p) => p.alive);
  const wanted = mushWanted(rules, aboard.length);
  // A Mush made by the dev role cheat already counts.
  const already = aboard.filter((p) => p.role === "mush").length;
  const order = rollShuffle(
    state,
    aboard.filter((p) => p.role === "human" && !hasImmunityTrait(p)),
  );
  for (const p of order.slice(0, Math.max(0, wanted - already))) {
    p.role = "mush";
    p.alpha = true;
    // Hunger is human-only; the empty-stomach count restarts from now, for the satiety card.
    p.satiety = 0;
    p.satietyZeroSince = state.cycle;
    updateMaxValues(state, p); // the folds now skip their diseases (#267)
    p.convertedNotice = true; // the pop-up with their goal (web hud/ConvertedDialog.tsx)
    logPrivate(state, p.id, "chosenMush");
  }
  // Its own stream, derived from the current one without moving it, so later rolls stay where they were.
  contaminateAtSelection(state, { rng: streamFor(state.rng, "starting-contamination") });
  pushChat(state, "global", { from: null, isBot: false, text: "", system: { key: "mushChosen" } });
  neronAnnounce(state, "neronStartGame");
  state.titles = assignTitles(state.players);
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
