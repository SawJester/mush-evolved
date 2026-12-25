import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { WIKI_DISEASE_IDS, wikiDiseaseFacts } from "../src/wikiDiseases.ts";

const facts = (id: string) => wikiDiseaseFacts(DEFAULT_CONFIG, id);

describe("wikiDiseaseFacts", () => {
  it("covers every disease, disorder and injury once", () => {
    const { allDiseases, allDisorders, allInjuries } = DEFAULT_CONFIG.diseases;
    expect([...WIKI_DISEASE_IDS].sort()).toEqual([...allDiseases, ...allDisorders, ...allInjuries].sort());
    expect(new Set(WIKI_DISEASE_IDS).size).toBe(WIKI_DISEASE_IDS.length);
  });

  it("reads a disease's duration and spread from its stats", () => {
    expect(facts("cold_disease")).toMatchObject({
      kind: "disease",
      duration: { min: 8, max: 12 },
      spread: { touch: false, encounter: 0.02, cycle: 0.04 },
      immunityCycles: DEFAULT_CONFIG.diseases.cureImmunityCycles,
    });
    expect(facts("syphilis_disease").spread).toEqual({ touch: true });
    expect(facts("smallpox_disease").spread).toBeUndefined();
  });

  it("lists the config pools a disease is in", () => {
    expect(facts("flu_disease").sources).toEqual(["incident", "expedition_event", "expedition_fight"]);
    expect(facts("cold_disease").sources).toEqual(["incident", "bacteriophilia"]);
    expect(facts("tapeworm_disease").sources).toEqual(["alien_fruit"]);
    expect(facts("sepsis_disease").sources).toEqual(["failed_surgery"]);
    expect(facts("food_poisoning_disease").sources).toEqual(["spoiled_food"]);
  });

  it("gives a disorder no duration and its sanity threshold", () => {
    const f = facts("pyromania_disorder");
    expect(f.kind).toBe("disorder");
    expect(f.duration).toBeUndefined();
    expect(f.sanityBelow).toBe(DEFAULT_CONFIG.sanity.disorderThresholds.pyromania_disorder);
  });

  it("gives an injury its tiers and the weapons that cause it", () => {
    expect(facts("broken_foot_injury")).toMatchObject({ kind: "injury", upgradesTo: "mashed_foot_injury", upgradedFrom: [] });
    expect(facts("mashed_foot_injury").upgradedFrom).toEqual(["broken_foot_injury"]);
    expect(facts("shredded_hand_injury").cancels).toContain("burnt_hand_injury");
    expect(facts("burnt_hand_injury").cancelledBy).toEqual(["shredded_hand_injury", "shattered_arm_injury", "shattered_shoulder_injury"]);
    expect(facts("broken_foot_injury").duration).toBeUndefined();
    expect(facts("stiff_neck_injury").duration).toEqual({ min: 4, max: 4 });
    // The knife's random injuries draw from the blade pool.
    expect(facts("missing_finger_injury").weapons).toContain("knife");
    expect(facts("stiff_neck_injury").weapons).toEqual([]);
  });
});
