// The words of the planet sector pages (#892): names, links and one sentence per event and per effect, with every number
// from `wikiSectorFacts` and `wikiExpeditionFacts`. The sentences are drawn by NpcText.astro (`[[href|label]]` links and
// `:token:` icons) and live in `wiki.sector.*`; what an event does is hand-worded there, so a change to `resolve` in
// shared/src/expeditions.ts must update them.
import {
  DEFAULT_CONFIG,
  isMushSkill,
  wikiExpeditionFacts,
  wikiItemUrl,
  wikiLanguage,
  wikiSectorsUrl,
  wikiSectorUrl,
  wikiUrl,
  type CreatureLoot,
  type ItemTypeId,
  type PlanetTag,
  type SkillId,
  type WikiSectorEffect,
  type WikiSectorEvent,
} from "@mush2/shared";
import { diseaseName, factorText, gameText, itemName, npcLink, percent, skillName } from "./game.ts";

export const expedition = wikiExpeditionFacts(DEFAULT_CONFIG);

export const sectorName = (lang: string, tag: PlanetTag): string => gameText(lang, `astro.tags.${tag}`) ?? tag;
export const sectorDescription = (lang: string, tag: PlanetTag): string | undefined => gameText(lang, `astro.tagDescriptions.${tag}`);
export const projectName = (lang: string, id: string): string => gameText(lang, `projects.names.${id}`) ?? id;

/** A creature's name with a capital: the game writes the Wreck's in the middle of a sentence. */
export function creatureName(lang: string, id: string): string {
  const name = gameText(lang, `expedition.creatures.${id}`) ?? id;
  return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
}

/** `translate` is the page's `Astro.locals.t`; a missing string fails the build instead of showing its key. */
export function sectorWords(lang: string, translate: (key: never, values?: never) => unknown) {
  const t = (key: string, values: Record<string, unknown> = {}): string => {
    const full = `wiki.sector.${key}`;
    const text = translate(full as never, { ...values, interpolation: { escapeValue: false } } as never) as string;
    if (!text || text === full) throw new Error(`No wiki string: ${full}`);
    return text;
  };
  const and = (names: readonly string[]) => new Intl.ListFormat(wikiLanguage(lang)).format(names);
  const or = (names: readonly string[]) => new Intl.ListFormat(wikiLanguage(lang), { type: "disjunction" }).format(names);
  const range = ([min, max]: readonly [number, number]) => (min === max ? String(min) : `${min}–${max}`);
  const item = (type: ItemTypeId) => npcLink(wikiItemUrl(lang, type), itemName(lang, type));
  // Mush skills have no page.
  const skill = (id: SkillId | "traitor") => (isMushSkill(id) ? skillName(lang, id) : npcLink(wikiUrl(lang, "skills", id), skillName(lang, id)));
  const sector = (tag: PlanetTag) => npcLink(wikiSectorUrl(lang, tag), sectorName(lang, tag));
  const disease = (id: string) => npcLink(wikiUrl(lang, "diseases", id), diseaseName(lang, id));
  /** A link to a part of the overview page. */
  const overview = (anchor: string, label: string) => npcLink(`${wikiSectorsUrl(lang)}#${anchor}`, label);
  const artifacts = overview("artifacts", t("artifacts"));
  const fights = overview("fights", t("fightLink"));

  const loot = ({ provision, artifact, starmap }: CreatureLoot): string =>
    and([
      ...(provision ? [`${provision} × ${item(expedition.loot.provision)}`] : []),
      ...(artifact ? [`${artifact} × ${overview("artifacts", t("oneArtifact"))}`] : []),
      ...(starmap ? [`${starmap} × ${item(expedition.loot.starmap)}`] : []),
    ]);
  const strength = (values: readonly number[]) => or(values.map(String));

  /** What an event does. */
  const does = ({ kind, amount, creature }: Pick<WikiSectorEvent, "kind" | "amount" | "creature">): string => {
    const foe = creature === undefined ? undefined : (DEFAULT_CONFIG.expedition.creatures as Record<string, { strength: readonly number[]; loot: CreatureLoot }>)[creature];
    const items: Partial<Record<typeof kind, string>> = {
      harvest: npcLink(wikiUrl(lang, "items", "alien_fruit"), translate("wiki.group.alien_fruit" as never) as string),
      provision: item(expedition.loot.provision),
      starmap: item(expedition.loot.starmap),
    };
    return t(`does.${kind}`, {
      amount: amount ?? 1,
      hp: expedition.damage.fatigue,
      range: kind === "catastrophe" ? range(expedition.damage.catastrophe) : range(expedition.damage.accident),
      item: items[kind],
      list: kind === "disease" ? overview("diseases", t("diseases")) : artifacts,
      percent: percent(lang, expedition.mushTrapChance),
      sector: sector("LOST"),
      sectors: or(expedition.newSectorTags.map(sector)),
      ...(foe && { creature: creatureName(lang, creature!), strength: strength(foe.strength), loot: loot(foe.loot), link: fights }),
    });
  };

  const who = ({ items, skills }: { items: readonly ItemTypeId[]; skills: readonly SkillId[] }) => or([...items.map(item), ...skills.map(skill)]);
  const effect = (e: WikiSectorEffect): string =>
    t(`effect.${e.id}`, {
      who: who(e),
      item: item(expedition.loot.provision),
      ...(e.value !== undefined && { value: e.value, factor: factorText(lang, e.value), percent: percent(lang, e.value) }),
    });

  return { t, and, or, item, skill, sector, disease, loot, strength, does, who, effect, fights };
}
