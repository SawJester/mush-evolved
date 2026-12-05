import type { Modifier } from "../../../modifiers.ts";
import { acid_reflux_disease } from "./acid_reflux_disease.ts";
import { black_bite_disease } from "./black_bite_disease.ts";
import { cat_allergy_disease } from "./cat_allergy_disease.ts";
import { cold_disease } from "./cold_disease.ts";
import { extreme_tinnitus_disease } from "./extreme_tinnitus_disease.ts";
import { flu_disease } from "./flu_disease.ts";
import { food_poisoning_disease } from "./food_poisoning_disease.ts";
import { fungal_infection_disease } from "./fungal_infection_disease.ts";
import { gastroenteritis_disease } from "./gastroenteritis_disease.ts";
import { migraine_disease } from "./migraine_disease.ts";
import { mush_allergy_disease } from "./mush_allergy_disease.ts";
import { pink_eye_disease } from "./pink_eye_disease.ts";
import { quincks_oedema_disease } from "./quincks_oedema_disease.ts";
import { rejuvenation_disease } from "./rejuvenation_disease.ts";
import { rubella_disease } from "./rubella_disease.ts";
import { sepsis_disease } from "./sepsis_disease.ts";
import { sinus_storm_disease } from "./sinus_storm_disease.ts";
import { skin_inflammation_disease } from "./skin_inflammation_disease.ts";
import { slight_nausea_disease } from "./slight_nausea_disease.ts";
import { smallpox_disease } from "./smallpox_disease.ts";
import { space_rabies_disease } from "./space_rabies_disease.ts";
import { syphilis_disease } from "./syphilis_disease.ts";
import { tapeworm_disease } from "./tapeworm_disease.ts";
import { vitamin_deficiency_disease } from "./vitamin_deficiency_disease.ts";

/**
 * Disease modifiers: one file per disease in this folder (helpers like `sickPiloting.ts` too), registered here under the
 * disease's id and spread into `MODIFIERS` via `STATUS_MODIFIERS` (../index.ts).
 */
export const DISEASE_MODIFIERS: Record<string, Modifier> = {
  acid_reflux_disease,
  black_bite_disease,
  cat_allergy_disease,
  cold_disease,
  extreme_tinnitus_disease,
  flu_disease,
  food_poisoning_disease,
  fungal_infection_disease,
  gastroenteritis_disease,
  migraine_disease,
  mush_allergy_disease,
  pink_eye_disease,
  quincks_oedema_disease,
  rejuvenation_disease,
  rubella_disease,
  sepsis_disease,
  sinus_storm_disease,
  skin_inflammation_disease,
  slight_nausea_disease,
  smallpox_disease,
  space_rabies_disease,
  syphilis_disease,
  tapeworm_disease,
  vitamin_deficiency_disease,
};
