import type { GameConfig } from "../types.ts";

/** Infection, spores and Mush actions. Part of `DEFAULT_CONFIG` (config.ts). */
export const MUSH_CONFIG = {
  // Confirmed 2026-10-14: a human converts on reaching 3 contamination (items and skills will raise it).
  infection: { capacity: 3, mushophageBonus: 1 },
  // Confirmed 2026-10-15: spiking costs 1 AP and 1 spore, and raises a human's contamination by 1.
  // Owner, 2026-11-25: the Infector Mush skill holds 2 spike charges; the first spike starts the cooldown and both come back when it ends.
  spike: { cost: { ap: 1, spores: 1 }, cooldownCycles: 4, infectorCharges: 2 },
  bodyTransfer: { cost: { ap: 0 } },
  resetSkills: { cost: { ap: 2 } },
  // Owner, 2026-11-23 (matching eMush): Mass Mushification costs 2 AP and 2 spores, once per game, drains 2 AP from living humans and soils every living player.
  massMouldering: { cost: { ap: 2 }, spores: 2, apDrain: 2 },
  // Owner, 2026-12-25: NERON's Depression costs 2 AP and freezes the BIOS settings for 4 cycles, with a 6-cycle cooldown shared by all Mush.
  neronDepress: { cost: { ap: 2 }, freezeCycles: 4, cooldownCycles: 6 },
  // Owner, 2026-11-14: Demoralizer (disheartening_contact) costs 2 AP and lowers a living roommate's morale by 2.
  demoralize: { cost: { ap: 2 }, morale: 2 },
  // Owner, 2026-11-21: Bacteriophilia's give_disease, 1 AP, from `diseases.mushSkillDiseases`.
  giveDisease: { cost: { ap: 1 } },
  // Owner, 2026-11-21 (#473): Trapper's trap_room, 1 AP and 1 spore, no cooldown.
  trapper: { cost: { ap: 1 } },
  // Owner, 2026-11-25: Mycelium Spirit grows a Fairy Ring for 1 AP and 2 spores, once per mind; drawing from it costs
  // 1 AP (plus Constipaspore's extra, like extraction) for 1 spore, no dirt, outside the faction's daily cap.
  myceliumSpirit: { grow: { ap: 0, spores: 2, capBonus: 1 }, tap: { ap: 1, spores: 1 } },
  // Owner, 2026-11-22: Nightmarish's curse costs 2 AP and gives Bad Luck (`bad_luck_curse`).
  nightmare: { cost: { ap: 2 } },
  // Owner, 2026-11-22: Bad Luck multiplies an action's random injury and dirt chances by 4.
  badLuckCurse: { injuryFactor: 4, dirtFactor: 4 },
  // Owner, 2026-11-04: Phagocytosis costs 1 spore (no AP), heals 4 HP and gives 4 AP.
  consumeSpore: { cost: { ap: 0 }, effect: { hp: 4, ap: 4 } },
  // Owner, 2026-10-24: Fungal cuisine costs 1 AP and 1 spore and adds 1 contamination level to a food item.
  fungalCuisine: { cost: { ap: 1 } },
  // Confirmed 2026-10-13/14: extracting costs 1 AP and gives 1 spore; each Mush waits 4 cycles between extractions
  // and the faction shares 4 per day (skills and research will raise it).
  // Owner, 2026-12-27 (#917): the alpha Mush share 1 Clean extraction stack from 5.5 humans per Mush, 2 from 7.
  spores: {
    cost: { ap: 1 },
    effect: { spores: 1 },
    perDay: 4,
    max: 2,
    constipasporeExtraAp: 1,
    antisporeReduction: 2,
    cleanExtraction: [
      { humansPerMush: 5.5, stacks: 1 },
      { humansPerMush: 7, stacks: 2 },
    ],
  },
} satisfies Partial<GameConfig>;
