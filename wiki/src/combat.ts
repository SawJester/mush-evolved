// The words of the Combat page (#953): names, links and sentences, with every number from `wikiCombat.ts` in `shared`.
// The sentences are drawn by NpcText.astro (`[[href|label]]` links and `:token:` icons) and live in `wiki.combat.*`; the
// header of `wikiCombat.ts` lists the rules files whose changes must update them.
import {
  DEFAULT_CONFIG,
  WIKI_ACTION_VISIBILITY_PAGE,
  WIKI_COMBAT_PAGE,
  WIKI_FIGHT_SKILLS,
  WIKI_MUSH_SELECTION_PAGE,
  wikiCombatNumbers,
  wikiDiseasesUrl,
  wikiGuardingHostiles,
  wikiItemUrl,
  wikiLanguage,
  wikiMechanicsIncidents,
  wikiNpcsUrl,
  wikiPacifists,
  wikiUrl,
  wikiWeaponRows,
  type IncidentId,
  type ItemTypeId,
  type WikiWeaponRow,
} from "@mush2/shared";
import {
  actionName,
  character,
  diseaseName,
  factorText,
  incidentName,
  itemName,
  mushSkills,
  npcLink,
  npcName,
  percent,
  priceText,
  skillLink,
  traitName,
} from "./game.ts";
import { mechanicsLink } from "./mechanics.ts";
import { wikiStrings, type Translate } from "./wikiStrings.ts";

export interface WeaponWords {
  name: string;
  /** How it is used, under its name. */
  notes: string[];
  damage: string;
  /** Against a Mush, when it differs. */
  mushDamage?: string;
  chance: string;
  charges: string;
}

const rangeText = (range: readonly [number, number]): string => (range[0] === range[1] ? String(range[0]) : `${range[0]}–${range[1]}`);

/** Every value of a record through `format`. */
function formatted<T>(values: Readonly<Record<string, T>>, format: (value: T) => string): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, format(value)]));
}

export function combatWords(lang: string, translate: Translate) {
  const plain = wikiStrings(translate);
  const { ranges, prices, chances, factors, amounts } = wikiCombatNumbers(DEFAULT_CONFIG);
  const weapons = wikiWeaponRows(DEFAULT_CONFIG);

  const list = (names: readonly string[]) => new Intl.ListFormat(wikiLanguage(lang)).format(names);
  const either = (names: readonly string[]) => new Intl.ListFormat(wikiLanguage(lang), { type: "disjunction" }).format(names);
  const item = (type: ItemTypeId) => npcLink(wikiItemUrl(lang, type), itemName(lang, type));
  const incident = (id: IncidentId) => npcLink(wikiUrl(lang, "incidents", id), incidentName(lang, id));
  const weaponsWhere = (match: (weapon: WikiWeaponRow) => boolean) => list(weapons.filter(match).map((weapon) => item(weapon.type)));

  const words = {
    ...amounts,
    ...formatted(ranges, rangeText),
    ...formatted(prices, (ap) => priceText({ ap, mp: 0 })),
    ...formatted(chances, (chance) => percent(lang, chance)),
    ...formatted(factors, (factor) => factorText(lang, factor)),
    coldBloodAp: prices.coldBloodAp,
    punch: actionName(lang, "punch"),
    attack: actionName(lang, "attack"),
    guard: actionName(lang, "guard"),
    stopGuarding: actionName(lang, "stop_guarding"),
    protect: actionName(lang, "protect"),
    ceasefire: actionName(lang, "ceasefire"),
    throwOut: actionName(lang, "throw_out"),
    determination: actionName(lang, "become_determined"),
    ninja: actionName(lang, "become_ninja"),
    visibility: mechanicsLink(lang, WIKI_ACTION_VISIBILITY_PAGE, plain),
    selection: mechanicsLink(lang, WIKI_MUSH_SELECTION_PAGE, plain),
    injuries: npcLink(wikiDiseasesUrl(lang, "injury"), plain("wiki.injuries").toLocaleLowerCase(lang)),
    nose: npcLink(wikiUrl(lang, "diseases", "broken_nose_injury"), diseaseName(lang, "broken_nose_injury")),
    optional: weaponsWhere((weapon) => weapon.chargeOptional),
    mushWeapons: weaponsWhere((weapon) => weapon.mushDamage !== undefined),
    lens: item("ncc_lens"),
    helmet: item("sniper_helmet"),
    armor: item("plastenite_armor"),
    customBlaster: item("customized_blaster"),
    rebelBlaster: item("rebel_blaster"),
    toughSkill: skillLink(lang, "tough"),
    sturdySkill: skillLink(lang, "sturdy"),
    escapeSkill: skillLink(lang, "escape"),
    bodyguardSkill: skillLink(lang, "bodyguard"),
    diplomacySkill: skillLink(lang, "diplomacy"),
    throwSkills: either(["wrestler", "sturdy"].map((id) => skillLink(lang, id))),
    guards: list(wikiGuardingHostiles(DEFAULT_CONFIG).map((kind) => npcLink(wikiUrl(lang, "npcs", kind), npcName(lang, kind)))),
    npcs: npcLink(wikiNpcsUrl(lang), plain("wiki.npcs")),
    protectionLink: npcLink("#protection", plain("wiki.combat.protection")),
  };
  const t = (key: string) => plain(`wiki.combat.${key}`, words);

  const chargesText = (weapon: WikiWeaponRow): string => {
    if (weapon.consumed) return t("oneUse");
    return weapon.charges === undefined ? t("noCharges") : String(weapon.charges);
  };
  const weaponWords = (weapon: WikiWeaponRow): WeaponWords => ({
    name: item(weapon.type),
    notes: [t(`kind.${weapon.kind}`), ...(weapon.hurtsBystanders ? [t("bystanders")] : [])],
    damage: rangeText(weapon.damage),
    ...(weapon.mushDamage && { mushDamage: plain("wiki.combat.mushDamage", { range: rangeText(weapon.mushDamage) }) }),
    chance: percent(lang, weapon.accuracy),
    charges: chargesText(weapon),
  });

  const skillRow = (id: (typeof WIKI_FIGHT_SKILLS)[number]) => {
    const isMushSkill = (mushSkills as readonly string[]).includes(id);
    const name = isMushSkill ? `${skillLink(lang, id)} ${plain("wiki.visibility.mushOnly")}` : skillLink(lang, id);
    return { name, value: t(`skill.${id}`) };
  };
  const pacifists = wikiPacifists(DEFAULT_CONFIG).map((id) => npcLink(wikiUrl(lang, "characters", id), character(id)!.name));
  const pacifistName = plain("wiki.combat.pacifistTrait", { trait: traitName(lang, "pacifist"), names: list(pacifists) });

  return {
    t,
    intro: [t("intro")],
    attacking: ["punchLine", "attackLine", "streak", "seen", "preselection"].map(t),
    weapons: weapons.map(weaponWords),
    weaponRules: ["chargeUse", "recharge", "shootPoints", "aim", "againstMush"].map(t),
    criticals: ["criticalWhat", "criticalPunch"].map(t),
    protection: ["armor", "tough", "floor", "ignored"].map(t),
    skills: [...WIKI_FIGHT_SKILLS.map(skillRow), { name: pacifistName, value: t("skill.pacifist") }],
    holding: ["guardLine", "guardPast", "guardEnd", "protectLine", "ceasefireLine", "throwLine"].map(t),
    hostiles: t("hostilesLine"),
    dying: t("dyingLine"),
    incidents: wikiMechanicsIncidents(WIKI_COMBAT_PAGE).map(incident),
  };
}
