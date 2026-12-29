import { Action, peopleHere, type ActionTag, type ActionVisibility, isString } from "./action.ts";
import { isInactive } from "../inactivity.ts";
import { logPrivate, withLogActor } from "../log.ts";
import { swapMinds } from "../mind.ts";
import { hasSkill } from "../skills.ts";
import { hasImmunityTrait, removeStatus } from "../statuses.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type BodyTransferActionData = { type: "body_transfer"; target: string };

/**
 * Transfer, the Mush skill `transfert` (owner, 2026-10-24, rules-design.md; eMushpedia `Transfert`): once per game,
 * free (`bodyTransfer.cost.ap`) and instant, a Mush takes over the body of a living human in their room whose
 * contamination is at least 1 (Antique Perfume immunity doesn't stop it, the Immunity trait does: owner, 2026-12-28) and who isn't inactive (owner, 2026-10-31,
 * #145). The minds swap (`swapMinds`): the Mush player now plays the target's body, which becomes Mush; the victim
 * plays the old body, now human with no contamination and no spores. Bodies keep everything else (AP, HP, morale, satiety and
 * the empty-stomach count, so the victim can be hungry at once (owner, 2026-12-28), inventory,
 * human skills, titles, channels). Private: only the Mush gets a log line; the victim gets a pop-up naming who took
 * their body (`bodyTakenBy`). Aggressive, and a `spore` action, so myco-alarms ring.
 */
export class BodyTransferAction extends Action<BodyTransferActionData> {
  override mushOnly = true;
  override visibility: ActionVisibility = "private";
  override tags: readonly ActionTag[] = ["spore", "aggressive", "mush"];
  override instant = true;

  constructor() {
    super("body_transfer", { target: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.bodyTransfer.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): BodyTransferActionData[] {
    if (!canTransfer(player)) return [];
    return peopleHere(state, player)
      .filter((o) => eligible(state, o) && !isInactive(o))
      .map((o) => ({ type: "body_transfer", target: o.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: BodyTransferActionData): string | null {
    if (player.role !== "mush") return "not_mush";
    if (!hasSkill(player, "transfert")) return "no_skill";
    if (player.transferUsed) return "already_used";
    const victim = peopleHere(state, player).find((o) => o.id === target.target);
    if (!victim) return "cant_see";
    if (victim.role !== "human") return "not_human";
    if (hasImmunityTrait(victim)) return "immune";
    if (!eligible(state, victim)) return "not_contaminated";
    if (isInactive(victim)) return "inactive";
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: BodyTransferActionData): void {
    const victim = state.players.find((o) => o.id === target.target)!; // checked, so it exists
    const taker = player.character;
    removeStatus(player, "nimble");
    removeStatus(victim, "nimble");
    removeStatus(player, "ninja");
    removeStatus(player, "hidden_symptoms");
    removeStatus(victim, "ninja");
    removeStatus(victim, "hidden_symptoms");
    recordStat(state, player, "body_transfers");
    swapMinds(state, player, victim);
    // `player` is the old body, now the victim's (human); `victim` is the Mush's new body.
    delete state.contamination[victim.id];
    delete state.contamination[player.id];
    victim.transferUsed = true;
    player.bodyTakenBy = taker;
    withLogActor(victim.id, () => logPrivate(state, victim.id, "bodyTransferred", { name: taker, target: victim.character }));
  }
}

const canTransfer = (p: Readonly<PlayerState>): boolean => p.role === "mush" && hasSkill(p, "transfert") && !p.transferUsed;

/** A living human with some contamination and no Immunity trait (the caller checks they are in the room). */
const eligible = (state: Readonly<GameState>, o: Readonly<PlayerState>): boolean =>
  o.role === "human" && !hasImmunityTrait(o) && (state.contamination[o.id] ?? 0) >= 1;
