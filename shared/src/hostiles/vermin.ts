// The vermin (owner, 2026-12-08): the third hostile kind. 5 HP; spawns with 5 AP and 4 MP (max 8 each, +1 of each per
// cycle change); always guarding, like the pirate; moves for 1 MP. One action a turn, picked by its status:
//   - hungry (neither Full nor Pregnant): bite a player here > eat food here > move;
//   - Full: bite a player here > mate with another vermin here > move;
//   - Pregnant: with players here, move away (to a room without players if it can) > bite; alone, give birth.
// A hungry one moves towards an adjacent room with food in it, a full one towards one with another vermin, if any;
// otherwise it moves at random. In a burning room it moves out first (to a room not on fire if it can; owner,
// 2026-12-09). Full vermin take their turns before every other hostile. Full counts down at each cycle change before its turn (`HostileState.full`). Attacked
// in melee, it bites back if it can. A Mush spikes it to make it a Mush vermin (actions/spike.ts). Its statuses and
// whether it is Mush are never shown to humans; Mush players see which vermin are Mush (view.ts `viewFor`).
// The wiki's NPC page words this behaviour by hand (`wiki.npc.vermin.*` in wiki/src/content/i18n/, #893): change it there too.

import type { HostileOption } from "./actions/action.ts";
import { HOSTILE_BIRTH } from "./actions/birth.ts";
import { HOSTILE_BITE } from "./actions/bite.ts";
import { HOSTILE_EAT, foodIn } from "./actions/eat.ts";
import { HOSTILE_MATE } from "./actions/mate.ts";
import { HOSTILE_MOVE } from "./actions/move.ts";
import { HostileNpc, type HostileState } from "./hostile.ts";
import type { GameState, PlayerState, RoomId } from "../types.ts";

export const VERMIN = "vermin";

export class Vermin extends HostileNpc {
  readonly kind = VERMIN;

  override readonly actionsPerTurn = 1;

  override actions() {
    return [HOSTILE_BITE, HOSTILE_EAT, HOSTILE_MATE, HOSTILE_BIRTH, HOSTILE_MOVE];
  }

  /** Its regain, then a cycle off its Full status. */
  override regen(state: Readonly<GameState>, self: HostileState): void {
    super.regen(state, self);
    if (self.full !== undefined && --self.full <= 0) delete self.full;
  }

  /**
   * A full vermin acts before the non-full ones (owner, 2026-12-08). "Full" is as it will be on its turn, after `regen`
   * counts a cycle off: more than 1 left now.
   */
  override actsEarly(self: Readonly<HostileState>): boolean {
    return (self.full ?? 0) > 1;
  }

    override choose(state: GameState, self: Readonly<HostileState>, options: readonly HostileOption[]): HostileOption | null {
    const of = (type: HostileOption["data"]["type"]) => options.filter((o) => o.data.type === type);
    const pick = (list: readonly HostileOption[]) => (list.length > 0 ? super.choose(state, self, list) : null);
    const moves = of("move");
    const movesTo = (wanted: (room: RoomId) => boolean) => {
      const preferred = moves.filter((o) => o.data.type === "move" && wanted(o.data.to));
      return preferred.length > 0 ? preferred : moves;
    };
    const playersIn = (room: RoomId) => state.players.some((p) => p.alive && p.room === room);

    // A burning room comes first, whatever its status (owner, 2026-12-09).
    const escape = pick(this.fireEscapes(state, self, options));
    if (escape) return escape;
    if (self.pregnant) {
      if (playersIn(self.room)) return pick(movesTo((room) => !playersIn(room))) ?? pick(of("bite"));
      return pick(of("birth"));
    }
    if (self.full) {
      const otherVermin = (room: RoomId) => state.hostiles.some((h) => h.id !== self.id && h.kind === self.kind && h.room === room);
      return pick(of("bite")) ?? pick(of("mate")) ?? pick(movesTo(otherVermin));
    }
    return pick(of("bite")) ?? pick(of("eat")) ?? pick(movesTo((room) => foodIn(state, room).length > 0));
  }

  /** A melee attack on it, landed or not: it bites the attacker back, if it can now. */
  override onAttacked(state: GameState, self: HostileState, attacker: Readonly<PlayerState>, melee: boolean): void {
    if (!melee) return;
    const counter = this.options(state, self).find((o) => o.data.type === "bite" && o.data.target === attacker.id);
    if (counter) this.perform(state, self, counter);
  }
}
