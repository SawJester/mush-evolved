// The descriptions that state a rule hold placeholders, never typed numbers (#801): every number comes from the rules
// through shared's effectText.ts, so a balance change reaches the text in all three languages.
import { DEFAULT_CONFIG, EFFECT_TEXT_KEYS, effectTextValues, fillEffectText } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import en from "../locales/en/game.json";
import es from "../locales/es/game.json";
import fr from "../locales/fr/game.json";

const LOCALES = { en, fr, es } as const;

/** The groups that describe what something does. Names, flavour text and log lines elsewhere may hold numbers. */
const DESCRIPTIONS =
  /^(status\.desc(Other|Cycles)?|projects\.desc|research\.desc|(item|equipment|action)Descriptions|itemAttr|inspect\.fruitBuff(s|Tips)|titles\.effects|stat\.(info|satietyInfo)|comms\.rebels|resources\.sporesInfo|glory\.paths|tips)\./;

/** Numbers as words, for the ones a rule could change ("one" and its translations are mostly articles). */
const NUMBER_WORDS = {
  en: /\b(two|three|four|five|six|seven|eight|nine|ten|half|halved|twice|doubles?d?|triples?d?|quarter|third)\b/gi,
  fr: /(?<!\p{L})(deux|trois|quatre|cinq|six|sept|huit|dix|moitié|double[rs]?|doublée?s?|triple[rs]?|triplée?s?|quart|tiers)(?!\p{L})/giu,
  es: /(?<!\p{L})(dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|mitad|doble|duplica\p{L}*|triplica\p{L}*|cuarto|tercio)(?!\p{L})/giu,
} as const;

/** Numbers that are no balance value, with why. */
const LITERAL: Readonly<Record<string, readonly string[]>> = {
  // Zero, and the ends of a scale.
  "stat.info.hp": ["0"],
  "status.desc.tapeworm_disease": ["0"],
  "status.desc.hopeless": ["0"],
  "projects.desc.NERON_PROJECT_THREAD": ["0"],
  "itemAttr.shieldDesc": ["100"],
  "actionDescriptions.green_jelly": ["1"], // The soonest: the next cycle.
  // A place's name, and flavour.
  "projects.desc.CALL_OF_DIRTY": ["2"],
  "itemDescriptions.organic_scraps": ["two", "2", "dos"],
  // How the thing works rather than how strong it is: both people, both parents, the three keys and stats, even days.
  "actionDescriptions.turn_ship": ["quarter", "quart", "cuarto"],
  "actionDescriptions.set_launch_key": ["three", "trois", "tres"],
  "actionDescriptions.print_blueprint": ["deux", "dos"],
  "actionDescriptions.graft": ["deux"],
  "actionDescriptions.dtt": ["deux", "dos"],
  "actionDescriptions.stt": ["deux", "dos"],
  "actionDescriptions.stop_accommodation": ["dos"],
  "itemDescriptions.hybrid": ["two", "deux", "dos"],
  "itemDescriptions.alien_oil": ["deux"],
  "itemAttr.heavyDesc": ["deux"],
  "equipmentDescriptions.NEROX_MACHINE": ["deux", "dos"],
  "status.desc.protecting": ["deux"],
  "status.desc.accommodated": ["dos"],
  "status.descOther.accommodated": ["dos"],
  "projects.desc.RADAR_TRANS_VOID": ["two", "deux", "dos"],
  "projects.desc.THALASSO": ["three", "trois", "tres"],
  "projects.desc.NEROX": ["1"],
  "tips.doublePress.title": ["twice", "deux", "dos"],
  "tips.doublePress.body": ["twice", "deux", "dos"],
  // Research with no effect in the rules yet, so there is no value to read.
  "research.desc.TESLA_SUP2X": ["doubles", "double", "duplica"],
  "research.desc.INFINITE_WATER": ["3"],
};

const leaves = (node: object, path = ""): [string, string][] =>
  Object.entries(node).flatMap(([name, child]: [string, unknown]) =>
    typeof child === "string" ? [[path + name, child] as [string, string]] : leaves(child as object, `${path}${name}.`),
  );
const placeholders = (text: string) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!);
/** Whether shared has values for the string at a catalog key. */
const isRegistered = (key: string) => Object.keys(effectTextValues(key, DEFAULT_CONFIG)).length > 0;

/** The default config with a few balance values changed. */
const changedConfig = () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.project.bricBroc.preventChance = 0.37;
  config.heal.effect.hp = 7;
  config.drugDispenser.resetCycles = [2, 4, 6];
  return config;
};

describe.each(Object.entries(LOCALES))("effect text (%s)", (lang, locale) => {
  const strings = leaves(locale);
  const texts = new Map(strings);

  it("types no rule number by hand", () => {
    const typed = strings
      .filter(([key]) => DESCRIPTIONS.test(key) || isRegistered(key))
      .flatMap(([key, text]) => {
        const bare = text.replace(/\{\{.*?\}\}/g, "");
        const found = [...(bare.match(/\d+(?:[.,]\d+)?/g) ?? []), ...(bare.match(NUMBER_WORDS[lang as keyof typeof NUMBER_WORDS]) ?? [])];
        return found.filter((n) => !LITERAL[key]?.includes(n.toLowerCase())).map((n) => `${key}: ${n}`);
      });
    expect(typed).toEqual([]);
  });

  it("has a string for every key with values, and uses every value", () => {
    const unused = EFFECT_TEXT_KEYS.filter((key) => !/^status\.desc(Other|Cycles)\./.test(key)).flatMap((key) => {
      const text = texts.get(key);
      if (text === undefined) return [`${key}: no string`];
      return Object.keys(effectTextValues(key, DEFAULT_CONFIG))
        .filter((name) => !placeholders(text).includes(name))
        .map((name) => `${key}: ${name}`);
    });
    expect(unused).toEqual([]);
  });

  it("gives every value as a finite number", () => {
    for (const key of EFFECT_TEXT_KEYS) {
      for (const value of Object.values(effectTextValues(key, DEFAULT_CONFIG)).flat()) expect(Number.isFinite(value), key).toBe(true);
    }
  });

  it("leaves only the placeholders the callers fill", () => {
    const left = new Set(
      leaves(fillEffectText(locale, lang, DEFAULT_CONFIG))
        .filter(([key]) => DESCRIPTIONS.test(key) || isRegistered(key))
        .flatMap(([key, text]) => placeholders(text).map((name) => `${key.replace(/_(one|many|other)$/, "")} ${name}`)),
    );
    expect([...left].sort()).toMatchInlineSnapshot(`
      [
        "glory.paths.ALIEN_FRIEND points",
        "glory.paths.AMBITIOUS points",
        "glory.paths.CHUN_LIVES points",
        "glory.paths.EDEN_ALIEN_PLANT_PLUS points",
        "glory.paths.EXPLORATOR points",
        "glory.paths.FAST_FORWARD points",
        "glory.paths.HUNTER_NEMESIS points",
        "glory.paths.LOOKING_FOR_KIVANC points",
        "glory.paths.MAGELLAN_ARK points",
        "glory.paths.MUSH_FEAR points",
        "glory.paths.MUSH_SPECIALIST points",
        "glory.paths.NATURALIST points",
        "glory.paths.PILGRED_MOTHER points",
        "glory.paths.PILGRED_MOTHER_DONE points",
        "glory.paths.PLANET_FINDER points",
        "glory.paths.PLANET_SEARCHER points",
        "glory.paths.PRECIOUS_BODY points",
        "glory.paths.PRETTY_COOK points",
        "glory.paths.PSYCHOPAT points",
        "glory.paths.REBEL_CONTACT points",
        "glory.paths.ROBOTIC_GRAAL points",
        "itemAttr.blueprintNeeds ingredients",
        "itemAttr.charges count",
        "itemAttr.contaminated level",
        "itemAttr.droneName name",
        "itemAttr.droneName serial",
        "itemAttr.droneUpgrades upgrades",
        "itemAttr.drugTreats diseases",
        "itemAttr.heavyDesc mp",
        "itemAttr.jelly count",
        "itemAttr.listSize count",
        "itemAttr.owner name",
        "itemAttr.ownerDesc name",
        "itemAttr.plantOf item",
        "itemAttr.shield shield",
        "itemAttr.sickCyclesLeft count",
        "logEvent.logisticsGave target",
        "logEvent.logisticsGot name",
        "resources.sporesInfo.gain extractAp",
        "resources.sporesInfo.gain max",
        "resources.sporesInfo.gain perDay",
        "resources.sporesInfo.spend spikeAp",
        "stat.info.ap apPerConversion",
        "stat.info.ap maxAp",
        "stat.info.ap mpPerConversion",
        "stat.info.mp apPerConversion",
        "stat.info.mp mpCap",
        "stat.info.mp mpPerConversion",
        "stat.info.mp mpPerMove",
        "stat.satietyInfo.emptyFor count",
        "stat.satietyInfo.help.empty cycles",
        "stat.satietyInfo.help.empty hp",
        "stat.satietyInfo.help.where coffee",
        "stat.satietyInfo.help.where garden",
        "stat.satietyInfo.help.where refectory",
        "stat.satietyInfo.hungryAfter count",
        "stat.satietyInfo.hungryIn count",
        "status.desc.expo_plan_fast_backward action",
        "status.desc.expo_plan_fast_backward sectors",
        "status.desc.expo_plan_rebel action",
        "status.desc.expo_plan_rebel sectors",
        "status.desc.expo_plan_traitor action",
        "status.desc.expo_plan_traitor sectors",
        "status.desc.protected name",
        "status.desc.protecting name",
        "status.descCycles.energize count",
        "status.descCycles.immune count",
        "status.descCycles.perception count",
        "status.descCycles.stiff_neck_injury count",
        "status.descCycles.treat_disease count",
        "status.descOther.protected name",
        "status.descOther.protecting name",
        "tips.hurt.body room",
        "tips.noMp.body ap",
        "tips.noMp.body mp",
        "tips.where.patrolThere count",
        "tips.where.patrolThere room",
        "tips.where.there count",
        "tips.where.there room",
        "tips.where.turretThere count",
        "tips.where.turretThere room",
      ]
    `);
  });

  it("follows the config, without changing the catalog it was given", () => {
    const before = JSON.stringify(locale);
    const filled = fillEffectText(locale, lang, changedConfig());
    expect(filled.projects.desc.BRIC_BROC).toContain("37");
    expect(filled.actionDescriptions.heal).toContain("7 :hp:");
    expect(filled.drugDispenser.none).toContain({ en: "2, 4, and 6", fr: "2, 4 et 6", es: "2, 4 y 6" }[lang]);
    expect(JSON.stringify(locale)).toBe(before);
  });
});
