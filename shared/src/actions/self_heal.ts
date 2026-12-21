import { Action, type ActionCost, isString } from "./action.ts";
import { heal as healHp } from "../death.ts";
import { isWorking, itemsIn } from "../items.ts";
import { logPrivate } from "../log.ts";
import { healAmount, healed, recordMedicHeal } from "../modifiers.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

/** On a medikit you carry, or, carrying none, in a heal room (the sick bay) on yourself. */
export type SelfHealActionData = { type: "self_heal"; item: string } | { type: "self_heal" };

/**
 * Self-heal (owner, 2026-12-01): heal yourself with a working medikit in your inventory; the button is on the
 * medikit. One on the floor doesn't count: you must pick it up first (balance: no one who never picked one up could
 * have healed themselves). In a heal room while carrying no medikit, it's on yourself. Costs `heal.cost.apSelf`, or
 * a care point (`resources.heal`) while you have one; restores `healAmount` HP (modifiable), capped at max HP, and
 * runs the onHeal hooks like Heal. Private: only you learn of it. Healing someone else stays `heal`.
 */
export class SelfHealAction extends Action<SelfHealActionData> {
  override visibility = "private" as const;
  constructor() {
    super("self_heal");
  }

  /** With a medikit, or bare (a heal room); an item wins if sent. */
  override parse(raw: Readonly<Record<string, unknown>>): SelfHealActionData | null {
    if (raw.item === undefined) return { type: "self_heal" };
    return isString(raw.item) ? { type: "self_heal", item: raw.item } : null;
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): SelfHealActionData[] {
    const kits = heldMedikits(state, player).map((i): SelfHealActionData => ({ type: "self_heal", item: i.id }));
    if (kits.length > 0) return kits;
    return state.config.heal.rooms.includes(player.room) ? [{ type: "self_heal" }] : [];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: SelfHealActionData): string | null {
    if ("item" in target) return heldMedikits(state, player).some((i) => i.id === target.item) ? null : "no_medikit";
    return state.config.heal.rooms.includes(player.room) ? null : "no_medikit";
  }

  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>): ActionCost {
    if (player.resources.heal > 0) return { ap: 0, mp: 0, paidBy: "heal" };
    return { ap: state.config.heal.cost.apSelf, mp: 0 };
  }

  override dirtChance(state: Readonly<GameState>): number {
    return state.config.heal.dirtyChance;
  }

  override apply(state: GameState, player: PlayerState): void {
    const hp = player.hp;
    healHp(state, player, healAmount(state, player));
    recordMedicHeal(state, player, player, hp, healAmount);
    recordStat(state, player, "self_heals");
    healed(state, player, player);
    logPrivate(state, player.id, "healedSelf");
  }
}

const heldMedikits = (state: Readonly<GameState>, p: Readonly<PlayerState>) =>
  itemsIn(state, { kind: "player", id: p.id }).filter((i) => i.type === "medikit" && isWorking(i));
