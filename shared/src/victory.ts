// How the game ends (decided win conditions, docs/rules/rules-design.md): Mush win if the ship reaches Sol while any Mush
// is alive, humans win if it gets there with no Mush alive, humans win on reaching Eden even with Mush alive
// (actions/travel_to_eden.ts; owner, 2026-11-22, differs from eMush), Mush win the moment the last living human dies
// (checked in death.ts) or is converted (infection.ts; owner, 2026-12-27), and Mush win (`ship_destroyed`) if the hull hits 0 (hunters.ts) or every living player is
// inactive while playing (#484, owner 2026-11-22). There is no game length limit (decided 2026-10-22).

import { endingGlory } from "./endingGlory.ts";
import { settleGlory } from "./glory.ts";
import { clone, cloneState, fail, type ActionResult } from "./helpers.ts";
import { moderateName } from "./moderation.ts";
import { finalizeShipStats } from "./stats.ts";
import { crewTitlesFor } from "./titles.ts";
import type { Ending, GameState, PlayerView, Winner } from "./types.ts";

/** Who wins if the ship reaches Sol now (owner, 2026-10-22). Not Eden, which is always a human win (owner, 2026-11-22). */
export function winnerOnArrival(state: Readonly<GameState>): Winner {
  return state.players.some((p) => p.alive && p.role === "mush") ? "mush" : "humans";
}

/** True while playing once no living human is left, which is a Mush win. Called after a death or a conversion. */
export function noHumansLeft(state: Readonly<GameState>): boolean {
  return state.phase === "playing" && !state.players.some((p) => p.alive && p.role === "human");
}

/** True while playing (not in pre-selection) once at least one player is alive and every living player is inactive (#484, owner 2026-11-22). */
export function allLivingInactive(state: Readonly<GameState>): boolean {
  if (state.phase !== "playing" || state.preselection) return false;
  let anyAlive = false;
  for (const p of state.players) {
    if (!p.alive) continue;
    anyAlive = true;
    if (p.inactivity === undefined) return false;
  }
  return anyAlive;
}

/**
 * Ends the game at once with this winner: nothing more happens after it (actions, queues, cycles). The ending's glory
 * is paid first, to the players still alive (`endingGlory`), then sealed glory is revealed (`settleGlory`). The only
 * place `winner` is set; throws if called on an already-ended game. Mutates a state the caller already cloned.
 */
export function endGame(state: GameState, winner: Winner, ending: Ending): void {
  if (state.phase === "ended") throw new Error("endGame called on an already-ended game");
  for (const p of state.players) {
    p.current = null;
    p.queue = [];
  }
  endingGlory(state, winner, ending);
  finalizeShipStats(state);
  state.phase = "ended";
  state.winner = winner;
  state.ending = ending;
  settleGlory(state);
}

/**
 * The `retire` server input (#353): an admin force-ended the ship. Ends the game with no winner (`winner: null`,
 * `ending: "retired"`), drops every action under way and queued, pays no glory and reveals no roles (`viewFor` keeps
 * `crew: null`). Recorded like any input so moderators get a replay.
 */
export function retireGame(state: Readonly<GameState>): ActionResult {
  if (state.phase !== "playing") return fail("game_over");
  const next = cloneState(state);
  for (const p of next.players) {
    p.current = null;
    p.queue = [];
  }
  next.launched = null;
  next.phase = "ended";
  next.winner = null;
  next.ending = "retired";
  return { ok: true, state: next };
}

/** Ended-game crew reveal (`PlayerView.crew`); null while running or when staff retired the ship (#353). */
export function crewRevealView(state: Readonly<GameState>): PlayerView["crew"] {
  if (state.phase !== "ended" || state.ending === "retired") return null;
  return state.players.map(({ id, name, isBot, botKind, character, role, alive, deathCause, glory, stats, skills, bookSkill, mushSkills }) => ({
    id,
    name: moderateName(name),
    isBot,
    ...(botKind && { botKind }),
    character,
    role,
    alive,
    ...(deathCause !== undefined && { deathCause }),
    // The real score only; the human ledger is never revealed (owner, 2026-11-30).
    glory: { score: glory.score, byCause: clone(glory.byCause) },
    stats: clone(stats),
    // As the inspect panel shows them (#750); the Mush skills for a Mush seat only, so a human's row has no toggle.
    skills: [...skills],
    ...(bookSkill !== undefined && { bookSkill }),
    ...(role === "mush" && { mushSkills: [...mushSkills] }),
    titles: crewTitlesFor(state, id),
  }));
}
