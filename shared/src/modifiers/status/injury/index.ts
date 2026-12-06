import type { Modifier } from "../../../modifiers.ts";
import { broken_foot_injury } from "./broken_foot_injury.ts";
import { broken_leg_injury } from "./broken_leg_injury.ts";
import { broken_nose_injury } from "./broken_nose_injury.ts";
import { broken_ribs_injury } from "./broken_ribs_injury.ts";
import { burnt_hand_injury, burned_arm_injury } from "./burnt_hand_injury.ts";
import { busted_arm_joint_injury } from "./busted_arm_joint_injury.ts";
import { damaged_ears_injury } from "./damaged_ears_injury.ts";
import { destroyed_ears_injury } from "./destroyed_ears_injury.ts";
import { broken_finger_injury, missing_finger_injury } from "./finger_injury.ts";
import { haemorrhage_injury, critical_haemorrhage_injury } from "./haemorrhage_injury.ts";
import { shredded_hand_injury, shattered_arm_injury } from "./hand_arm_injuries.ts";
import { head_trauma_injury } from "./head_trauma_injury.ts";
import { liver_disfunction_injury } from "./liver_disfunction_injury.ts";
import { lodged_bullet_injury } from "./lodged_bullet_injury.ts";
import { mashed_foot_injury } from "./mashed_foot_injury.ts";
import { missing_teeth_injury } from "./missing_teeth_injury.ts";
import { open_air_brain_injury } from "./open_air_brain_injury.ts";
import { punctured_lung_injury } from "./punctured_lung_injury.ts";
import { bruised_shoulder_injury, broken_shoulder_injury, shattered_shoulder_injury } from "./shoulder_injuries.ts";
import { stiff_neck_injury } from "./stiff_neck_injury.ts";
import { stunned_injury } from "./stunned_injury.ts";
import { third_degree_50_injury, third_degree_90_injury } from "./third_degree_burn_injury.ts";
import { torn_tongue_injury } from "./torn_tongue_injury.ts";
import { unusable_legs_injury } from "./unusable_legs_injury.ts";

/**
 * Injury modifiers: one file per injury (or family of injuries) in this folder (helpers like `legInjury.ts` too),
 * registered here under the injury's id and spread into `MODIFIERS` via `STATUS_MODIFIERS` (../index.ts).
 */
export const INJURY_MODIFIERS: Record<string, Modifier> = {
  broken_finger_injury,
  broken_foot_injury,
  broken_leg_injury,
  broken_nose_injury,
  broken_ribs_injury,
  broken_shoulder_injury,
  bruised_shoulder_injury,
  burned_arm_injury,
  burnt_hand_injury,
  busted_arm_joint_injury,
  critical_haemorrhage_injury,
  damaged_ears_injury,
  destroyed_ears_injury,
  haemorrhage_injury,
  head_trauma_injury,
  liver_disfunction_injury,
  lodged_bullet_injury,
  mashed_foot_injury,
  missing_finger_injury,
  missing_teeth_injury,
  open_air_brain_injury,
  punctured_lung_injury,
  shattered_arm_injury,
  shattered_shoulder_injury,
  shredded_hand_injury,
  stiff_neck_injury,
  stunned_injury,
  third_degree_50_injury,
  third_degree_90_injury,
  torn_tongue_injury,
  unusable_legs_injury,
};
