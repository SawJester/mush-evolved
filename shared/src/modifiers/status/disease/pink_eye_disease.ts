import type { Modifier } from "../../../modifiers.ts";
import { isShot } from "../shots.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.pink_eye_disease;


// Pink Eye (owner, 2026-11-15): lasts 8-12 cycles (config.ts). Every shot's success chance (`isShot`, shots.ts) is
// multiplied by 0.75. The blur on your iTrackie and action buttons is client-side, from your own view (`blurredVision`, diseases.ts). The fold never reaches a Mush's diseases.
export const pink_eye_disease: Modifier = {
  actionSucessRate: (chance, { action, tags }) => (isShot(action, tags) ? chance * N.shotFactor : chance),
};
