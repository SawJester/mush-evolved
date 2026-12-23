import { changeMP } from "../../../adjustStats.ts";
import { damage } from "../../../death.ts";
import { diseaseAffects, sneeze } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.sinus_storm_disease;


// Sinus Storm (owner, 2026-11-15): lasts 8-12 cycles (config.ts). At each cycle change a 30% chance to lose 1 MP and a
// 50% chance to lose 1 health (`damage`, so it can kill); a 16% chance to sneeze on entering a room (special logs); a
// patrol ship's shot succeeds ×0.7 (relative, like Pink Eye). The fold never reaches a Mush's diseases.
export const sinus_storm_disease: Modifier = {
  onCycle(next, player) {
    if (!diseaseAffects(player)) return;
    if (rollFloat(next) < N.mpLossChance && player.mp > 0) changeMP(next, player, -N.mpLoss);
    if (rollFloat(next) < N.hpLossChance) damage(next, player, N.hpLoss, "injury", undefined, { disease: true });
  },
  onEnterRoom(next, player) {
    if (rollFloat(next) < N.sneezeChance) sneeze(next, player);
  },
  actionSucessRate: (chance, { action }) => (action.type === "patrol_attack" ? chance * N.patrolShotFactor : chance),
};
