import { Action, type ActionCost, type ActionTag, type ActionVisibility, isString } from "./action.ts";
import { MoveAction, type MoveActionData } from "./move.ts";
import { ShowerAction, type ShowerActionData } from "./shower.ts";
import { EQUIPMENT_TYPES, isBrokenIn } from "../equipment.ts";
import { recordAction } from "../history.ts";
import { triggerRoomTrap, willTriggerRoomTrap } from "../traps.ts";
import type { GameState, PlayerState, RoomId } from "../types.ts";

// Sneaky shower (#740, owner 2026-12-19): a Mush steps into a dormitory and showers there in one action. Everyone else
// sees only the Move: the walk to the door, its busy bar and its "left"/"entered" lines (so it is "public" like a
// Move); the shower is private, as Shower is. Its history entry is a plain `shower` and the move isn't recorded, as if
// they had moved and then showered, since anything naming it would out the player as Mush.

export type SneakyShowerActionData = { type: "sneaky_shower"; to: string };

const MOVE = new MoveAction();
const SHOWER = new ShowerAction();

const moveTo = (to: RoomId): MoveActionData => ({ type: "move", to });

/** The shower the player would use in `to`: a working one if there is one, else any (then Shower refuses it as broken). */
function showerIn(state: Readonly<GameState>, to: RoomId): ShowerActionData | null {
  const showers = (state.equipment[to] ?? []).filter((eq) => EQUIPMENT_TYPES[eq.type]?.shower);
  const pick = showers.find((eq) => !isBrokenIn(state, to, eq.id)) ?? showers[0];
  return pick ? { type: "shower", equipment: pick.id } : null;
}

/** The player as Shower sees them once through the door: its checks and price read `player.room`. */
const inRoom = (player: Readonly<PlayerState>, to: RoomId): Readonly<PlayerState> => ({ ...player, room: to });

export class SneakyShowerAction extends Action<SneakyShowerActionData> {
  override mushOnly = true;
  // Others see a Move (useActingOn shares the walk, the busy bar shows); the shower's own log line is private.
  override visibility: ActionVisibility = "public";
  override tags: readonly ActionTag[] = ["mush"];
  // Recorded as `shower` by `apply` instead, never under its own name.
  override recorded = false;
  // Walks to the door like a Move, so roommates see the same walk.
  override throughDoor = true;

  constructor() {
    super("sneaky_shower", { to: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): SneakyShowerActionData[] {
    if (player.role !== "mush") return [];
    return MOVE.getCandidates(state, player)
      .filter((m) => showerIn(state, m.to) !== null)
      .map((m) => ({ type: "sneaky_shower", to: m.to }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: SneakyShowerActionData): string | null {
    if (player.role !== "mush") return "not_mush";
    const move = MOVE.validate(state, player, moveTo(target.to));
    const shower = showerIn(state, target.to);
    if (!shower) return "cant_shower";
    const wash = SHOWER.check(state, inRoom(player, target.to), shower);
    // A real block on either half hides it; only when nothing but the price is short is it shown unaffordable.
    if (move !== null && move !== "cant_afford") return move;
    if (wash !== null && wash !== "cant_afford") return wash;
    return move ?? wash;
  }

  /** Each half's own price before modifiers. */
  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>, target: SneakyShowerActionData): ActionCost {
    return this.sum(state, player, target, (def, p, a) => def.getCost(state, p, a as never));
  }

  /**
   * What Move through that door plus Shower in that dormitory would cost this player now, each folded through the
   * modifiers as itself (an injury's surcharge skips the move half; Aquaphobia's applies to the shower half). Not
   * folded again as a whole, so `adjustment` is the two halves' adjustments.
   */
  override cost(state: Readonly<GameState>, player: Readonly<PlayerState>, target: SneakyShowerActionData): ActionCost {
    return this.sum(state, player, target, (def, p, a) => def.cost(state, p, a as never));
  }

  private sum(
    state: Readonly<GameState>,
    player: Readonly<PlayerState>,
    target: SneakyShowerActionData,
    price: (def: Action<MoveActionData> | Action<ShowerActionData>, p: Readonly<PlayerState>, a: MoveActionData | ShowerActionData) => ActionCost,
  ): ActionCost {
    const move = price(MOVE, player, moveTo(target.to));
    const shower = showerIn(state, target.to);
    if (!shower) return { ap: move.ap, mp: move.mp };
    const wash = price(SHOWER, inRoom(player, target.to), shower);
    return { ap: move.ap + wash.ap, mp: move.mp + wash.mp };
  }

  /** The shower half's injury odds, as Shower in that dormitory would give them: its modifiers see the room you shower in (a cat there, for Cat allergy). */
  override injuryChanceMods(state: Readonly<GameState>, player: Readonly<PlayerState>, target: SneakyShowerActionData): number {
    const shower = showerIn(state, target.to);
    return shower ? SHOWER.injuryChanceMods(state, inRoom(player, target.to), shower) : 0;
  }

  override apply(state: GameState, player: PlayerState, target: SneakyShowerActionData, cost?: ActionCost): void {
    const shower = showerIn(state, target.to);
    if (!shower) return;
    // The shower half's price doesn't depend on AP or MP, so it reads the same now it's paid; the rest was the move's.
    const washAp = SHOWER.cost(state, inRoom(player, target.to), shower).ap;
    const moveCost = cost && { ap: Math.max(0, cost.ap - washAp), mp: cost.mp };
    // Entering first: the room change, push-along, entry symptoms and disease spread, exactly as Move.
    MOVE.apply(state, player, moveTo(target.to), moveCost);
    if (!player.alive || player.room !== target.to) return;
    // A spore trap in the dormitory goes off as it would for a Shower there: checked before, sprung after.
    const trapped = willTriggerRoomTrap(state, player, shower);
    SHOWER.apply(state, player, shower);
    if (trapped && player.alive) triggerRoomTrap(state, player, target.to);
    recordAction(state, player, "shower");
  }
}
