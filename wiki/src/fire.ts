// The words of the fire incident page's own sections (#952): finding a fire, putting it out, avoiding its damage and what
// starts one. Numbers come from `wikiFireNumbers`; the sentences are in `wiki.fire.*`, drawn by NpcText.astro. What a fire
// does if nobody responds is the page's shared part (incidents.ts), so it isn't repeated here.
import { DEFAULT_CONFIG, wikiEquipmentUrl, wikiFireNumbers, wikiItemUrl, wikiLanguage, wikiRoomUrl, wikiUrl } from "@mush2/shared";
import {
  actionName,
  diseaseName,
  equipmentName,
  gameText,
  itemName,
  npcLink,
  npcName,
  percent,
  priceText,
  roomName,
  skillLink,
} from "./game.ts";
import { projectName } from "./sectors.ts";
import { wikiStrings, type Translate } from "./wikiStrings.ts";

export function fireWords(lang: string, translate: Translate) {
  const plain = wikiStrings(translate);
  const numbers = wikiFireNumbers(DEFAULT_CONFIG);
  const price = (ap: number) => priceText({ ap, mp: 0 });

  const words = {
    report: actionName(lang, "report_fire"),
    reportCost: price(numbers.reportAp),
    sensor: projectName(lang, "FIRE_SENSOR"),
    extinguish: actionName(lang, "extinguish"),
    manual: actionName(lang, "extinguish_manually"),
    extinguisher: npcLink(wikiItemUrl(lang, "extinguisher"), itemName(lang, "extinguisher")),
    factor: new Intl.NumberFormat(wikiLanguage(lang)).format(numbers.failureFactor),
    drone: npcLink(wikiUrl(lang, "npcs", "support_drone"), npcName(lang, "support_drone")),
    upgrade: gameText(lang, "drones.upgrades.firefighter"),
    sprinklers: projectName(lang, "AUTO_WATERING"),
    sprinklersChance: percent(lang, numbers.sprinklersChance),
    garden: npcLink(wikiRoomUrl(lang, numbers.gardenRoom), roomName(lang, numbers.gardenRoom)),
    center: npcLink(wikiEquipmentUrl(lang, "PLANT_CONTROLLER"), equipmentName(lang, "PLANT_CONTROLLER")),
    shell: npcLink(wikiItemUrl(lang, "insectoid_shell"), itemName(lang, "insectoid_shell")),
    ignite: actionName(lang, "ignite"),
    igniteCost: price(numbers.igniteAp),
    compelledCost: price(numbers.compelledAp),
    pyromaniac: skillLink(lang, "pyromane"),
    pyromania: npcLink(wikiUrl(lang, "diseases", "pyromania_disorder"), diseaseName(lang, "pyromania_disorder")),
  };
  const t = (key: string) => plain(`wiki.fire.${key}`, words);
  const section = (id: string, keys: readonly string[]) => ({ id, heading: t(id), lines: keys.map(t) });

  return {
    t,
    find: section("find", ["findReport", "findSensor"]),
    putOut: section("putOut", ["outExtinguisher", "outManual", "outStreak", "outSeen", "outDrone", "outSprinklers"]),
    avoid: section("avoid", ["avoidLeave", "avoidPlants"]),
    starts: section("starts", ["startsIncident", "startsSpread", "startsShell", "startsIgnite", "startsPyromania"]),
  };
}
