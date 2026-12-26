import type { GameConfig } from "../types.ts";

/** Skills, and the items that work like them. Part of `DEFAULT_CONFIG` (config.ts). */
export const SKILLS_CONFIG = {
  // Owner, 2026-11-05: the Apprentice skill's apprenticeship action costs 1 AP.
  apprenticeship: { cost: { ap: 1 } },
  // Owner, 2026-10-16: the computer scientist skill holds up to 4 Computer points, gains 2 a day.
  computer: { capPoints: 4, pointsPerDay: 2 },
  // Owner, 2026-10-24: the designer skill holds up to 4 Designer points, gains 2 a day; they pay only for NERON projects.
  designer: { capPoints: 4, pointsPerDay: 2 },
  // Owner, 2026-11-09: the engineer skill holds up to 2 Engineer points, gains 1 a day; they pay for repair, dismantle, reinforce, hull repair, install, uninstall and renovate.
  engineer: { capPoints: 2, pointsPerDay: 1 },
  // Owner, 2026-11-14: Maintenance Agent grants +1 Engineer, +1 Garden, and +1 Cook point a day, sharing the existing caps.
  maintenanceAgent: { pointsPerDay: { eng: 1, garden: 1, cook: 1 } },
  // Owner, 2026-10-25 (the original skills.json): Gunman +2 Shoot points a day (max 4); Gunner doubles turret odds and damage;
  // Persistent's streak grows by x1.5 a miss instead of x1.25; Space Tactics shrinks 50% of waves by 33%; Polymath +2 channels, +1 Computer point a day, +2 cap.
  gunman: { capPoints: 4, pointsPerDay: 2, critWeightFactor: 2, plainMissWeightFactor: 2 },
  // Owner, 2026-10-27: Paranoid gives 1 extra Camera item when picked (the original gives 2).
  paranoid: { cameras: 1 },
  // Owner, 2026-11-14 (eMushpedia Observateur, upstream eMush): Search costs Observant 1 AP less; each Observant present has a 25% chance to reveal a covert action.
  observant: { searchApDiscount: 1, revealChance: 0.25 },
  // Owner, 2026-12-15: Green Thumb no longer gives hydropots (the ship starts with 2 more); grafts start 25% grown, plants
  // in the holder's room make oxygen outside the garden, and each holder in the room gives a sick plant 10% to recover.
  greenThumb: { graftHeadStart: 0.25, recoverChance: 0.1 },
  // Owner, 2026-10-27: Astrophysicist scans for 1 AP less and each remote analysis reveals 1 extra sector (the original skills.json).
  astrophysicist: { scanApDiscount: 1, extraSectors: 1 },
  gunner: { accuracyFactor: 2, damageFactor: 2 },
  // Owner, 2026-11-15: Infantryman doubles turret hit chance, grants +1 Shoot point/day and on pick (shared cap), and gives a customized blaster.
  infantryman: { accuracyFactor: 2, pointsPerDay: 1 },
  spaceTactics: { chance: 0.5, shrink: 0.33 },
  polymath: { channels: 2, computerPointsPerDay: 1, computerCapBonus: 2 },
  // Owner, 2026-10-24 (eMushpedia): the sprint skill adds 2 MP to each AP-to-MP conversion.
  sprinter: { extraMpPerConversion: 2 },
  // Owner, 2026-12-08: the hauler skill adds 1 inventory slot and removes the heavy-item MP penalty.
  hauler: { extraInventorySlots: 1 },
  // Owner, 2026-10-24 (eMushpedia): Anathema costs 1 AP; the Outcast's actions that roll succeed at x0.8.
  anathema: { cost: { ap: 1 }, successFactor: 0.8 },
  // Owner, 2026-11-12: the Politician's Coup costs 3 AP and has a 50% chance to make the actor dirty.
  coup: { cost: { ap: 3 }, dirtyChance: 0.5 },
  // Owner, 2026-11-18 (#462): the Commander's Issue mission costs 1 AP and grants a crewmate 3 AP (capped at max), once per ship per day.
  // Owner, 2026-11-23: Devotion adds 3 more AP to the recipient (6 total, capped at max).
  commanderMission: { cost: { ap: 1 }, apGranted: 3, devotedBonusAp: 3 },
  // Owner, 2026-10-24 (eMushpedia): the Leader's Fiery speech (2 AP, +2 morale each) and the Motivator's Boring speech (2 AP, +3 MP each, once a day).
  speech: { fiery: { ap: 2, morale: 2 }, boring: { ap: 2, mp: 3 } },
  // Owner, 2026-10-24 (eMushpedia Confident, Bourreau; actions.json TORTURE): Chitchat costs 1 AP once a day and gives
  // +2 morale; the Torturer's Interrogate costs 1 AP once a day, deals 1 damage, 15% dirt, 10% injury.
  chitchat: { cost: { ap: 1 }, morale: 2 },
  // Owner, 2026-11-13 (eMushpedia Pressentiment): Premonition costs 1 morale and no AP, and shows a crewmate's last action.
  // Owner, 2026-12-20: +1 morale per Terrible visions stack (one per use, one wears off per cycle).
  premonition: { moraleCost: 1, moralePerStack: 1 },
  // Owner, 2026-12-26: Sporacle's Fungal Vision costs 2 morale, once a day. A false statement's number is at most this far from the real one.
  fungalVision: { moraleCost: 2, falseSpread: { spores: 3, ap: 4, messages: 5, uses: 3, mush: 2, humans: 3, cycles: 3 } },
  // Shrink (owner, 2026-10-26, eMushpedia Psy): Comfort costs 1 AP and gives a roommate 2 morale; lying in a bed with a Shrink in the room gives 1 morale a cycle.
  comfort: { cost: { ap: 1 }, morale: 2, disorderPauseCycles: { min: 2, max: 8 } },
  // Owner, 2026-11-28: the Optimist (skill id `optimistic`). Tell joke: 2 AP, once a day; the listener
  // gains 1-3 morale and has their disorders calmed for 2-4 cycles, and may retell it once (1 AP) to someone who hasn't
  // heard it, until the day ends (jokes.ts).
  tellJoke: { cost: { ap: 2 }, retellCost: { ap: 1 }, morale: { min: 1, max: 3 }, disorderPauseCycles: { min: 2, max: 4 } },

  shrink: { lyingMorale: 1 },
  delog: { cost: { ap: 2 } },
  // Owner, 2026-11-26: the same hack on someone in your room costs 2 AP and shares the daily limit.
  radioPiracy: { cost: { ap: 3 }, inRoomCost: { ap: 2 } },
  factoryReset: { cost: { ap: 1 } },
  interrogate: { cost: { ap: 1 }, damage: 1, dirtyChance: 0.15, injuryChance: 0.1 },
  // Lethargy (owner, 2026-11-01): +1 AP a cycle from the 4th cycle change spent lying down, AP cap doubled.
  lethargy: { cyclesLying: 4, bonusAp: 1, maxApMultiplier: 2 },
  // Self-sacrifice (owner, 2026-12-01; eMushpedia): a Hopeless human with it loses this much HP each cycle end instead of dying.
  abnegation: { hpPerCycle: 1 },
  // Confirmed 2026-10-15: nobody starts with a skill; players pick up to three
  // (SKILL_SLOTS) with the free, permanent pick_skill action.
  startSkills: [],
  creative: { refundOdds: 0.5, refundAp: 1 },
  // Owner, 2026-10-18: the Expert skill raises every action's success, dirt and injury chances by 20%.
  expert: { factor: 1.2 },
  anticPerfume: { immuneCycles: 2 },
  strongSkin: { resistOdds: 0.5 },
  // Owner, 2026-12-05: Cold Blooded gains 3 AP per Mush or hostile death in the room; a combat hit gives x1.25 on the next attack.
  coldBlood: { ap: 3, successFactor: 1.25 },
  // Owner, 2026-12-11: Independent (`unconcerned`) multiplies the next action's odds by 1.25 per cycle spent alone, compounded.
  independent: { successFactor: 1.25 },
  logistics: { ap: 1 },
  caffeinomaniac: { ap: 2 },
  frugivore: { bananaAp: 1, alienFruitAp: 2 },
} satisfies Partial<GameConfig>;
