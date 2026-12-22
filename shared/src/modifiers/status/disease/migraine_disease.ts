import { diseaseAffects } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.migraine_disease;


// Migraine (owner, 2026-11-15): lasts 8-12 cycles (config.ts). A remote planet analysis reveals 1 sector less; a
// NERON update or a rebel base decode is worth half (rounded down; actions/update_neron.ts and decode_rebel.ts, through
// the `neronProgress` and `rebelGain` folds); each relay contribution (research, NERON projects, PILGRED) is worth
// `relayMalus` less (relay.ts); lying down, a 30% chance that the bed gives no extra AP, as with
// Rejuvenation. A Mush carries it without suffering any of it.
export const migraine_disease: Modifier = {
  analysisSectors: (sectors) => sectors - N.sectorsFewer,
  neronProgress: (percent) => Math.floor(percent * N.commsFactor),
  rebelGain: (gain) => Math.floor(gain * N.commsFactor),
  spoilsRest: (next, player) => diseaseAffects(player) && rollFloat(next) < N.noRestChance,
};
