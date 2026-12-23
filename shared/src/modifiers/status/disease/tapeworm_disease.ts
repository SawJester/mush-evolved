import { rumble } from "../../../diseases.ts";
import { ITEM_TYPES } from "../../../itemTypes.ts";
import type { Modifier } from "../../../modifiers.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.tapeworm_disease;


// Tapeworm (owner, 2026-11-15): lasts 20-32 cycles (config.ts). +2 satiety lost each cycle (3 in all), and hunger
// starts `config.hunger.tapewormHungryAfterCycles` (8) cycles after satiety reaches 0, not 24 (statuses.ts, `isHungry`).
// Food (satiety above 0) gives half its AP, rounded down (the `mealAp` fold, consume.ts), and makes the stomach
// grumble (`rumble`, a public line). The folds never reach a Mush's diseases; a Mush's meal only grumbles.
export const tapeworm_disease: Modifier = {
  satietyPerCycle: (loss) => loss + N.satietyLoss,
  mealAp: (ap) => Math.floor(ap * N.mealApFactor),
  onConsume(next, player, item) {
    const consume = ITEM_TYPES[item.type]?.consume;
    if (consume && consume.satiety > 0) rumble(next, player);
  },
};
