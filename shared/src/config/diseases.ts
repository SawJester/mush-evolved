import type { GameConfig } from "../types.ts";

/** Diseases, disorders (and the sanity that triggers them) and injuries. Part of `DEFAULT_CONFIG` (config.ts). */
export const DISEASES_CONFIG = {
  diseases:  {
    // Owner, 2026-12-02: a disease that wears off can't be caught again for 2 cycles (not after a cure, not injuries or disorders).
    cureImmunityCycles: 2,
    allDiseases: [
      "cold_disease",
      "extreme_tinnitus_disease",
      "fungal_infection_disease",
      "gastroenteritis_disease",
      "skin_inflammation_disease",
      "space_rabies_disease",
      "smallpox_disease",
      "rejuvenation_disease",
      "mush_allergy_disease",
      "acid_reflux_disease",
      "tapeworm_disease",
      "pink_eye_disease",
      "sinus_storm_disease",
      "migraine_disease",
      "slight_nausea_disease",
      "food_poisoning_disease",
      "vitamin_deficiency_disease",
      "flu_disease",
      "rubella_disease",
      "syphilis_disease",
      "sepsis_disease",
      "quincks_oedema_disease",
      "black_bite_disease",
      "cat_allergy_disease"],
    // Owner, 2026-11-14: what the disease incident can give.
    incidentDiseases: ["cold_disease", "skin_inflammation_disease", "migraine_disease", "sinus_storm_disease", "flu_disease", "cat_allergy_disease", "vitamin_deficiency_disease"],
    // Owner, 2026-11-21: what an expedition's Disease event, and a lost fight (`expedition.combatDiseaseChance`), can give.
    expeditionDiseases: ["migraine_disease", "skin_inflammation_disease", "fungal_infection_disease", "gastroenteritis_disease", "flu_disease", "rubella_disease", "syphilis_disease", "rejuvenation_disease", "mush_allergy_disease", "pink_eye_disease", "slight_nausea_disease"],
    expeditionCombatDiseases: ["space_rabies_disease", "flu_disease", "syphilis_disease", "rejuvenation_disease", "cat_allergy_disease", "black_bite_disease"],
    mushSkillDiseases: ["space_rabies_disease", "fungal_infection_disease", "cold_disease", "extreme_tinnitus_disease"],
    allDisorders: ["depression_disorder", "agoraphobia_disorder", "kleptophobia_disorder", "sud_disorder", "aquaphobia_disorder", "pyromania_disorder", "kinesiophobia_disorder", "scopophobia_disorder"],
    allInjuries: [
      "broken_nose_injury",
      "damaged_ears_injury",
      "destroyed_ears_injury",
      "torn_tongue_injury",
      "open_air_brain_injury",
      "head_trauma_injury",
      "haemorrhage_injury",
      "critical_haemorrhage_injury",
      "busted_arm_joint_injury",
      "punctured_lung_injury",
      "bruised_shoulder_injury",
      "broken_foot_injury",
      "mashed_foot_injury",
      "broken_leg_injury",
      "unusable_legs_injury",
      "liver_disfunction_injury",
      "broken_ribs_injury",
      "broken_finger_injury",
      "missing_finger_injury",
      "shredded_hand_injury",
      "shattered_arm_injury",
      "missing_teeth_injury",
      "broken_shoulder_injury",
      "shattered_shoulder_injury",
      "burnt_hand_injury",
      "burned_arm_injury",
      "third_degree_50_injury",
      "third_degree_90_injury",
      "lodged_bullet_injury",
      "stiff_neck_injury",
      "stunned_injury",
    ],
    // What a "random injury" combat outcome draws from (attack.ts). Owner, 2026-11-20: never Stiff Neck.
    combatInjuries: [
      "broken_nose_injury",
      "damaged_ears_injury",
      "destroyed_ears_injury",
      "torn_tongue_injury",
      "open_air_brain_injury",
      "head_trauma_injury",
      "haemorrhage_injury",
      "critical_haemorrhage_injury",
      "busted_arm_joint_injury",
      "punctured_lung_injury",
      "bruised_shoulder_injury",
      "broken_foot_injury",
      "mashed_foot_injury",
      "broken_leg_injury",
      "liver_disfunction_injury",
      "broken_ribs_injury",
      "broken_finger_injury",
      "shredded_hand_injury",
      "shattered_arm_injury",
      "missing_teeth_injury",
      "broken_shoulder_injury",
      "burnt_hand_injury",
      "burned_arm_injury",
      "third_degree_50_injury",
      "third_degree_90_injury",
    ],
    // Owner, 2026-11-21: the pool a weapon's random injury draws from, by its `injuryPool`. Placeholder contents
    // (Claude's pick, by kind of wound); blunt is the Stun Stick's.
    bladeInjuries: ["haemorrhage_injury", "critical_haemorrhage_injury", "busted_arm_joint_injury", "torn_tongue_injury", "punctured_lung_injury", "liver_disfunction_injury", "missing_finger_injury", "shredded_hand_injury"],
    bulletInjuries: ["haemorrhage_injury", "punctured_lung_injury", "broken_shoulder_injury", "mashed_foot_injury", "damaged_ears_injury", "lodged_bullet_injury", "shattered_arm_injury"],
    explosiveInjuries: ["burnt_hand_injury", "third_degree_50_injury", "damaged_ears_injury", "destroyed_ears_injury", "mashed_foot_injury", "head_trauma_injury", "shredded_hand_injury", "shattered_arm_injury"],
    bluntInjuries: ["broken_nose_injury", "head_trauma_injury", "bruised_shoulder_injury", "busted_arm_joint_injury", "broken_foot_injury", "mashed_foot_injury", "broken_leg_injury", "broken_ribs_injury", "broken_finger_injury", "missing_teeth_injury"],
    allDiseaseStats: [
      {label: "cold_disease", type: "disease", durationMin: 8, durationMax: 12, roomSpread: 0.02, cycleSpread: 0.04}, 
      {label: "extreme_tinnitus_disease", type: "disease", durationMin: 12, durationMax: 20}, 
      {label: "fungal_infection_disease", type: "disease", durationMin: 8, durationMax: 12, spreadByDTT: true, },
      {label: "gastroenteritis_disease", type: "disease", durationMin: 8, durationMax: 12 ,spreadByDTT: true, roomSpread: 0.02, cycleSpread: 0.04},
      {label: "skin_inflammation_disease",type: "disease", durationMin: 12, durationMax: 20, roomSpread: 0.02, cycleSpread: 0.02, spreadByDTT: true},
      {label: "space_rabies_disease", type: "disease", durationMin: 8, durationMax: 12},
      {label: "smallpox_disease", type: "disease", durationMin: 12, durationMax: 20},
      // Owner, 2026-11-14.
      {label: "rejuvenation_disease", type: "disease", durationMin: 8, durationMax: 12},
      // Owner, 2026-11-14.
      {label: "mush_allergy_disease", type: "disease", durationMin: 20, durationMax: 32},
      // Owner, 2026-11-15.
      {label: "acid_reflux_disease", type: "disease", durationMin: 12, durationMax: 20},
      // Owner, 2026-11-15.
      {label: "tapeworm_disease", type: "disease", durationMin: 20, durationMax: 32},
      // Owner, 2026-11-15.
      {label: "pink_eye_disease", type: "disease", durationMin: 8, durationMax: 12},
      // Owner, 2026-11-15.
      {label: "sinus_storm_disease", type: "disease", durationMin: 8, durationMax: 12},
      {label: "migraine_disease", type: "disease", durationMin: 8, durationMax: 12},
      {label: "slight_nausea_disease", type: "disease", durationMin: 12, durationMax: 20},
      {label: "food_poisoning_disease", type: "disease", durationMin: 8, durationMax: 12},
      {label: "vitamin_deficiency_disease", type: "disease", durationMin: 12, durationMax: 20},
      // Owner, 2026-11-22: a curse (curses.ts), 8-16 cycles; recursing rerolls it.
      {label: "bad_luck_curse", type: "curse", durationMin: 8, durationMax: 16},
      {label: "flu_disease", type: "disease", durationMin: 8, durationMax: 12, spreadByDTT: true, roomSpread: 0.02, cycleSpread: 0.02},
      {label: "rubella_disease", type: "disease", durationMin: 12, durationMax: 20, roomSpread: 0.02, cycleSpread: 0.02},
      {label: "syphilis_disease", type: "disease", durationMin: 20, durationMax: 32, spreadByDTT: true},
      // Owner, 2026-11-17: from a failed surgery.
      {label: "sepsis_disease", type: "disease", durationMin: 1, durationMax: 3},
      // Owner, 2026-11-21: 1-3 cycles, as on eMushpedia.
      {label: "quincks_oedema_disease", type: "disease", durationMin: 1, durationMax: 3},
      // Owner, 2026-11-21: 20-32 cycles.
      {label: "black_bite_disease", type: "disease", durationMin: 20, durationMax: 32},
      // Owner, 2026-11-21: 12-20 cycles.
      {label: "cat_allergy_disease", type: "disease", durationMin: 12, durationMax: 20},
      ...["broken_nose_injury", "damaged_ears_injury", "destroyed_ears_injury", "torn_tongue_injury", "open_air_brain_injury", "head_trauma_injury", "haemorrhage_injury", "critical_haemorrhage_injury", "busted_arm_joint_injury", "punctured_lung_injury", "bruised_shoulder_injury", "mashed_foot_injury", "broken_shoulder_injury", "burnt_hand_injury", "burned_arm_injury", "third_degree_50_injury", "third_degree_90_injury", "lodged_bullet_injury", "broken_foot_injury", "broken_leg_injury", "unusable_legs_injury", "liver_disfunction_injury", "broken_ribs_injury", "broken_finger_injury", "missing_finger_injury", "shattered_shoulder_injury", "shredded_hand_injury", "shattered_arm_injury", "missing_teeth_injury"].map((label) => ({ label, type: "injury" })),
      // Owner, 2026-12-05: from a charged Stun Stick; wears off at the next cycle change.
      {label: "stunned_injury", type: "injury", durationMin: 1, durationMax: 1},
      // Owner, 2026-11-20: unlike the other injuries, Stiff Neck wears off after 4 cycles.
      {label: "stiff_neck_injury", type: "injury", durationMin: 4, durationMax: 4}],
    allDisorderStats: [{type: "disorder", resistance: 8}],
    allInjuryStats: [{type: "injury"}],
    },
  // Owner, 2026-11-26: Agoraphobia (modifiers/status/disorder/agoraphobia_disorder.ts): a room is crowded at `crowd` crew and hostiles, the holder included.
  agoraphobia: { crowd: 4, apSurcharge: 1, mpSurcharge: 1, moraleLoss: 1 },
  // Owner, 2026-11-26: Kleptophobia (modifiers/status/disorder/kleptophobia_disorder.ts): a drop costs `dropAp` AP, and an item lost on an expedition costs its holder `moraleLoss` morale.
  kleptophobia: { dropAp: 2, moraleLoss: 4 },
  // Owner, 2026-11-27: Addiction, id sud_disorder (modifiers/status/disorder/sud_disorder.ts): -2 max morale, success x0.75, injury and dirt x1.5, every morale loss +1; a drug calms it for 3 cycles.
  // Owner, 2026-11-27: Aquaphobia (modifiers/status/disorder/aquaphobia_disorder.ts): a shower costs `apSurcharge` more AP and `moraleLoss` morale, once a day.
  // Owner, 2026-11-27: Pyromania (modifiers/status/disorder/pyromania_disorder.ts): -2 max morale, extinguishing x0.5, a 10% roll each cycle change to be compelled for 4 cycles (Ignite at 2 AP), -6 morale if it runs out, then a hidden 2-cycle grace.
  pyromania: { maxMoraleLoss: 2, extinguishFactor: 0.5, compelChance: 0.1, compelledCycles: 4, igniteAp: 2, moraleLoss: 6, graceCycles: 2 },
  aquaphobia: { apSurcharge: 2, moraleLoss: 3 },
  // Owner, 2026-11-28: Kinesiophobia (modifiers/status/disorder/kinesiophobia_disorder.ts): each AP-to-MP conversion costs `moraleLoss` morale.
  kinesiophobia: { moraleLoss: 1 },
  // Owner, 2026-11-28: Scopophobia (modifiers/status/disorder/scopophobia_disorder.ts): success x`successFactor` with a working camera or another living player in the room.
  scopophobia: { successFactor: 0.9 },
  sud: { maxMoraleLoss: 2, successFactor: 0.75, injuryFactor: 1.5, dirtFactor: 1.5, extraMoraleLoss: 1, drugPauseCycles: 3 },
  // Owner, 2026-11-28: a disorder can only be gained while sanity is below its threshold (sanity.ts).
  // Owner, 2026-11-25: sanity, its losses on a human's death and the disorder rolls it drives (sanity.ts).
  sanity: {
    start: 100, deathLoss: 1, witnessLoss: 4, killLoss: 10, killChanceFactor: 2, lowMorale: 5,
    disorderThresholds: {
      depression_disorder: 100, agoraphobia_disorder: 100, scopophobia_disorder: 100, kleptophobia_disorder: 95,
      aquaphobia_disorder: 95, kinesiophobia_disorder: 95, pyromania_disorder: 85, sud_disorder: 85,
    },
  },
} satisfies Partial<GameConfig>;
