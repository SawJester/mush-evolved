// Display names for rooms, equipment, items and skills, in each ship language. The catalogs live here, not in web, so
// the server can use the names players see (a model bot's prompt says "Medlab", not SICK_BAY) and web merges them
// into its i18next catalogs (web/src/i18n/index.ts), so there is one copy. Pure lookups: an unknown id names itself.

import { BLUEPRINTS } from "./blueprints.ts";
import { characterGivenName } from "./characters.ts";
import { ALIEN_FRUIT_ITEMS, DRUG_ITEMS, hybridParents } from "./itemIds.ts";
import { isLostPlace, isSpacePlace } from "./patrol.ts";
import en from "./locales/names.en.json";
import es from "./locales/names.es.json";
import fr from "./locales/names.fr.json";
import type { LobbyLanguage } from "./lobby.ts";
import type { ItemView } from "./types.ts";

export type NameCatalog = typeof en;

/** By language. Web merges each into its translation catalog: keys `rooms.*`, `equipment.*`, `items.*`, `skills.names.*`. */
export const NAME_CATALOGS: Record<LobbyLanguage, NameCatalog> = { en, fr, es };

type Group = "rooms" | "equipment" | "items";
const lookup = (language: LobbyLanguage, group: Group, id: string): string =>
  (NAME_CATALOGS[language][group] as Record<string, string | undefined>)[id] ?? id;

/** The name every lost member's place (`lostPlace`) goes by. */
export const LOST_PLACE_NAME = "LOST";
export const SPACE_PLACE_NAME = "SPACE";
/** The `rooms` name key for a room id: a lost or space place (one per player) shares one name. */
export const placeNameKey = (id: string): string => (isLostPlace(id) ? LOST_PLACE_NAME : isSpacePlace(id) ? SPACE_PLACE_NAME : id);
export const roomName = (language: LobbyLanguage, id: string): string => lookup(language, "rooms", placeNameKey(id));
export const equipmentName = (language: LobbyLanguage, type: string): string => lookup(language, "equipment", type);
export const skillName = (language: LobbyLanguage, id: string): string =>
  (NAME_CATALOGS[language].skills.names as Record<string, string | undefined>)[id] ?? id;

/** An item as a view has it: a blueprint is named for what it builds, a skill book for its skill, a lockbox for its capsules. */
export function itemName(language: LobbyLanguage, item: Pick<ItemView, "type" | "builds" | "teaches" | "holds" | "ownerCharacter">): string {
  const items = NAME_CATALOGS[language].items;
  if (item.ownerCharacter !== undefined) return items.itrackieOf.replace("{{name}}", characterGivenName(item.ownerCharacter));
  if (item.teaches !== undefined) return items.bookOf.replace("{{skill}}", skillName(language, item.teaches));
  if (item.holds !== undefined) return items.lockboxOf.replace("{{capsule}}", lookup(language, "items", item.holds));
  if (item.builds !== undefined) {
    const makes = BLUEPRINTS[item.builds]?.makes;
    const thing = makes && "item" in makes ? lookup(language, "items", makes.item) : equipmentName(language, makes ? makes.equipment : item.builds);
    return items.blueprintOf.replace("{{thing}}", thing);
  }
  return lookup(language, "items", item.type);
}

const DRUG_SET: ReadonlySet<string> = new Set(DRUG_ITEMS);
const ALIEN_FRUIT_SET: ReadonlySet<string> = new Set(ALIEN_FRUIT_ITEMS);

/** The `itemDescriptions` key for an item type: drugs, alien fruits and graft hybrids each share one line (their effects are rolled per ship), everything else uses its own id (#573). */
export function itemDescriptionKey(type: string): string {
  if (DRUG_SET.has(type)) return "drug";
  if (ALIEN_FRUIT_SET.has(type)) return "alien_fruit";
  if (hybridParents(type) !== null) return "hybrid";
  return type;
}

/** Examine's flavour line for an item or equipment type (#574), as a path under `examineFlavour` in the client catalogs: it depends only on the type, never on hidden state. */
export function examineFlavourKey(kind: "item" | "equipment", type: string): string {
  return kind === "item" ? `items.${itemDescriptionKey(type)}` : `equipment.${type}`;
}
