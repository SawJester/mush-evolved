// What an action comes from (`wikiActionRows` in `shared`), as links inside a sentence that NpcText.astro draws.
import { wikiEquipmentUrl, wikiItemUrl, wikiPlantsUrl, wikiUrl, type WikiActionRow } from "@mush2/shared";
import { equipmentName, itemName, itemPageTitle, npcLink } from "./game.ts";

/** Links to the equipment, items, item families and plants an action is done with. */
export function actionSources(lang: string, row: WikiActionRow, t: (key: string) => string): string[] {
  const equipment = row.equipment.map((type) => npcLink(wikiEquipmentUrl(lang, type), equipmentName(lang, type)));
  const items = row.items.map((type) => npcLink(wikiItemUrl(lang, type), itemName(lang, type)));
  const groups = row.groups.map((id) => npcLink(wikiUrl(lang, "items", id), itemPageTitle(lang, id, t)));
  const plants = row.plants ? [npcLink(wikiPlantsUrl(lang), t("wiki.plants"))] : [];
  return [...equipment, ...items, ...groups, ...plants];
}
