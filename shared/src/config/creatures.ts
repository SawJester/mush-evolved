import type { GameConfig } from "../types.ts";

/** Hostile NPCs, support drones and Schrödinger. Part of `DEFAULT_CONFIG` (config.ts). */
export const CREATURES_CONFIG = {
  // Hostile NPCs (hostiles.ts). PLACEHOLDER numbers, not decided: the intruder copies a player's starting stats.
  hostiles: {
    kinds: {
      intruder: {
        hp: 14,
        startAp: 8,
        maxAp: 12,
        apPerCycle: 1,
        startMp: 12,
        maxMp: 12,
        mpPerCycle: 1,
        // Owner, 2026-12-06: 3 slots, as a player's (a placeholder too). Filled only by tests and the Superkube so far.
        inventorySlots: 3,
        move: { cost: { ap: 1, mp: 0 } },
      },
      // Owner, 2026-12-06: the pirate acts like the intruder but fights with the weapons it holds. Its numbers copy the
      // intruder's (placeholders) except its HP (owner, 2026-12-09: 10) and its move, 1 MP (owner, 2026-12-11).
      pirate: {
        hp: 10,
        startAp: 8,
        maxAp: 12,
        apPerCycle: 1,
        startMp: 12,
        maxMp: 12,
        mpPerCycle: 1,
        // Owner, 2026-12-06 (the first six) and 2026-12-09 (the rest).
        names: [
          "Steven",
          "Bob",
          "Jack",
          "Butch",
          "Xor",
          "G",
          "Arthur",
          "Argos",
          "Baxter",
          "Balquix",
          "Cobalt",
          "Celery",
          "Dex",
          "Dax",
          "Euler",
          "Entrax",
          "Flynt",
          "Fault",
          "Graves",
          "Gloom",
          "Gold",
          "Hollows",
          "Hector",
          "Iggy",
          "Jollybeard",
          "Krill",
          "Lax",
          "Logos",
          "Malcolm",
          "Malice",
          "Nitro",
          "Octo",
          "Pepper",
          "Pi",
          "Quarters",
          "Qu",
          "Roaster",
          "Red",
          "Starlight",
          "Splinters",
          "Torm",
          "Tricky",
          "Uni",
          "Underbite",
          "Vin",
          "Vengeance",
          "Ward",
          "Watch",
          "Wiggles",
          "X-Ray",
          "Xylo",
          "Yeller",
          "Yield",
          "Zorg",
          "Zeta",
        ],
        inventorySlots: 3,
        // Owner, 2026-12-11: it moves for MP, not AP.
        move: { cost: { ap: 0, mp: 1 } },
        // Owner, 2026-12-07: always guarding, for players only; Elusive still slips past (actions/guard.ts).
        guards: true,
        // Owner, 2026-12-07: its starting weapon, drawn by weight; the Knife only from day 10 (owner, 2026-12-09).
        startWeapons: [
          { item: "stun_stick", weight: 70, fromDay: 1 },
          { item: "stun_gun", weight: 30, fromDay: 1 },
          { item: "knife", weight: 5, fromDay: 10 },
        ],
        // Owner, 2026-12-06: a full pirate in a bay leaves aboard a pirate ship for 2 AP (hostiles/actions/depart.ts).
        depart: { cost: { ap: 2 } },
      },
      // Owner, 2026-12-08: the vermin (hostiles/vermin.ts). One action a turn; always guarding, like the pirate.
      vermin: {
        hp: 5,
        startAp: 5,
        maxAp: 8,
        apPerCycle: 1,
        startMp: 4,
        maxMp: 8,
        mpPerCycle: 1,
        inventorySlots: 0,
        move: { cost: { ap: 0, mp: 1 } },
        guards: true,
        vermin: {
          bite: { cost: { ap: 1 }, successChance: 0.6, damage: 2, rabiesChance: 0.03, sporeChance: 0.1, sporeCooldownCycles: 2 },
          eat: { cost: { ap: 0 }, gain: { ap: 2, mp: 2 }, fullCycles: 4 },
          mate: { cost: { ap: 1 } },
          birth: { cost: { ap: 2 }, litterWeights: [60, 30, 10] },
        },
      },
    },
  },
  // #411, owner, 2026-11-11 (eMushpedia "Drone de soutien"): x1.25 a failure in a row, capped at 99%; reset by a success.
  // Owner, 2026-11-12 (#412): Upgrade is 2 AP and 2 metal scraps, 25% dirt and 5% injury (the original's actions.json); Turbo's 80% is eMushpedia's.
  // Owner, 2026-12-27 (#415): Pilot's x1.2 accuracy is eMush's; the charges, armor and hunter cutoffs are the owner's.
  drones: { failureMultiplier: 1.25, maxChance: 0.99, upgrade: { cost: { ap: 2 }, scraps: 2, dirtyChance: 0.25, injuryChance: 0.05 }, turboChance: 0.8, pilot: { accuracyFactor: 1.2, takeoffCharges: 6, landingArmor: 4, crowd: { hunters: 8, cycles: 2 }, swarm: 30 } },
  // Owner, 2026-11-21: eMush's cat AI (70% favoured move), spawn room (schrodinger_in_laboratory), and actions (Caress 1 AP/+3 morale once/10% injury, Infectious Caress 1 AP + 1 spore, Take 20% injury).
  schrodinger: {
    owner: "raluca",
    room: "LABORATORY",
    favoredChance: 0.7,
    caress: { cost: { ap: 1 }, morale: 3, injuryChance: 0.1 },
    mushCaress: { cost: { ap: 1, spores: 1 } },
    scratchSpores: 1,
    take: { injuryChance: 0.2 },
  },
} satisfies Partial<GameConfig>;
