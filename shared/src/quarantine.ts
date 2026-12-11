// Quarantine (#616; owner, 2026-12-05, #69; docs/plans/moderation.md, "Responses"): how a player a moderator kicks leaves
// the game. During pre-selection the seat is simply left (preselection.ts, `leaveShip`): the body stays unclaimed for
// the next joiner, with no quarantine. Once the Mush are chosen, NERON quarantines the character, which is a death
// (death.ts, cause `quarantined`): a corpse, the inventory on the floor and a Soul of the Forgotten beside it, no room
// line, and a NERON announcement with the role even when death announcements are off. Nobody loses morale or sanity,
// as with a trade. The Soul pays a merchant for one inactive crew member (merchants.ts).
//
// A server input only, like `inactivate`: no client can send it. `GameRoom.kick` sends it (#659); a pre-selection kick sends `leave` instead.

import { killPlayer } from "./death.ts";
import { cloneState, fail, findPlayer, type ActionResult } from "./helpers.ts";
import { isUnclaimed, leaveShip } from "./preselection.ts";
import type { GameState, PlayerId } from "./types.ts";

/** The `quarantine` input: `id`'s player is kicked. In pre-selection they leave the ship; afterwards NERON quarantines the character. */
export function quarantine(state: GameState, id: PlayerId): ActionResult {
  if (state.phase !== "playing") return fail("game_over");
  if (state.preselection) return leaveShip(state, id);
  const p = findPlayer(state, id);
  if (!p) return fail("no_player");
  if (!p.alive) return fail("dead");
  // Nobody plays an unclaimed body (#529), so there is no one to kick.
  if (isUnclaimed(p)) return fail("unclaimed");
  const next = cloneState(state);
  killPlayer(next, findPlayer(next, id)!, "quarantined");
  return { ok: true, state: next };
}
