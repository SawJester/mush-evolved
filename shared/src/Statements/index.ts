// Statements about the Mush, one file per type (owner, 2026-12-26). Fungal Vision (actions/fungal_vision.ts) shows two of
// different types, one true and one false.

import { rollInt } from "../rng.ts";
import type { GameState, PlayerState } from "../types.ts";
import { ActionNotUsedStatement } from "./actionNotUsed.ts";
import { ActionTotalStatement } from "./actionTotal.ts";
import { ActionUsedStatement } from "./actionUsed.ts";
import { HumansMetStatement } from "./humansMet.ts";
import { MushAliveStatement } from "./mushAlive.ts";
import { MushApParityStatement } from "./mushApParity.ts";
import { MushApSpentStatement } from "./mushApSpent.ts";
import { MushMessagesStatement } from "./mushMessages.ts";
import { MushTogetherStatement } from "./mushTogether.ts";
import { RecentActionStatement } from "./recentAction.ts";
import { RoomActionsStatement } from "./roomActions.ts";
import { RoomEntriesStatement } from "./roomEntries.ts";
import { SkillNotSelectedStatement } from "./skillNotSelected.ts";
import { SkillSelectedStatement } from "./skillSelected.ts";
import { SporesHeldStatement } from "./sporesHeld.ts";
import { SporesPulledStatement } from "./sporesPulled.ts";
import { SporesUsedStatement } from "./sporesUsed.ts";
import { StartingSporeStatement } from "./startingSpore.ts";
import type { Statement, StatementLine } from "./statement.ts";

/** Every type of statement. Add new ones here. */
export const STATEMENTS: readonly Statement[] = [
  new SporesPulledStatement(),
  new SporesUsedStatement(),
  new SporesHeldStatement(),
  new MushApSpentStatement(),
  new MushMessagesStatement(),
  new RecentActionStatement(),
  new ActionUsedStatement(),
  new ActionNotUsedStatement(),
  new ActionTotalStatement(),
  new SkillNotSelectedStatement(),
  new SkillSelectedStatement(),
  new RoomActionsStatement(),
  new RoomEntriesStatement(),
  new MushAliveStatement(),
  new MushApParityStatement(),
  new StartingSporeStatement(),
  new HumansMetStatement(),
  new MushTogetherStatement(),
];

/** The types a player sees at most once in a game. */
const ONCE: ReadonlySet<string> = new Set(STATEMENTS.filter((s) => s.once).map((s) => s.id));

/**
 * Two statements of different types, exactly one of them true, in an order that says nothing about which. A type isn't
 * drawn again until this player has seen every other one (`PlayerState.statementsUsed`); with one left over, it comes
 * first and the round starts again for the second. A `once` type never comes back. Spores held and Mush alive can always
 * be stated, so there are always two. Mutates a state the caller already cloned.
 */
export function drawStatements(state: GameState, player: PlayerState): [StatementLine, StatementLine] {
  const available = STATEMENTS.filter((s) => s.available(state));
  const first = drawType(state, player, available, []);
  const second = drawType(state, player, available, [first.id]);
  const firstIsTrue = rollInt(state, 2) === 0;
  // The other way round always works: a false "was used", a true "was not used" and a false "most recent" can name nearly
  // any action, and a true "no living Mush has" and a false "at least one has" nearly any skill.
  return makePair(state, player, first, second, firstIsTrue) ?? makePair(state, player, first, second, !firstIsTrue)!;
}

/**
 * Words both statements, never naming the same Mush action or skill in both (owner, 2026-12-26): "Spike was used on day 3" and
 * "Spike was not used on day 3" would tell nothing. Whichever is worded first limits the other, so the second goes first
 * if that fails. Null if the two can't be worded with these truths (only one action was ever used, or one skill selected).
 */
function makePair(state: GameState, player: PlayerState, first: Statement, second: Statement, firstIsTrue: boolean): [StatementLine, StatementLine] | null {
  const a = first.make(state, player, firstIsTrue);
  const b = a && second.make(state, player, !firstIsTrue, a.params);
  if (a && b) return [a, b];
  const d = second.make(state, player, !firstIsTrue);
  const c = d && first.make(state, player, firstIsTrue, d.params);
  return c && d ? [c, d] : null;
}

/** One type this player hasn't seen this round, marked as seen. `drawn`: what this use already drew, which a new round keeps as seen, with the `once` types. */
function drawType(state: GameState, player: PlayerState, available: readonly Statement[], drawn: readonly string[]): Statement {
  let used = player.statementsUsed ?? [];
  let unseen = available.filter((s) => !used.includes(s.id));
  if (unseen.length === 0) {
    used = [...new Set([...used.filter((id) => ONCE.has(id)), ...drawn])];
    unseen = available.filter((s) => !used.includes(s.id));
  }
  const type = unseen[rollInt(state, unseen.length)]!;
  player.statementsUsed = [...used, type.id];
  return type;
}
