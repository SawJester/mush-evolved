import { vomit } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { sickPiloting } from "./sickPiloting.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.slight_nausea_disease;


// Slight Nausea (owner, 2026-11-15): lasts 12-20 cycles (config.ts). A 16% chance to vomit on entering a room (special
// logs), 1 extra satiety lost each cycle, and piloting costs +1 AP (sickPiloting.ts; owner, 2026-12-03). The fold never reaches a Mush's
// diseases.
export const slight_nausea_disease: Modifier = {
  ...sickPiloting,
  satietyPerCycle: (loss) => loss + N.satietyLoss,
  onEnterRoom(next, player) {
    if (rollFloat(next) < N.vomitChance) vomit(next, player);
  },
};
