import { Action, isString, ON_EXPEDITION } from "./action.ts";
import { awayOnPlanet } from "../patrol.ts";
import { heal as healHp } from "../death.ts";
import { ITEM_TYPES } from "../itemTypes.ts";
import { canReachItem, removeItem } from "../items.ts";
import { preferSpikedInRoom } from "../itemView.ts";
import { logSecret } from "../log.ts";
import { consumed, consumedByMush, mealApGain } from "../modifiers.ts";
import { rationApBonus } from "../comms.ts";
import { RESEARCH_COMPLETE } from "../research.ts";
import { applyDrug } from "../drugs.ts";
import { applyFruit, rollFruitDiseases } from "../fruits.ts";
import { contaminate } from "../infection.ts";
import { isFullBelly } from "../statuses.ts";
import { eatSpoiled } from "../spoilage.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";
import { changeAP, changeMP, gainMorale } from "../adjustStats.ts";

export type ConsumeActionData = { type: "consume"; item: string };

/** Refusal for eating food while full: shown disabled with the reason (owner, 2026-11-28). */
export const FULL_BELLY = "full_belly";
/** One drug per cycle, Mush included (owner, 2026-12-14): `PlayerState.drugCycle`. */
export const DRUG_TAKEN = "drug_taken";

export class ConsumeAction extends Action<ConsumeActionData> {
  // Allowed on a planet (owner, 2026-12-01; action.ts `refusedOnPlanet`).
  override allowedOnPlanet = true;

  constructor() {
    super("consume", { item: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): ConsumeActionData[] {
    return state.items.filter((item) => ITEM_TYPES[item.type]?.consume && canReachItem(state, player, item)).map((item) => ({ type: "consume", item: item.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: ConsumeActionData): string | null {
    const item = state.items.find((i) => i.id === target.item);
    if (!item) return "no_such_item";
    if (!ITEM_TYPES[item.type]?.consume || !canReachItem(state, player, item)) return "cant_consume";
    // On a planet, only what you carry (owner, 2026-12-01): the craft's floor is off limits there.
    if (awayOnPlanet(state, player) && !(item.at.kind === "player" && item.at.id === player.id)) return ON_EXPEDITION;
    if (ITEM_TYPES[item.type]!.drug) return player.drugCycle === state.cycle ? DRUG_TAKEN : null;
    // Food Poisoning (owner, 2026-11-15; drugs allowed, owner, 2026-11-30): a human with it can't eat food.
    if (player.role === "human" && player.modifiers.includes("food_poisoning_disease")) return "cant_eat";
    return isFullBelly(state, player) ? FULL_BELLY : null;
  }

  override dirtChance(state: Readonly<GameState>): number {
    return state.config.consume.dirtyChance;
  }

  override apply(state: GameState, player: PlayerState, target: ConsumeActionData): void {
    const requested = state.items.find((i) => i.id === target.item)!;
    const item = removeItem(state, preferSpikedInRoom(state, player, requested).id);
    if (item.type === "uncooked_ration" || item.type === "cooked_ration") recordStat(state, player, "rations_eaten");
    if (item.type === "coffee") recordStat(state, player, "coffees_drunk");
    if (item.spores && item.spores > 0) recordStat(state, player, "spiked_food_eaten");
    if (ITEM_TYPES[item.type]!.drug) player.drugCycle = state.cycle;
    if (player.role !== "human") {
      // Mush get no food effects, but the meal still fills them (owner, 2026-11-05). The one exception is morale, the
      // food's and a drug's, so a Mush's morale follows a human's and they never have to track it (owner, 2026-11-11).
      player.satiety += ITEM_TYPES[item.type]!.consume!.satiety;
      if (player.satiety > 0) player.satietyZeroSince = null; // the satiety card's empty-stomach count (never hunger)
      gainMorale(state, player, ITEM_TYPES[item.type]!.consume!.morale ?? 0);
      gainMorale(state, player, state.drugs[item.type]?.morale ?? 0);
      gainMorale(state, player, state.fruits[item.type]?.morale ?? 0);
      // A Mush still catches a fruit's diseases, as a carrier (owner, 2026-11-14).
      rollFruitDiseases(state, player, item.type);
      // Spoiled food too: a Mush carries what it catches (owner, 2026-11-18).
      eatSpoiled(state, player, item);
      logSecret(state, player.id, "consumed", { name: player.character, item: item.type });
      consumedByMush(state, player, item);
      return;
    }
    const { ap, mp = 0, satiety, morale = 0, hp = 0 } = ITEM_TYPES[item.type]!.consume!;
    const coffeeBonus = item.type === "coffee" && (state.research.GUARANA_CAPUCCINO ?? 0) >= RESEARCH_COMPLETE ? state.config.research.guaranaExtraAp : 0;
    healHp(state, player, hp);
    const apGained = ap + rationApBonus(state, item.type) + coffeeBonus;
    // Food (satiety above 0) goes through the `mealAp` fold (Tapeworm halves it); a drug's AP does not.
    changeAP(state, player, satiety > 0 ? mealApGain(state, player, apGained) : apGained);
    changeMP(state, player, mp);
    gainMorale(state, player, morale);
    if (player.role === "human") {
      player.satiety += satiety;
      player.satietyZeroSince = player.satiety === 0 ? state.cycle : null;
    }
    applyDrug(state, player, item.type);
    applyFruit(state, player, item.type);
    consumed(state, player, item);
    eatSpoiled(state, player, item);
    logSecret(state, player.id, "consumed", { name: player.character, item: item.type });
    // Fungal cuisine: food effects apply first, then the human is contaminated by the item's spore level (even if it converts them).
    if (player.role === "human" && item.spores) {
      contaminate(state, player, item.spores, item.sporedBy ?? []);
    }
  }
}
