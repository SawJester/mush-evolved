// Which skills exist and how many a player can hold. A skill's rules live in
// modifiers.ts (only some have any yet); this list is what can be picked.

import type { CharacterId } from "./characters.ts";
import { type HasRng, rollWeighted } from "./rng.ts";
import type { PlayerState } from "./types.ts";

/**
 * Every human skill. Each character picks only from their own list (CHARACTER_SKILLS); books teach any of them.
 * Ids are the lowercase ids from the original design table (`Mush/derived/data/Data/skills.json`, human, not
 * beta), which are also the icon file names under `Mush/www/img/icons/skills`. The last ten are on a character's
 * list on eMushpedia but not retained in the original (the first seven) or new in eMush (the last three, which
 * have no icon, though Maintenance Agent uses the removed Dreamer icon, Bodyguard uses Independent's brick wall
 * icon, Independent uses the removed Daunting icon, and Infantryman uses the removed Crazy Eye icon). Mankind's Only
 * Hope is left out: it is Chun's trait here (owner, 2026-10-18; `modifiers/traits/mankind_only_hope.ts`).
 */
export const SKILLS = [
  "engineer",
  "astrophysician",
  "pilot",
  "gunman",
  "cook",
  "botanic",
  "biologist",
  "designer",
  "medic",
  "first_aid",
  "leadership",
  "sturdy",
  "sprint",
  "fireman",
  "hunt",
  "survival",
  "unconcerned",
  "computer",
  "radio_expert",
  "diplomacy",
  "shrink",
  "persistent",
  "robotics",
  "paranoid",
  "caffeinomaniac",
  "physicist",
  "apprentice",
  "premonition",
  "wrestler",
  "green_thumb",
  "genius",
  "observant",
  "torturer",
  "logistics",
  "rebel",
  "escape",
  "neron_only_friend",
  "stickler",
  "juge",
  "creative",
  "fast_backward",
  "abnegation",
  "antic_perfume",
  "metaliciste",
  "space_tactics",
  "devoted",
  "skilful",
  "expert",
  "confident",
  "strong_skin",
  "motivator",
  "gunner",
  "polymath",
  "politician",
  "cold_blood",
  "optimistic",
  "lethargy",
  "panic",
  "mycologist",
  "frugivore",
  "opportunist",
  "bodyguard",
  "infantryman",
  "maintenance_agent",
  "hauler",
  "watchman",
  "sporacle",
] as const;

export type SkillId = (typeof SKILLS)[number];

/**
 * The skills a randomly rolled skill book (apprentron) can teach, with their weights (owner, 2026-12-01): the
 * starting apprentron, Xyloph's school manuals and the Scrap heap project all roll from this. Books with a fixed
 * skill (the cook bible) don't.
 */
export const SKILL_BOOK_WEIGHTS = Object.freeze({
  engineer: 14,
  pilot: 12,
  astrophysician: 10,
  biologist: 10,
  botanic: 10,
  gunman: 10,
  radio_expert: 9,
  medic: 8,
  sprint: 8,
  shrink: 6,
  robotics: 4,
  fireman: 2,
  computer: 2,
  diplomacy: 2,
  logistics: 2,
  hauler: 2,
} satisfies Partial<Record<SkillId, number>>);

/** A skill for a randomly rolled skill book, drawn by SKILL_BOOK_WEIGHTS; advances `holder.rng`. */
export function rollBookSkill(holder: HasRng): SkillId {
  const choices = Object.entries(SKILL_BOOK_WEIGHTS) as [SkillId, number][];
  return choices[rollWeighted(holder, choices.map(([, w]) => w))]![0];
}

export function isSkill(value: unknown): value is SkillId {
  return typeof value === "string" && (SKILLS as readonly string[]).includes(value);
}

/**
 * The human skills each character can pick (owner, 2026-10-25): their list on eMushpedia's character pages, which
 * matches the original's `heros.json` except for eMush's changes to Chao (Bodyguard and Infantryman for Crazy Eye
 * and Daunting) and Chun (Maintenance Agent for Mankind's Only Hope, now her trait). The `anySkill` cheat lifts it.
 */
export const CHARACTER_SKILLS: Readonly<Record<CharacterId, readonly SkillId[]>> = {
  // The alternates (owner, 2026-12-03): their lists in the original's `heros.json`.
  andie: ["pilot", "devoted", "skilful", "confident", "expert"],
  chao: ["gunman", "survival", "wrestler", "torturer", "bodyguard", "infantryman"],
  chun: ["maintenance_agent", "first_aid", "premonition", "escape", "lethargy"],
  derek: ["gunman", "wrestler", "fireman", "motivator", "strong_skin", "hauler"],
  eleesha: ["hunt", "persistent", "observant", "computer", "engineer", "polymath"],
  finola: ["biologist", "medic", "first_aid", "diplomacy", "stickler"],
  frieda: ["astrophysician", "pilot", "survival", "computer", "radio_expert", "antic_perfume"],
  gioele: ["sturdy", "paranoid", "caffeinomaniac", "astrophysician", "panic", "juge"],
  hua: ["pilot", "botanic", "survival", "engineer", "persistent", "fast_backward"],
  ian: ["botanic", "biologist", "mycologist", "green_thumb", "fireman", "frugivore"],
  janice: ["shrink", "computer", "neron_only_friend", "diplomacy", "radio_expert", "abnegation"],
  jinsu: ["leadership", "pilot", "cold_blood", "gunman", "logistics", "space_tactics"],
  kuanti: ["designer", "optimistic", "astrophysician", "engineer", "leadership", "politician"],
  paola: ["radio_expert", "logistics", "gunman", "biologist", "rebel", "gunner"],
  raluca: ["physicist", "unconcerned", "engineer", "genius", "designer"],
  roland: ["sprint", "pilot", "gunman", "fireman", "optimistic", "creative"],
  stephen: ["cook", "sturdy", "opportunist", "gunman", "apprentice", "creative"],
  terrence: ["robotics", "engineer", "pilot", "gunman", "computer", "metaliciste"],
};

/**
 * Mush skills a Mush player can pick, in their own slots (MUSH_SKILL_SLOTS) beside the human ones (owner,
 * 2026-10-24: all of them for now). Ids are the lowercase ids of the Mush, retained, not beta rows of the same
 * design table, which are also the icon file names.
 */
export const MUSH_SKILLS = [
  "pyromane",
  "tough",
  "fertile",
  "ninja",
  "sapper",
  "nimble_fingers",
  "water_resistant",
  "traitor",
  "doorman",
  "neron_access",
  "fungus_cook",
  "radio_piracy",
  "nightmare",
  "disheartening_contact",
  "transfert",
  "bacterial_contact",
  "infectious_agent",
  "phagocytosis",
  "trapper",
  "mycellium_spirit",
  "anonymous",
  "massggedon",
  "nerondepress",
  "slimetrap",
  "electro_slime",
  "defacer",
  "epigenetics",
] as const;

export type MushSkillId = (typeof MUSH_SKILLS)[number];

export function isMushSkill(value: unknown): value is MushSkillId {
  return typeof value === "string" && (MUSH_SKILLS as readonly string[]).includes(value);
}

/** Mush skills every Mush gets for free without picking or using a Mush skill slot (owner, 2026-11-11, 2026-11-21). */
export const INNATE_MUSH_SKILLS = ["fertile"] as const satisfies readonly MushSkillId[];

export function isInnateMushSkill(value: unknown): value is (typeof INNATE_MUSH_SKILLS)[number] {
  return typeof value === "string" && (INNATE_MUSH_SKILLS as readonly string[]).includes(value);
}

/**
 * Mush skills that stay defined (removing an id would bump the game version) but can't be picked and aren't
 * offered in the picker (owner, 2026-11-26, 2026-12-09): Slime Trap, Infector, and Anonymush.
 */
export const DISABLED_MUSH_SKILLS = ["slimetrap", "infectious_agent", "anonymous"] as const satisfies readonly MushSkillId[];

export function isDisabledMushSkill(value: unknown): boolean {
  return typeof value === "string" && (DISABLED_MUSH_SKILLS as readonly string[]).includes(value);
}

/** Mush skills offered in the Mush skill picker (excludes innate and disabled Mush skills). */
export const PICKABLE_MUSH_SKILLS: readonly MushSkillId[] = MUSH_SKILLS.filter((s) => !isInnateMushSkill(s) && !isDisabledMushSkill(s));

/** Mush skill slots per Mush player (owner, 2026-10-24), separate from the human ones. */
export const MUSH_SKILL_SLOTS = 4;

/** Human skill slots per player. The book slot (`PlayerState.bookSkill`) is a fourth, filled only by a skill book. */
export const SKILL_SLOTS = 3;

type SkillHolder = Pick<PlayerState, "skills" | "bookSkill" | "mushSkills"> & Partial<Pick<PlayerState, "role">>;

/** Every skill the player has: the picked human ones, the book slot's, the picked Mush ones, and any innate Mush skills. */
export function skillsOf(player: Readonly<SkillHolder>): string[] {
  const innate = player.role === "mush" ? INNATE_MUSH_SKILLS.filter((s) => !player.mushSkills.includes(s)) : [];
  return [...player.skills, ...(player.bookSkill === undefined ? [] : [player.bookSkill]), ...player.mushSkills, ...innate];
}

/** The skills a Skilful (`skilful`) player counts as having for merchants' deals and NERON projects (owner, 2026-11-26). */
export const SKILFUL_ROLES: readonly SkillId[] = ["botanic", "diplomacy", "biologist"];

export function hasSkill(player: Readonly<SkillHolder>, skill: string): boolean {
  return (
    player.skills.includes(skill) ||
    player.bookSkill === skill ||
    player.mushSkills.includes(skill) ||
    (player.role === "mush" && isInnateMushSkill(skill))
  );
}

/**
 * A shallow copy of `player` without `skill` (from `skills`, `bookSkill`, or `mushSkills`), for measuring what a single
 * skill added or saved (#760, #765). Innate Mush skills are kept, so a skill held only that way measures as 0.
 */
export function withoutSkill(player: Readonly<PlayerState>, skill: string): PlayerState {
  return {
    ...player,
    skills: player.skills.filter((s) => s !== skill),
    mushSkills: player.mushSkills.filter((s) => s !== skill),
    ...(player.bookSkill === skill ? { bookSkill: undefined } : {}),
  };
}

/** How much of a skill's listed effects the rules implement. A skill missing from SKILL_STATUS is "none". */
export type SkillStatus = "full" | "partial" | "none";

/**
 * Implementation status shown in the skill picker. Update it when a skill gains rules. Bonuses for developing
 * NERON projects are left out of this count (owner, 2026-10-16).
 */
export const SKILL_STATUS: Readonly<Partial<Record<SkillId | MushSkillId, SkillStatus>>> = {
  // +3 AP per Mush or hostile death in the room, and the `cold_blooded` buff from combat hits (owner, 2026-12-05, modifiers/skills/cold_blood.ts).
  cold_blood: "full",
  // Independent: x1.25 per cycle spent alone on the next action with odds, lost on meeting anyone (owner, 2026-12-11, modifiers/skills/unconcerned.ts).
  unconcerned: "full",
  // At 0 morale a human loses 1 HP per cycle instead of dying, and survives 0 max morale (owner, 2026-12-01, morale.ts, adjustStats.ts).
  abnegation: "full",
  // Heal bonus, research bonus, reads drug properties, and surgery (anywhere with a medikit, 1.5x odds; owner, 2026-11-17, actions/surgery.ts, modifiers/skills/medic.ts).
  medic: "full",
  // Each heal or bandage by a human Mycologist removes 1 contamination from a human patient, silently (owner, 2026-11-14, modifiers/skills/mycologist.ts).
  mycologist: "full",
  // 16 cycles of room log (owner, 2026-11-05, #365, log.ts), crew movement direction and ship takeoff/landing logs (owner, 2026-11-21, 2026-11-22, log.ts, rules.ts), cancels Found dead on expeditions (owner, 2026-11-08, #357, expeditions.ts), and prints THE List (owner, 2026-11-21, #266, actions/print_list.ts).
  hunt: "full",
  // Apprenticeship (owner, 2026-11-05, actions/apprenticeship.ts).
  apprentice: "full",
  // Flying patrol ships and the Pasiphae, clean takeoffs and landings, doubled patrol-ship shot odds, and expedition piloting (patrol.ts, modifiers/skills/pilot.ts, expeditions.ts).
  pilot: "full",
  // Heavy-item penalty, +1 punch damage, and Throw Out (owner, 2026-10-16, 2026-11-15).
  sturdy: "full",
  // +1 inventory slot and no heavy-item MP penalty (owner, 2026-12-08, modifiers/skills/hauler.ts).
  hauler: "full",
  // +2 punch damage, not stacking with Solid (owner, 2026-11-26, modifiers/skills/wrestler.ts) and Throw Out (owner, 2026-11-15, actions/throw_out.ts).
  wrestler: "full",
  // Free heal points (2/day) and reads drug properties and gets +1 Drug Dispenser option (owner, 2026-11-13).
  first_aid: "full",
  // Premonition: reveals a crewmate's last action for 1 morale, +1 per Terrible visions stack (owner, 2026-11-13 and 2026-12-20, actions/premonition.ts).
  premonition: "full",
  // Computer points (research, NERON projects, comms, planet analysis, hack) and doubled hack odds (modifiers/skills/computer.ts, actions/hack.ts).
  computer: "full",
  // Reads drug properties, +2 Drug Dispenser options, and +4 research bonus (drugs.ts, research.ts).
  biologist: "full",
  // PILGRED points and the PILGRED repair bonus (owner, 2026-10-21).
  physicist: "full",
  // Engineer points, PILGRED repair bonus, doubled repair and renovation odds, Dismantle, and Reinforce (modifiers/skills/engineer.ts, actions/dismantle.ts, actions/reinforce.ts, pilgred.ts).
  engineer: "full",
  creative: "full",
  lethargy: "full",
  // +1 AP and +1 MP each cycle change while the ship has 16 or more alerts (owner, 2026-12-08, modifiers/skills/panic.ts).
  panic: "full",
  // Lower melee odds against its holder and moving past Guardians (modifiers/skills/escape.ts, actions/guard.ts).
  escape: "full",
  antic_perfume: "full",
  logistics: "full",
  caffeinomaniac: "full",
  stickler: "full",
  // Designer points, spent on NERON projects only (owner, 2026-10-24); its project bonus is in PROJECTS.
  designer: "full",
  // +2 MP per AP-to-MP conversion (owner, 2026-10-24) and +1 expedition sector (owner, 2026-11-08, #358).
  sprint: "full",
  // Coup (owner, 2026-11-12, coup.ts).
  politician: "full",
  // Anathema and the Outcast status (owner, 2026-10-24, anathema.ts); it also ends when the Outcast goes inactive (#145).
  juge: "full",
  // Fiery speech (owner, 2026-10-24, speech.ts).
  leadership: "full",
  // Boring speech (owner, 2026-10-24, speech.ts).
  motivator: "full",
  // Interrogate, revealing the target's recent actions (owner, 2026-10-24, interrogate.ts).
  torturer: "full",
  // Others can Chitchat with you, revealing their recent actions (owner, 2026-10-24, chitchat.ts).
  confident: "full",
  // Optimist: Tell joke and Retell for those who heard it (owner, 2026-11-28, jokes.ts, actions/tell_joke.ts, actions/retell_joke.ts).
  optimistic: "full",
  // Comfort (which also calms a disorder for 2-8 cycles) and +1 morale a cycle to roommates lying down (owner, 2026-10-26).
  shrink: "full",
  // Doubled odds of the link with Sol, x1.5 for roommates (owner, 2026-10-21, comms.ts).
  radio_expert: "full",
  // A Rebel Blaster when picked (an iTrackie for whoever carries it, chat.ts); sees the next expedition sector and
  // Divert (owner, 2026-12-07, modifiers/skills/rebel.ts, actions/divert.ts). No decoding bonus any more.
  rebel: "full",
  // Garden points, seeing plant sickness, fruit lore, grafting, +1 fruit on expedition Harvest events, merchant deal, and NERON project bonuses (botany.ts, fruits.ts, actions/graft.ts, expeditions.ts, merchants.ts, projects.ts).
  botanic: "full",
  // +3 AP when given a Commander mission, capped at maxAp (owner, 2026-11-23, modifiers/skills/devoted.ts).
  devoted: "full",
  // Counts as Botanist, Diplomat, and Biologist without their actions or resources: plant sickness (botany.ts), fruit lore (fruits.ts), drug lore / +2 Drug Dispenser options (drugs.ts), +4 research bonus (research.ts), merchant deals (merchants.ts), the Diplomat's expedition Fight replacements + Harvest +1 fruit (expeditions.ts), and NERON project boosts on Botanist and Biologist projects (projects.ts `projectSkillsFor`).
  skilful: "full",
  // Mush skill: the one-use reset of the Mush skills (owner, 2026-11-13, actions/reset_skills.ts).
  epigenetics: "full",
  // Mush skill: once per game, 2 AP and 2 spores, drains 2 AP from living humans and soils every living player bypassing apron/Stickler (owner, 2026-11-23, actions/mass_mouldering.ts).
  massggedon: "full",
  // Mush skill: freezes the BIOS settings for 4 cycles from anywhere aboard; one cooldown for all Mush (owner, 2026-12-25, actions/neron_depress.ts).
  nerondepress: "full",
  // Mush skill: the one-use body swap (owner, 2026-10-24, body_transfer.ts).
  transfert: "full",
  // 50% chance to resist Mush contamination and physical diseases, humans only (owner, 2026-11-14, infection.ts, diseases.ts).
  strong_skin: "full",
  // Mush skill: spores into food (owner, 2026-10-24, fungal_cuisine.ts; Cook-point interaction 2026-11-25).
  fungus_cook: "full",
  // Mush skill: eat a spore for 4 HP and 4 AP (owner, 2026-11-04, actions/consume_spore.ts).
  phagocytosis: "full",
  // Innate Mush skill: every Mush gets one free spore extraction a day without using a slot (owner, 2026-10-27, 2026-11-11, 2026-11-21, actions/extract_spore.ts).
  fertile: "full",
  // Mush skill: showering costs at most 1 AP and no HP (owner reading of eMushpedia, 2026-10-27, actions/shower.ts).
  water_resistant: "full",
  // Mush skill: enter/exit Nimble mode for 0 AP; room-level public actions become secret (owner, 2026-11-14, actions/nimble.ts).
  nimble_fingers: "full",
  // Mush skill: become a ninja / become normal for 0 AP; your room lines name you "Someone" (owner, 2026-11-22, actions/ninja.ts).
  ninja: "full",
  // Mush skill: hack a player's iTrackie at the Com center, read their channels from then on and post as them (owner, 2026-11-18, radioPiracy.ts).
  radio_piracy: "full",
  // Mush skill: Clear the logs, once a day for 2 AP; the room records nothing until the cycle ends (owner, 2026-11-22, actions/delog.ts).
  defacer: "full",
  //Increases success rate, injury chance, and dirty chance by 20%
  expert: "full",
  // Free turret shots from Shoot points (owner, 2026-10-25), +1 expedition strength with a working gun (owner,
  // 2026-11-08, #358), and doubled critical hit / non-fumble miss outcome weights on firearms (modifiers/skills/gunman.ts).
  gunman: "full",
  // Scan for planets costs 1 AP less; remote analyses reveal 1 extra sector; +4 on its two NERON projects (owner, 2026-10-27).
  astrophysician: "full",
  // While alive and aboard (not on a planet): NERON project contributions get the top of their range, projects/research CPU
  // priority +1 more, Astronavigation priority a 33% chance of one more sector; the holder changes CPU priority any number of times (owner, 2026-12-08; bios.ts).
  neron_only_friend: "full",
  // One extra camera item when picked and free install/uninstall of cameras (owner, 2026-10-27, modifiers/skills/paranoid.ts).
  paranoid: "full",
  // Watch one room with a camera from another (owner, 2026-12-25, #713, watching.ts, actions/watch.ts). On no character's list yet.
  watchman: "full",
  // Fungal Vision: two statements about the Mush, one true and one false, once a day for 2 morale (owner, 2026-12-26, actions/fungal_vision.ts, Statements/). On no character's list yet.
  sporacle: "full",
  // Search 1 AP cheaper (modifiers/skills/observant.ts) and a 25% chance per Observant to reveal a covert action in their room (owner, 2026-11-14, log.ts).
  observant: "full",
  // 25% graft head start (#438, actions/graft.ts); oxygen outside the garden and 10% recovery per holder for plants in
  // the holder's room (owner, 2026-12-15, botany.ts).
  green_thumb: "full",
  // A support drone blueprint when picked and upgrading drones with metal scraps (#411, #412, modifiers/skills/robotics.ts, actions/upgrade_drone.ts).
  robotics: "full",
  // Doubled turret odds and damage (owner, 2026-10-24).
  gunner: "full",
  // Saboteur: triples the odds of Sabotage (owner, 2026-11-07, modifiers/skills/sapper.ts) and adds Contaminate to research (actions/contaminate.ts).
  sapper: "full",
  electro_slime: "full",
  // Hard-boiled: -1 on each non-critical punch or weapon hit, not expeditions, never below 1 (owner, 2026-11-22; modifiers/skills/tough.ts).
  tough: "full",
  // Ignite: 4 AP, a secret fire at the next cycle change (owner, 2026-11-03, actions/ignite.ts).
  pyromane: "full",
  // Sure extinguisher use and the manual try (owner, 2026-11-01); its project bonus is in PROJECTS.
  fireman: "full",
  // Snoop: once a day per storage room, free, finds one item by the wiki's weights; 50% dirt, 10% injury (owner, 2026-11-01, actions/snoop.ts).
  metaliciste: "full",
  // A faster-growing failure streak (x1.5 a miss) on every action with odds (owner, 2026-10-25, 2026-11-26; actions/action.ts `chance`).
  persistent: "full",
  // 50% of hunter waves come 33% smaller (owner, 2026-10-25).
  space_tactics: "full",
  // Two more channels and Computer points (owner, 2026-10-25); no expedition bonus (owner, 2026-11-26).
  polymath: "full",
  // Ceasefire (actions/ceasefire.ts); on expeditions, Fight becomes New Sector in Intelligent life and Nothing in `expedition.diplomacyTags` (owner, 2026-11-26, expeditions.ts `pacified`); unlocks Diplomat merchant deals (merchants.ts).
  diplomacy: "full",
  // End an expedition for 2 AP (owner, 2026-11-08, #358, actions/u_turn.ts); sees the next sector (owner, 2026-11-17).
  fast_backward: "full",
  // Mush skill: a free, secret expedition Sabotage (owner, 2026-11-08, #358, actions/sabotage_expedition.ts) of the next sector; sees the next sector (owner, 2026-11-17).
  traitor: "full",
  //Mush skill: Allows for accessing Bios.
  neron_access: "full",
  // Mush skill: a Mush with it can show disease special logs, like vomiting (diseases.ts, canHaveSpecialLogs), and give a
  // roommate or themselves a disease for 1 AP (owner, 2026-11-21, actions/give_disease.ts).
  bacterial_contact: "full",
  // Nightmarish curses a living human roommate with Bad Luck for 2 AP (owner, 2026-11-22, actions/nightmare.ts); the original sleep-bonus effect is replaced.
  nightmare: "full",
  // Instantly complete a research, project, or repair (owner, 2026-10-25, actions/become_genius.ts).
  genius: "full",
  // +4 Cook points a day and 4 when picked (owner, 2026-11-14, modifiers/skills/cook.ts); alien fruit lore (fruits.ts) and FOOD_RETAILER project bonus (projects.ts).
  cook: "full",
  // +1 Engineer, Garden, and Cook point a day and 1 of each when picked (owner, 2026-11-14, modifiers/skills/maintenance_agent.ts).
  maintenance_agent: "full",
  // Expedition: -1 damage per hit, +1 Alien Steak on Provision events, and chosen last on Kill events (expeditions.ts).
  survival: "full",
  // Protect a crewmate for 1 AP; aggressive actions targeting them in the same room cost +2 AP; Guard costs -1 AP (owner, 2026-11-14 & 2026-11-24, actions/protect.ts, modifiers/skills/bodyguard.ts).
  bodyguard: "full",
  // +1 AP on eating a banana and +2 AP on eating an alien fruit, humans only (owner, 2026-11-14, modifiers/skills/frugivore.ts).
  frugivore: "full",
  // Doubles turret hit chance, +1 Shoot point/day and on pick, and starts with a customized blaster (owner, 2026-11-15, modifiers/skills/infantryman.ts).
  infantryman: "full",
  // Mush skill (Demoralizer): 2 AP, covert + aggressive, lowers a living roommate's morale by 2 (owner, 2026-11-14, actions/demoralize.ts).
  disheartening_contact: "full",
  // Mush skill (Doorman): sabotage any working door of your room, always succeeds; first use each day free, later ones cost 2 AP, covert (owner, 2026-11-14, actions/sabotage_door.ts).
  doorman: "full",
  // Mush skill (Trapper): 1 AP and 1 spore, covert + spore-tagged, booby-traps the current room so the next player to interact with it is contaminated (owner, 2026-11-21, #473, traps.ts, actions/trap_room.ts).
  trapper: "full",
  // Mush skill Infector: 2 spike charges, both back when the cooldown the first started ends (owner, 2026-11-25, actions/spike.ts).
  infectious_agent: "full",
  // Mush skill (Mycelium Spirit): grow one Fairy Ring per mind (0 AP, 2 spores; secret, rings Myco-alarms), each +1 to the faction's daily spore cap; rings never vanish; any Mush draws 1 spore a day from it for 1 AP, no dirt, inside the daily cap, no alarm (owner, 2026-11-25, 2026-12-19, fairyRings.ts). Not eMush's +1 daily spore.
  mycellium_spirit: "full",
};

export function skillStatus(skill: string): SkillStatus {
  return isSkill(skill) || isMushSkill(skill) ? (SKILL_STATUS[skill] ?? "none") : "none";
}
