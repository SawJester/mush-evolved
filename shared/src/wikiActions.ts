// What the wiki's Action visibility page shows (#918): every action a player can take with its kind, who only a Mush can
// do, which ones ring a Myco-alarm, where each comes from, and where what others learn differs from the kind. The kind,
// the Mush mark and the alarm are the action's own (`ACTIONS`), so a change there reaches the page on its next build. The
// notes and the sources are hand-kept: `wikiActions.test.ts` fails on an action that is neither listed nor excused, and
// on one whose log lines differ from its kind with no note or reason. Pure: no state, no RNG.

import { ACTIONS, actionVisibility, type ActionType, type ActionVisibility } from "./actions.ts";
import { NIMBLE } from "./actions/nimble.ts";
import type { ItemTypeId } from "./itemIds.ts";
import type { MushSkillId, SkillId } from "./skills.ts";
import type { GameConfig } from "./types.ts";
import type { DeepReadonly } from "./types/config.ts";
import type { WikiItemGroup } from "./wiki.ts";
import { ALIEN_FRUIT_ACTIONS, DRUG_ACTIONS, EQUIPMENT_ACTIONS, HYBRID_ACTIONS, ITEM_ACTIONS, PLANT_ACTIONS } from "./wikiCatalog.ts";

/** The page's id in the `mechanics` section. */
export const WIKI_ACTION_VISIBILITY_PAGE = "action_visibility";

/** The kinds in the page's order: the short lists first. */
export const WIKI_ACTION_KINDS = ["covert", "secret", "private", "public"] as const satisfies readonly ActionVisibility[];

/** The action types not on the page, and why. */
export const WIKI_ACTIONS_LEFT_OUT: Readonly<Partial<Record<ActionType, string>>> = {
  ready: "End cycle, offered only in a game whose cycles are ended by hand (`config.manualCycles`): development.",
  swap_character: "Development cheat.",
  warp_to_planet: "Development cheat.",
};

/** Types that are one action to a player (the same name, kind and effect), listed on the row of the type they map to. */
export const WIKI_ACTION_VARIANTS: Readonly<Partial<Record<ActionType, ActionType>>> = {
  radio_piracy_room: "radio_piracy",
  radio_piracy_item: "radio_piracy",
};

/** What others learn beyond the action's kind, each a sentence in the wiki's strings (`wiki.visibility.note.<key>`). */
export const WIKI_ACTION_NOTES = {
  extinguish: ["failure"],
  extinguish_manually: ["failure"],
  repair: ["failure"],
  repair_hull: ["failure"],
  renovate: ["failure"],
  dismantle: ["failure"],
  compute_eden: ["failure"],
  scan_planet: ["result", "liquidMap"],
  analyze_planet: ["result"],
  query_pheromodem: ["result"],
  vaccinate: ["result", "patient"],
  interrogate: ["torturer"],
  chitchat: ["confident"],
  consume: ["eaten"],
  consume_spore: ["sameAsConsume"],
  coup: ["coup"],
  delog: ["delog"],
  bond: ["target"],
  flirt: ["target"],
  dtt: ["target"],
  stt: ["target"],
  issue_mission: ["target"],
  body_transfer: ["bodyTransfer"],
  mass_mouldering: ["massMouldering"],
  report_fire: ["announcedNamed"],
  report_equipment: ["announcedNamed"],
  report_door: ["announcedNamed"],
  return_to_sol: ["announcedNamed"],
  travel_to_eden: ["announcedNamed"],
  neron_depress: ["announcedUnnamed"],
  close_deal: ["announcedUnnamed"],
  refuse_signal: ["announcedUnnamed"],
  travel: ["trip"],
  leave_orbit: ["trip"],
  contact_sol: ["contactSol"],
  contact_xyloph: ["xyloph"],
  set_bios: ["inhibitors"],
  repair_pilgred: ["pilgred"],
  research: ["research"],
  spoil_research: ["research"],
  project: ["project"],
  update_neron: ["project"],
  ignite: ["ignite"],
  green_jelly: ["greenJelly"],
  turret_attack: ["turret"],
  move: ["twoRooms"],
  throw_out: ["twoRooms"],
  sneaky_shower: ["sneakyShower"],
  tube_transfer: ["tube"],
  end_ceasefire: ["ceasefire"],
  lie_down: ["bed"],
  get_up: ["bed"],
  icarus_takeoff: ["expedition"],
  land_on_planet: ["aboardShip", "expedition"],
  u_turn: ["uTurn"],
  divert: ["divert"],
  pick_skill: ["skills"],
  apprenticeship: ["skills"],
  claim_slot: ["plan"],
  withdraw_slot: ["plan"],
  mark_done: ["plan"],
  cancel_plan: ["plan"],
  summon: ["plan", "summon"],
} as const satisfies Partial<Record<ActionType, readonly string[]>>;
export type WikiActionNote = (typeof WIKI_ACTION_NOTES)[keyof typeof WIKI_ACTION_NOTES][number];

interface Source {
  readonly skills?: readonly (SkillId | MushSkillId)[];
  readonly items?: readonly ItemTypeId[];
  readonly equipment?: readonly string[];
}

/**
 * The skills an action needs, and the items or equipment it comes from where the item and equipment pages' tables
 * (wikiCatalog.ts) don't say: `items` and `equipment` here replace what those give. Anyone can do an action with no skill.
 */
export const WIKI_ACTION_SOURCES: Readonly<Partial<Record<ActionType, Source>>> = {
  anathema: { skills: ["juge"] },
  apprenticeship: { skills: ["apprentice"] },
  become_determined: { skills: ["persistent"] },
  become_genius: { skills: ["genius"] },
  boring_speech: { skills: ["motivator"] },
  ceasefire: { skills: ["diplomacy"] },
  chitchat: { skills: ["confident"] },
  comfort: { skills: ["shrink"] },
  coup: { skills: ["politician"] },
  dismantle: { skills: ["engineer"] },
  divert: { skills: ["rebel"] },
  end_ceasefire: { skills: ["diplomacy"] },
  expo_plan: { skills: ["fast_backward", "rebel", "traitor"] },
  extinguish_manually: { skills: ["fireman"] },
  fiery_speech: { skills: ["leadership"] },
  fungal_vision: { skills: ["sporacle"] },
  graft: { skills: ["botanic"] },
  interrogate: { skills: ["torturer"] },
  premonition: { skills: ["premonition"] },
  print_list: { skills: ["hunt"] },
  protect: { skills: ["bodyguard"] },
  reinforce: { skills: ["engineer"] },
  snoop: { skills: ["metaliciste"] },
  stop_watching: { skills: ["watchman"] },
  tell_joke: { skills: ["optimistic"] },
  throw_out: { skills: ["wrestler", "sturdy"] },
  u_turn: { skills: ["fast_backward"] },
  upgrade_drone: { skills: ["robotics"] },
  watch: { skills: ["watchman"] },

  become_ninja: { skills: ["ninja"] },
  become_normal: { skills: ["ninja"] },
  body_transfer: { skills: ["transfert"] },
  consume_spore: { skills: ["phagocytosis"] },
  contaminate: { skills: ["sapper"] },
  delog: { skills: ["defacer"] },
  demoralize: { skills: ["disheartening_contact"] },
  enter_nimble: { skills: ["nimble_fingers"] },
  exit_nimble: { skills: ["nimble_fingers"] },
  fungal_cuisine: { skills: ["fungus_cook"] },
  give_disease: { skills: ["bacterial_contact"] },
  green_jelly: { skills: ["electro_slime"] },
  grow_fairy_ring: { skills: ["mycellium_spirit"] },
  hide_symptoms: { skills: ["bacterial_contact"] },
  ignite: { skills: ["pyromane"] },
  mass_mouldering: { skills: ["massggedon"] },
  neron_depress: { skills: ["nerondepress"] },
  nightmare: { skills: ["nightmare"] },
  radio_piracy: { skills: ["radio_piracy"] },
  reset_skills: { skills: ["epigenetics"] },
  sabotage_door: { skills: ["doorman"] },
  sabotage_expedition: { skills: ["traitor"] },
  show_symptoms: { skills: ["bacterial_contact"] },
  trap_room: { skills: ["trapper"] },

  collect_scrap: { equipment: ["PATROL_COMMAND", "PASIPHAE_COMMAND"] },
  eject: { equipment: ["PATROL_COMMAND", "PASIPHAE_COMMAND"] },
  express_cook: { items: ["microwave"] },
  get_up: { equipment: ["BED", "SOFA"] },
  heal: { items: ["medikit"] },
  hyperfreeze: { items: ["freezer"] },
  icarus_takeoff: { equipment: ["ICARUS_COMMAND"] },
  leave_icarus: { equipment: ["ICARUS_COMMAND"] },
  renovate: { equipment: ["PATROL_INTERFACE"] },
  uninstall: { items: ["input_tube", "output_tube"], equipment: ["CAMERA"] },
  // Launching the ship is done at the Command terminal, and a landing from the patrol ship's own command.
  return_to_sol: { equipment: ["PILOT_MODULE"] },
  travel_to_eden: { equipment: ["PILOT_MODULE"] },
  land_on_planet: { equipment: ["PATROL_COMMAND", "PASIPHAE_COMMAND"] },
};

export interface WikiActionRow {
  action: ActionType;
  kind: ActionVisibility;
  mush: boolean;
  /** Rings a working Myco-alarm on the floor of the room, whatever the kind (mycoalarm.ts). */
  alarm: boolean;
  notes: readonly WikiActionNote[];
  skills: readonly (SkillId | MushSkillId)[];
  items: readonly ItemTypeId[];
  /** Item families with one page for all their members. */
  groups: readonly WikiItemGroup[];
  equipment: readonly string[];
  /** Done on a planted hydropot: the Plants page. */
  plants: boolean;
}

const typesWith = <T extends string>(table: Readonly<Partial<Record<T, readonly { action: ActionType }[]>>>, action: ActionType): T[] =>
  (Object.keys(table) as T[]).filter((type) => table[type]!.some((entry) => entry.action === action));

const GROUP_ACTIONS = { drug: DRUG_ACTIONS, alien_fruit: ALIEN_FRUIT_ACTIONS, hybrid: HYBRID_ACTIONS } as const satisfies Record<WikiItemGroup, unknown>;

/** Every action on the page, one row each, in `ACTIONS` order; the page sorts them by their translated name. */
export function wikiActionRows(): WikiActionRow[] {
  return (Object.keys(ACTIONS) as ActionType[])
    .filter((action) => WIKI_ACTIONS_LEFT_OUT[action] === undefined && WIKI_ACTION_VARIANTS[action] === undefined)
    .map((action) => {
      const def = ACTIONS[action];
      const source = WIKI_ACTION_SOURCES[action];
      const variants = (Object.keys(WIKI_ACTION_VARIANTS) as ActionType[]).filter((v) => WIKI_ACTION_VARIANTS[v] === action);
      const from = <T extends string>(table: Readonly<Partial<Record<T, readonly { action: ActionType }[]>>>) => [...new Set([action, ...variants].flatMap((a) => typesWith(table, a)))];
      return {
        action,
        kind: def.visibility,
        // The `mush` tag also marks an action only a Mush can do.
        mush: def.mushOnly || def.tags.includes("mush"),
        alarm: def.tags.includes("spore"),
        notes: (WIKI_ACTION_NOTES as Partial<Record<ActionType, readonly WikiActionNote[]>>)[action] ?? [],
        skills: source?.skills ?? [],
        items: source?.items ?? from(ITEM_ACTIONS),
        groups: from(GROUP_ACTIONS),
        equipment: source?.equipment ?? from(EQUIPMENT_ACTIONS),
        plants: PLANT_ACTIONS.some((entry) => entry.action === action),
      };
    });
}

export interface WikiVisibilityFacts {
  /** Chance that an Observant in the room reveals a covert action, 0 to 1. */
  observantChance: number;
  /** Public actions that Nimble mode leaves public. */
  nimbleExceptions: ActionType[];
}

export function wikiVisibilityFacts(config: DeepReadonly<GameConfig>): WikiVisibilityFacts {
  return {
    observantChance: config.observant.revealChance,
    nimbleExceptions: wikiActionRows()
      .map((row) => row.action)
      .filter((action) => ACTIONS[action].visibility === "public" && actionVisibility(action, { statuses: [NIMBLE] }) === "public"),
  };
}
