// What the wiki's Mush selection page shows (#980): when the Mush are chosen, how many, who can be picked, what a starting
// Mush gets, what starts on the ship and which actions are refused until then. Numbers come from the config and the rules'
// own functions; how selection works is worded in `wiki.selection.*` (wiki/src/content/i18n/), so a change to `selectMush`
// (preselection.ts) or to what waits for it must update it. Pure: no state, no RNG.

import type { ActionType } from "./actions.ts";
import { CHARACTERS, type CharacterId } from "./characters.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { mushWanted } from "./preselection.ts";
import { RESEARCH_REQUIRES, type ResearchId } from "./research.ts";
import { MUSH_SEAT_MARGIN } from "./setups.ts";
import type { GameConfig, PreselectionRules, RoomId } from "./types.ts";
import type { DeepReadonly } from "./types/config.ts";

/** The page's id in the `mechanics` section. */
export const WIKI_MUSH_SELECTION_PAGE = "mush_selection";

/** The trait whose holder can never be picked (`hasImmunityTrait`, statuses.ts). */
export const WIKI_NEVER_MUSH_TRAIT = "immunity";

/**
 * The actions refused until the Mush are chosen, in the page's order: fighting first. The ones only a Mush can do are one
 * line on the page and aren't listed here. `wikiMushSelection.test.ts` fails on a refusing action that is in neither list.
 */
export const WIKI_SELECTION_REFUSED: readonly ActionType[] = [
  "attack",
  "punch",
  "throw_out",
  "interrogate",
  "guard",
  "protect",
  "ceasefire",
  "search",
  "hide",
  "take_oxygen",
  "hack",
  "factory_reset",
  "fungal_vision",
  "print_list",
];

/** The actions that look at pre-selection but aren't in the refused list, and why. */
export const WIKI_SELECTION_LEFT_OUT: Readonly<Partial<Record<ActionType, string>>> = {
  contact_sol: "Not refused: every attempt fails until then, which the page says in its Pre-selection section.",
  research: "Refused only for the researches in `WikiSelectionFacts.researches`, which have a line of their own.",
};

/** Where an item that appears at selection can be: a random storage room, any room of the ship, or one fixed room. */
export type WikiSelectionPlace = { kind: "storage" } | { kind: "any" } | { kind: "room"; room: RoomId };

/** A row of the clean extraction table. `from` is included, `below` isn't; the last row has no `below`. */
export interface WikiCleanExtractionRow {
  from: number;
  below?: number;
  stacks: number;
}

export interface WikiSelectionFacts {
  seats: number;
  deadline: { day: number; cycle: number };
  /** From here until the deadline, a player inactive for a whole cycle is taken off the ship. */
  kickFrom: { day: number; cycle: number };
  /** How many Mush `players` or fewer get, and how many more players get. */
  few: { players: number; mush: number };
  many: { players: number; mush: number };
  /** A fixed Mush count is at most the players aboard minus this. */
  fixedMargin: number;
  neverMush: CharacterId[];
  ap: number;
  cleanExtraction: WikiCleanExtractionRow[];
  items: { type: ItemTypeId; place: WikiSelectionPlace }[];
  storageRooms: readonly RoomId[];
  oxygenFloor: number;
  /** The researches nobody can work on until then. */
  researches: ResearchId[];
  /** With fewer players than this, every human dies at selection. */
  minPlayers: number;
}

function cleanExtractionRows(config: DeepReadonly<GameConfig>): WikiCleanExtractionRow[] {
  const steps = [...config.spores.cleanExtraction].sort((a, b) => a.humansPerMush - b.humansPerMush);
  const rows = [{ from: 0, stacks: 0 }, ...steps.map((step) => ({ from: step.humansPerMush, stacks: step.stacks }))];
  return rows.map((row, i) => {
    const next = rows[i + 1];
    return next ? { ...row, below: next.from } : row;
  });
}

function selectionItems(config: DeepReadonly<GameConfig>): WikiSelectionFacts["items"] {
  return config.startItems
    .filter((item) => item.atSelection)
    .map((item) => {
      if ("room" in item) return { type: item.type, place: { kind: "room", room: item.room } };
      return { type: item.type, place: { kind: item.pool === "storage" ? "storage" : "any" } };
    });
}

/** `rules`: the standard ship's (`PRESELECTION`). */
export function wikiSelectionFacts(config: DeepReadonly<GameConfig>, rules: Readonly<PreselectionRules>): WikiSelectionFacts {
  const traits: DeepReadonly<Partial<Record<CharacterId, readonly string[]>>> = config.characterModifiers;
  const most = rules.twoMushAbove;
  return {
    seats: rules.seats,
    deadline: { ...rules.endsOn },
    kickFrom: { ...rules.inactiveKickFrom },
    few: { players: most, mush: mushWanted(rules, most) },
    many: { players: most + 1, mush: mushWanted(rules, most + 1) },
    fixedMargin: MUSH_SEAT_MARGIN,
    neverMush: CHARACTERS.map((c) => c.id).filter((id) => traits[id]?.includes(WIKI_NEVER_MUSH_TRAIT)),
    ap: config.selectionAp,
    cleanExtraction: cleanExtractionRows(config),
    items: selectionItems(config),
    storageRooms: config.snoop.rooms,
    oxygenFloor: config.ship.oxygen.preselectionFloor,
    researches: (Object.keys(RESEARCH_REQUIRES) as ResearchId[]).filter((id) => RESEARCH_REQUIRES[id]!.postSelection),
    minPlayers: rules.minPlayers,
  };
}
