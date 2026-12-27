import type { GameConfig } from "../types.ts";

/** Glory per cause. Part of `DEFAULT_CONFIG` (config.ts). */
export const GLORY_CONFIG = {
  // Glory per cause (#354; rules-design.md "Glory"). Ids are the original's `glory_event` ids where one exists. Each
  // glory story adds the causes it wires up. A `scope: "all"` Mush cause is split among the living Mush
  // (`grantGlorySplit`). Mush numbers: owner, 2026-11-30 (#541), replacing the original's.
  glory: {
    // +1 per cycle to every active living player, whatever the role (owner, 2026-11-28).
    CYCLE_HUMAN: { points: 1, team: "both", scope: "all" },
    // Winning Hangman (#745; owner, 2026-12-19): +2 glory to the winner, on both ledgers (living only).
    MINIGAME_HANGMAN: { points: 2, team: "both", scope: "perso" },
    // Winning Ship naming (#744; owner, 2026-12-19): +1 glory to the winning name's submitter, on both ledgers (living only).
    MINIGAME_SHIP_NAMING: { points: 1, team: "both", scope: "perso" },
    // +2 per spore that reaches a human, to the Mush who gave it.
    INFECT: { points: 2, team: "mush", scope: "perso" },
    // A conversion: 24 split among the Mush who were already Mush, the leftover to the converter.
    NEW_MUSH: { points: 24, team: "mush", scope: "all" },
    // Any human death, from any cause: 12 split among the living Mush.
    HUMAN_DEAD: { points: 12, team: "mush", scope: "all" },
    // Chun's death: 12 more, split (stacks with HUMAN_DEAD; owner, 2026-12-02, #543).
    CHUN_DEAD: { points: 12, team: "mush", scope: "all" },
    // The killing blow on a Mush, to the human who struck it (the original's +3; owner, 2026-12-02, #543).
    MUSHICIDE: { points: 3, team: "human", scope: "perso" },
    // Curing a Mush with the serum, to the vaccinator; sealed, since it would reveal the role (owner, 2026-11-28).
    MUSH_CURED: { points: 16, team: "human", scope: "perso", sealed: true },
    // Crew achievements (#544), the original's numbers. A `humans` grant reaches a Mush's human ledger only.
    // A research completed, by its glory category (`RESEARCH_GLORY`, research.ts), to every living human.
    RESEARCH_SMALL: { points: 3, team: "human", scope: "all" },
    RESEARCH_STANDARD: { points: 6, team: "human", scope: "all" },
    RESEARCH_BRILLIANT: { points: 16, team: "human", scope: "all" },
    // The first link with Sol, to every living human.
    SOL_CONTACT: { points: 8, team: "human", scope: "all" },
    // The ship arrives in a planet's orbit, to every living human.
    NEW_PLANET: { points: 5, team: "human", scope: "all" },
    // Each member of an expedition as it sets out, any role (the original's `Both`; owner, 2026-11-30, #541).
    EXPEDITION: { points: 3, team: "both", scope: "perso" },
    // A hunter shot down, to the shooter (turret or patrol ship); a Mush shooter's human ledger only.
    DAEDALUS_DEFENDER: { points: 1, team: "human", scope: "perso" },
    // Wolf's rebel base reached, to every living human: Wolf's only effect.
    REBEL_WOLF: { points: 8, team: "human", scope: "all" },
    // A successful surgery, to every living human.
    NICE_SURGERY: { points: 5, team: "human", scope: "all" },
    // Upkeep (#545; owner, 2026-11-28 and 2026-12-03), new sources: a Mush earns them on the human ledger only.
    // A successful Repair (equipment, a door, an item) or Renovate (a patrol ship).
    REPAIR: { points: 1, team: "human", scope: "perso" },
    // A hull repair that adds hull.
    HULL_REPAIR: { points: 1, team: "human", scope: "perso" },
    // A fire put out (Extinguish, or a Firefighter's by hand).
    FIRE_PUT_OUT: { points: 1, team: "human", scope: "perso" },
    // Heal or a bandage on another player that restores HP; sealed, since it would show the patient was hurt.
    HEAL_OTHER: { points: 1, team: "human", scope: "perso", sealed: true },
    // Mush sabotage (#545; owner, 2026-11-30, #541). Every 10 hull points lost over the game, any cause: 6 split.
    HULL_LOST: { points: 6, team: "mush", scope: "all" },
    // A Sabotage that breaks its target.
    SABOTAGE: { points: 1, team: "mush", scope: "perso" },
    // Green jelly placed.
    GREEN_JELLY: { points: 1, team: "mush", scope: "perso" },
    // A spore extracted.
    SPORE_EXTRACTED: { points: 1, team: "mush", scope: "perso" },
    // A Doorman's door sabotage.
    DOOR_SABOTAGE: { points: 1, team: "mush", scope: "perso" },
    // A Traitor's expedition sabotage. Sealed: nothing may record it anywhere during play, the Traitor's own view included.
    EXPEDITION_SABOTAGE: { points: 1, team: "mush", scope: "perso", sealed: true },
    // Using Mass Mushification.
    MASS_MUSHIFICATION: { points: 8, team: "mush", scope: "perso" },
    // A Pyromaniac's fire catching, and each fire that spreads from it down the chain, to the mind that set it. Sealed:
    // NERON's line doesn't say whether a fire spread or broke out on its own, nor did anyone see where a spread came from.
    FIRE_CASCADE: { points: 1, team: "mush", scope: "perso", sealed: true },
    // A Bacteriophile's disease caught, and each catch that spreads from it down the chain, to the mind that gave it.
    // Sealed: other players' diseases are private, so a gain would show who caught one (or that a Hygienist resisted).
    DISEASE_CASCADE: { points: 1, team: "mush", scope: "perso", sealed: true },
    // Character glory, science and ship (#547; owner, 2026-12-03). Human causes limited to one character: a Mush
    // playing them earns them on the human ledger only. Paid to whoever plays the character, whoever caused it.
    // Chun, at each new day she is alive (active or not).
    CHUN_LIVES: { points: 1, team: "human", scope: "perso", character: "chun" },
    // Chun, per research completed that needs her (`RESEARCH_REQUIRES[…].chun`).
    PRECIOUS_BODY: { points: 4, team: "human", scope: "perso", character: "chun" },
    // Finola, per anti-Mush research completed (`ANTI_MUSH_RESEARCH`, research.ts).
    MUSH_SPECIALIST: { points: 3, team: "human", scope: "perso", character: "finola" },
    // Raluca, per 20% mark PILGRED crosses below 100 (the owner's +4, replacing the original's +2), whatever raised it.
    // Sealed: PILGRED's progress is seen only at its terminal, and a gain would show a mark had been crossed.
    PILGRED_MOTHER: { points: 4, team: "human", scope: "perso", character: "raluca", sealed: true },
    // Raluca, when PILGRED reaches 100% (owner: +16 for the last mark instead of +4). Not sealed: the repair is announced.
    PILGRED_MOTHER_DONE: { points: 16, team: "human", scope: "perso", character: "raluca" },
    // Kuan Ti, per NERON project completed, however (core work, NERON participation or update, a merchant).
    MAGELLAN_ARK: { points: 2, team: "human", scope: "perso", character: "kuanti" },
    // Ian, the first time he sows each alien species, base or hybrid (`GameState.naturalistSown`); never for a graft.
    NATURALIST: { points: 3, team: "human", scope: "perso", character: "ian" },
    // Terrence, per drone upgrade he makes.
    ROBOTIC_GRAAL: { points: 4, team: "human", scope: "perso", character: "terrence" },
    // Character glory, crew and space (#548; owner, 2026-12-03). Same rules as above: human causes, paid to whoever plays the character.
    // Eleesha, per rebel base reached, whoever decoded it.
    REBEL_CONTACT: { points: 2, team: "human", scope: "perso", character: "eleesha" },
    // Paola, when Kivanç's Xyloph entry is drawn. Not sealed (owner, 2026-12-03).
    LOOKING_FOR_KIVANC: { points: 8, team: "human", scope: "perso", character: "paola" },
    // Frieda, per planet she finds with a scan.
    PLANET_SEARCHER: { points: 2, team: "human", scope: "perso", character: "frieda" },
    // Frieda, each time the ship arrives in orbit of a planet.
    PLANET_FINDER: { points: 1, team: "human", scope: "perso", character: "frieda" },
    // Jin Su, each time the ship arrives in orbit of a planet while he is Commander.
    FAST_FORWARD: { points: 3, team: "human", scope: "perso", character: "jinsu" },
    // Roland, per hunter he shoots down (turret or patrol ship).
    HUNTER_NEMESIS: { points: 1, team: "human", scope: "perso", character: "roland" },
    // Hua, per expedition she sets out on.
    EXPLORATOR: { points: 3, team: "human", scope: "perso", character: "hua" },
    // Chao, per killing blow he deals to anyone else.
    PSYCHOPAT: { points: 3, team: "human", scope: "perso", character: "chao" },
    // Gioele, per Mush death, any cause. Sealed unless NERON announced the death, as MUSHICIDE.
    MUSH_FEAR: { points: 3, team: "human", scope: "perso", character: "gioele" },
    // Stephen, the first time he holds each title, a starting one included (owner: +6 instead of the original's +4).
    AMBITIOUS: { points: 6, team: "human", scope: "perso", character: "stephen" },
    // Stephen, per Fight on an expedition he is with (a pacified one is no longer a Fight).
    PRETTY_COOK: { points: 2, team: "human", scope: "perso", character: "stephen" },
    // Janice, per expedition event in an Intelligent life sector she is with (owner: Intelligent life only).
    ALIEN_FRIEND: { points: 3, team: "human", scope: "perso", character: "janice" },
    // The Persecutor (#546; owner, 2026-11-28 and 2026-12-04): each Anathema, +8 if the target is Mush when cursed, -8
    // if human. Sealed, since it would reveal the target's role. A Mush Persecutor earns nothing (sealed, human cause).
    TR_ANATHEM: { points: 8, team: "human", scope: "perso", sealed: true },
    // End of game (#546, endingGlory.ts), the original's numbers unless noted. The Mush rows go in full to each living
    // Mush (`perso`), not split. Return to Sol: +20 to every living human,
    // -10 to every living human per living Mush, +16 to every living Mush.
    RETURN_TO_SOL: { points: 20, team: "human", scope: "all" },
    SOL_MUSH_INTRUDER: { points: -10, team: "human", scope: "all" },
    SOL_MUSH_INVASION: { points: 16, team: "mush", scope: "perso" },
    // The Mush win by the last human dying or the ship destroyed (owner, 2026-12-04): +8 to every living Mush.
    MUSH_VICTORY: { points: 8, team: "mush", scope: "perso" },
    // Eden, to every living human unless noted (owner, 2026-12-04: the original's rows whose systems exist).
    EDEN_AT_LEAST: { points: 6, team: "human", scope: "all" },
    // Per living crew member, any role.
    EDEN_ONE_MAN: { points: 1, team: "human", scope: "all" },
    // The living crew has a male and a female character (Andie, neutral, counts as neither).
    EDEN_SEXY: { points: 4, team: "human", scope: "all" },
    // Schrödinger aboard and healthy, gone, or infected.
    EDEN_CAT: { points: 4, team: "human", scope: "all" },
    EDEN_NO_CAT: { points: -4, team: "human", scope: "all" },
    EDEN_MUSH_CAT: { points: -8, team: "human", scope: "all" },
    // Per living crew member with at least one disease (not an injury or disorder).
    EDEN_MICROBES: { points: -4, team: "human", scope: "all" },
    // Per alien plant species growing aboard (base or hybrid), and Ian's +3 on top.
    EDEN_ALIEN_PLANT: { points: 1, team: "human", scope: "all" },
    EDEN_ALIEN_PLANT_PLUS: { points: 3, team: "human", scope: "perso", character: "ian" },
    // To each living Technician (engineer), and each living Biologist, Nurse or Medic (owner added Medic, as eMush).
    EDEN_ENGINEERS: { points: 6, team: "human", scope: "perso" },
    EDEN_BIOLOGISTS: { points: 3, team: "human", scope: "perso" },
    // Per pregnant living crew member, and +4 to each pregnant player whatever the role (the original's `all`).
    PREGNANT_IN_EDEN: { points: 8, team: "human", scope: "all" },
    EDEN_PREGNANT: { points: 4, team: "both", scope: "perso" },
    // To the mind that computed Eden's coordinates, if alive.
    EDEN_COMPUTED: { points: 4, team: "human", scope: "perso" },
    // -16 to every living Mush (owner, 2026-11-28: the original's -16 per Mush to every human, flipped).
    EDEN_MUSH_INTRUDER: { points: -16, team: "mush", scope: "perso" },
  },
} satisfies Partial<GameConfig>;
