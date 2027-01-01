import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkCatalog, flatten, pluralCategories, usedKeys, type Catalog } from "../../src/i18n/catalog.ts";
import { findHardcodedUi, findHardcodedWire, stripComments } from "../../src/i18n/hardcoded.ts";
import { ACTIONS, CHEAT_ROOM, DEFAULT_CONFIG, EQUIPMENT_TYPES, ITEM_TYPES, LOST_PLACE_NAME, NERON_LINE_KEYS, QUIP_POOLS, examineFlavourKey, hybridParents, itemDescriptionKey } from "@mush2/shared";

const ROOT = resolve(import.meta.dirname, "../../..");
const BASELINE_FILE = resolve(import.meta.dirname, "../../src/i18n/baseline.json");
const LOCALES = ["en", "fr", "es"] as const;

// ---------------------------------------------------------------------------
// The checkers themselves, on small fixtures (so a broken checker can't pass
// quietly just because the real catalogs are still empty).
// ---------------------------------------------------------------------------

describe("checkCatalog", () => {
  const en: Catalog = {
    leave: "Leave",
    greeting: "Welcome, {{name}}",
    credits: "Art by <0>Motion Twin</0>",
    crew: { count_one: "{{count}} crew member", count_other: "{{count}} crew members" },
  };
  const es: Catalog = {
    leave: "Salir",
    greeting: "Bienvenido, {{name}}",
    credits: "Arte de <0>Motion Twin</0>",
    crew: {
      count_one: "{{count}} tripulante",
      count_many: "{{count}} de tripulantes",
      count_other: "{{count}} tripulantes",
    },
  };

  it("accepts a complete translation", () => {
    expect(checkCatalog(en, es, "es")).toEqual([]);
  });

  it("reports missing and extra keys", () => {
    expect(checkCatalog(en, { ...es, bonus: "Extra" }, "es")).toEqual(['extra key "bonus" (not in the reference catalog)']);
    const { leave: _, ...withoutLeave } = es;
    expect(checkCatalog(en, withoutLeave, "es")).toContain('missing key "leave"');
  });

  it("reports empty values", () => {
    expect(checkCatalog(en, { ...es, leave: "  " }, "es")).toContain('empty value for "leave"');
  });

  it("reports a changed or dropped placeholder", () => {
    expect(checkCatalog(en, { ...es, greeting: "Bienvenido, {{nombre}}" }, "es")).toEqual([
      '"greeting" uses [{{nombre}}] but the reference uses [{{name}}]',
    ]);
    expect(checkCatalog(en, { ...es, greeting: "Bienvenido" }, "es")).toHaveLength(1);
  });

  it("reports a changed or dropped Trans tag", () => {
    expect(checkCatalog(en, { ...es, credits: "Arte de Motion Twin" }, "es")).toHaveLength(1);
  });

  it("requires every plural form the language has (French and Spanish need 'many')", () => {
    expect(pluralCategories("en")).toEqual(new Set(["one", "other"]));
    expect(pluralCategories("fr")).toContain("many");
    expect(pluralCategories("es")).toContain("many");
    const noMany = { ...es, crew: { count_one: es.crew && "{{count}} tripulante", count_other: "{{count}} tripulantes" } } as Catalog;
    expect(checkCatalog(en, noMany, "es")).toEqual(['"crew.count" lacks the "many" plural form that es needs']);
  });

  it("reports a plural key translated as a single string, and the reverse", () => {
    expect(checkCatalog(en, { ...es, crew: { count: "{{count}} tripulantes" } }, "es")).toHaveLength(1);
    expect(checkCatalog(en, { ...es, leave: { leave_one: "Salir", leave_other: "Salir" } }, "es")).not.toEqual([]);
  });

  it("allows a plural form to leave out {{count}} as long as another form uses it", () => {
    const one = { ...es, crew: { ...(es.crew as Catalog), count_one: "un tripulante" } };
    expect(checkCatalog(en, one, "es")).toEqual([]);
  });
});

describe("checkCatalog: gendered variants (#505)", () => {
  const en: Catalog = { entered: "{{name}} came in.", crew: { count_one: "{{count}} member", count_other: "{{count}} members" } };
  const fr: Catalog = {
    entered: "{{name}} fait son entrée.",
    entered_female: "{{name}} est entrée.",
    entered_male: "{{name}} est entré.",
    crew: { count_one: "{{count}} membre", count_many: "{{count}} de membres", count_other: "{{count}} membres" },
  };

  it("lets a language add _female / _male variants that English lacks", () => {
    expect(checkCatalog(en, fr, "fr")).toEqual([]);
    expect(checkCatalog({ ...en, entered_female: "{{name}} came in." }, { ...en, entered_female: "{{name}} came in." }, "en")).toEqual([]);
  });

  it("requires a plain, gender-free key for every gendered variant", () => {
    const { entered: _, ...noPlain } = fr;
    expect(checkCatalog(en, noPlain, "fr")).toEqual([
      '"entered_female" has no plain key "entered" to fall back to (it must hold gender-free wording)',
      '"entered_male" has no plain key "entered" to fall back to (it must hold gender-free wording)',
      'missing key "entered"',
    ]);
  });

  it("checks a variant's placeholders and plural forms against the plain key", () => {
    expect(checkCatalog(en, { ...fr, entered_male: "Il est entré." }, "fr")).toEqual(['"entered_male" uses [] but the reference uses [{{name}}]']);
    const crew = { ...(fr.crew as Catalog), count_female_one: "{{count}} membre", count_female_other: "{{count}} membres" };
    expect(checkCatalog(en, { ...fr, crew }, "fr")).toEqual(['"crew.count_female" lacks the "many" plural form that fr needs']);
    expect(checkCatalog(en, { ...fr, crew: { ...crew, count_female_many: "{{count}} de membres" } }, "fr")).toEqual([]);
  });
});

describe("checkCatalog: named variants (#965)", () => {
  const en: Catalog = { dropped: "{{name}} dropped the {{item}}.", dropped_named: "{{name}} dropped {{item}}." };

  it("lets a language leave out a _named variant, or have one English lacks", () => {
    expect(checkCatalog(en, { dropped: "{{name}} a lâché : {{item}}." }, "fr")).toEqual([]);
    expect(checkCatalog({ dropped: en.dropped! }, en, "fr")).toEqual([]);
    expect(checkCatalog(en, { ...en, dropped_named_female: "{{name}} dropped {{item}}." }, "fr")).toEqual([]);
  });

  it("requires a plain key and the same placeholders", () => {
    expect(checkCatalog(en, { ...en, dropped_named: "Dropped {{item}}." }, "fr")).toHaveLength(1);
    expect(checkCatalog(en, { dropped_named: en.dropped_named! }, "fr")).toContain('missing key "dropped"');
  });
});

describe("flatten and usedKeys", () => {
  it("joins nested keys with dots", () => {
    expect(flatten({ a: { b: "x", c: { d: "y" } }, e: "z" })).toEqual({ "a.b": "x", "a.c.d": "y", e: "z" });
  });

  it("finds static keys, ignoring plural suffixes and namespaces", () => {
    const src = `t("lobby.title"); t('x'); <Trans i18nKey="credits" />; t("ui:crew.count_other"); t(dynamic)`;
    expect(usedKeys(src)).toEqual(["lobby.title", "crew.count", "credits"]);
  });

  it("finds static selector keys in t() and <Trans />, skipping dynamic ones", () => {
    const src = `
      t(($) => $.lobby.title);
      t($ => $.a.b.c, { count });
      i18n.t((s) => s.nav.home);
      t(($) => $.a["foo-bar"].c);
      t(($) => $.a['baz-qux']);
      t(
        ($) =>
          $.multi
            .line["key-name"],
        { n },
      );
      t(($) => $.crew.count_other, { count });
      t(($) => $.staff.roles[role]);
      t(($) => $.a[x].b);
      t(($) => $[x]);
      t(($) => other.a.b);
      <Trans i18nKey={($) => $.credits} components={[<a />]} />;
      <Trans
        i18nKey={$ =>
          $.nested["part-one"].text
        }
      />;
      <Trans i18nKey={($) => $.a[x]} />;
    `;
    expect(usedKeys(src)).toEqual([
      "lobby.title",
      "a.b.c",
      "nav.home",
      "a.foo-bar.c",
      "a.baz-qux",
      "multi.line.key-name",
      "crew.count",
      "credits",
      "nested.part-one.text",
    ]);
  });
});

describe("findHardcodedUi", () => {
  const ui = (src: string) => findHardcodedUi(src, { jsx: true }).map((f) => f.text);

  it("flags text between JSX tags", () => {
    expect(ui(`<h2>Inspect</h2>`)).toEqual(["Inspect"]);
    expect(ui(`<p>\n  Nothing here.\n</p>`)).toEqual(["Nothing here."]);
  });

  it("flags sentence-like strings in expressions", () => {
    expect(ui(`const label = dead ? "Dead" : "Active";`)).toEqual(['"Dead"', '"Active"']);
    expect(ui("const s = `Move to ${room}`;")).toEqual(["`Move to ${room}`"]);
    expect(ui(`<button>{ready ? "Done" : "End cycle"}</button>`)).toEqual(['"Done"', '"End cycle"']);
  });

  it("flags words in title, aria-label, placeholder and alt attributes, even lowercase", () => {
    expect(ui(`<button aria-label="close" />`)).toEqual(['"close"']);
    expect(ui("<a title={ok ? `Go to ${room}` : room} />")).toEqual(["`Go to ${room}`"]);
    expect(ui(`<input placeholder="Message everyone…" />`)).toEqual(['"Message everyone…"']);
  });

  it("ignores translated and non-text code", () => {
    expect(ui(`<h2>{t("inspect.title")}</h2>`)).toEqual([]);
    expect(ui(`<button aria-label={t("close")} title={name} alt={p.name} />`)).toEqual([]);
    expect(ui(`<div className="Panel big" id="room-1" />`)).toEqual([]);
    expect(ui(`if (e.key === "Enter" || e.key !== "Escape") {}`)).toEqual([]);
    expect(ui(`import { App } from "../../src/i18n/App.tsx"; const x = lower("keys.only");`)).toEqual([]);
    expect(ui(`console.warn("Bot chose an illegal action"); throw new Error("Unknown player");`)).toEqual([]);
  });

  it("is not fooled by generics, comparisons, arrows or comments", () => {
    expect(ui(`const [a, b] = useState<string | null>(null); const c = new Map<string, Set<string>>();`)).toEqual([]);
    expect(ui(`const hit = items.filter((i) => i.id < max && count > min);`)).toEqual([]);
    expect(ui(`const el = i > visible ? (<span />) : (<div />);`)).toEqual([]);
    expect(ui(`// <p>Hello there</p> and "Some Sentence"\n/* "Another Sentence" */ const glob = "./**/*.tsx";`)).toEqual([]);
  });

  it("honors i18n-ignore on the line or the line above, and reports line numbers", () => {
    expect(ui(`const a = "Español"; // i18n-ignore: language name`)).toEqual([]);
    expect(ui(`// i18n-ignore: language names are not translated\nconst a = "Español";`)).toEqual([]);
    expect(findHardcodedUi(`const ok = 1;\n\nconst a = "Hello world";`, { jsx: false })[0]?.line).toBe(3);
  });

  it("skips JSX-text detection in plain .ts files", () => {
    expect(findHardcodedUi(`const x = a > some && b < c;`, { jsx: false })).toEqual([]);
  });
});

describe("findHardcodedWire", () => {
  const wire = (src: string) => findHardcodedWire(src).map((f) => f.text);

  it("flags English in errors, messages, reasons, log text and returned sentences", () => {
    expect(wire(`return { ok: false, error: "Illegal action" };`)).toEqual(['"Illegal action"']);
    expect(wire(`send({ type: "error", message: "Slow down" });`)).toEqual(['"Slow down"']);
    expect(wire("return { ok: false, reason: `Limited to ${n} characters` };")).toHaveLength(1);
    expect(wire("logPublic(next, from, `${p.name} left for ${roomName(to)}.`);")).toHaveLength(1);
    expect(wire(`logPrivate(next, p.id, "You examine it.");`)).toHaveLength(1);
    expect(wire(`if (!this.game) return "No game";`)).toEqual(['"No game"']);
    expect(wire(`return { ok: false, error: "illegal_action" };`)).toEqual([]);
    expect(wire("return `the ${equipmentName(type)}`;")).toHaveLength(1);
    expect(wire(`wrench: { name: "Wrench" },`)).toEqual(['"Wrench"']);
  });

  it("ignores ids, codes, other fields and comments", () => {
    expect(wire(`return "global"; const t = { type: "error", code: "rate_limited" };`)).toEqual([]);
    expect(wire(`// error: "Not real"\nconst message = msg.text;`)).toEqual([]);
    expect(wire(`logPublic(next, from, t.key);`)).toEqual([]);
    expect(wire(`logPublic(next, from, "left", { name: p.name });`)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The repository.
// ---------------------------------------------------------------------------

function sourceFiles(dir: string, extensions: string[]): string[] {
  return (readdirSync(join(ROOT, dir), { recursive: true }) as string[])
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => extensions.some((e) => f.endsWith(e)) && !/\.test\.tsx?$|\.d\.ts$|^locales\//.test(f))
    .map((f) => `${dir}/${f}`)
    .sort();
}

const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
/** The JSON part files under `web/src/locales/<locale>/`, sorted. */
const localePartFiles = (locale: string): string[] =>
  readdirSync(join(ROOT, `web/src/locales/${locale}`))
    .filter((f) => f.endsWith(".json"))
    .sort();
const readPart = (locale: string, part: string): Catalog => JSON.parse(read(`web/src/locales/${locale}/${part}`)) as Catalog;

/** Web's split UI catalogs merged with shared's names, as web/src/i18n/index.ts does. */
const loadCatalog = (locale: string): Catalog => {
  const ui: Catalog = {};
  for (const part of localePartFiles(locale)) Object.assign(ui, readPart(locale, part));
  const names = JSON.parse(read(`shared/src/locales/names.${locale}.json`)) as Catalog & { skills: Catalog };
  return { ...ui, ...names, skills: { ...((ui["skills"] ?? {}) as Catalog), ...names.skills } };
};

describe("catalogs in web/src/locales and shared/src/locales", () => {
  const enParts = localePartFiles("en");
  const en = loadCatalog("en");

  it("every language has the same split files and no key is duplicated across parts", () => {
    expect(enParts.length).toBeGreaterThan(0);
    for (const locale of LOCALES) {
      const parts = localePartFiles(locale);
      expect(parts, `${locale} part files`).toEqual(enParts);
      const seen = new Map<string, string>();
      const dupes: string[] = [];
      for (const part of parts) {
        for (const key of Object.keys(readPart(locale, part))) {
          const prev = seen.get(key);
          if (prev) dupes.push(`${locale}: "${key}" in both ${prev} and ${part}`);
          else seen.set(key, part);
        }
      }
      expect(dupes).toEqual([]);
    }
  });

  for (const part of enParts) {
    const enPart = readPart("en", part);
    it(`en/${part} is internally consistent`, () => {
      expect(checkCatalog(enPart, enPart, "en")).toEqual([]);
    });
    for (const locale of LOCALES.filter((l) => l !== "en")) {
      it(`${locale}/${part} matches en/${part}: same keys, placeholders and plural forms`, () => {
        expect(checkCatalog(enPart, readPart(locale, part), locale)).toEqual([]);
      });
    }
  }

  it("English (merged with shared names) is internally consistent", () => {
    expect(checkCatalog(en, en, "en")).toEqual([]);
  });

  for (const locale of LOCALES.filter((l) => l !== "en")) {
    it(`${locale} (merged with shared names) matches English: same keys, placeholders and plural forms`, () => {
      expect(checkCatalog(en, loadCatalog(locale), locale)).toEqual([]);
    });
  }

  it("every key the web code asks for exists in English", () => {
    const known = new Set(Object.keys(flatten(en)).map((k) => k.replace(/_(zero|one|two|few|many|other)$/, "")));
    const unknown = sourceFiles("web/src", [".ts", ".tsx"]).flatMap((file) =>
      usedKeys(stripComments(read(file)))
        .filter((key) => !known.has(key))
        .map((key) => `${file}: ${key}`),
    );
    expect(unknown).toEqual([]);
  });

  // The card under an action button (web ActionButton) describes the action (#572); fr and es follow from the check above.
  it("every action in the registry has a description, and no description names an action that isn't there", () => {
    const types = Object.keys(ACTIONS).sort();
    const described = Object.keys((en["actionDescriptions"] ?? {}) as Catalog).sort();
    expect({ missing: types.filter((t) => !described.includes(t)), extra: described.filter((t) => !types.includes(t)) }).toEqual({ missing: [], extra: [] });
  });

  // "Zap the Blaster" can't follow an article (#965): such a line needs a `_named` wording, or a reason here why its item never has a name.
  it("every English log line with an article before an item has a _named wording without one", () => {
    const ARTICLE = /\b(?:the|an?)(?: \w+)? \{\{item\}\}/i;
    const NEVER_NAMED = new Set([
      ...["tubeInstalled", "tubeUninstalled"], // nobody owns a tube
      ...["tookFrom", "tookFromKnocked", "printedBlueprint"], // just made
      ...["expressCooked", "hyperfrozen", "hostileAte", "fireDestroyedItem"], // food, books and drugs
      ...["attackAreaMissed", "hostileAttackArea", "hostileAttackAreaMissed"], // grenades and rocket launchers
      ...["wateredPlant", "treatedPlant", "plantMatured", "plantExtraFruit"], // a named plant has its own line
      "sowedPlant", // a new plant
      "droneUpgradedUnnamed", // the drone's type, on purpose
    ]);
    // Blasters are the only weapons that can be renamed.
    const OTHER_WEAPON = /^(?:KNIFE|STUN_STICK|STUN_GUN|NATAMY_RIFLE|LIZARO_JUNGLE|OLD_FAITHFUL|ROCKET_LAUNCHER|GRENADE)_/;
    const lines = flatten(en["logEvent"] as Catalog);
    const plain = Object.keys(lines).filter((key) => !key.endsWith("_named"));
    const withArticle = plain.filter((key) => ARTICLE.test(lines[key]!) && !OTHER_WEAPON.test(key));
    expect(withArticle.filter((key) => !NEVER_NAMED.has(key) && !(`${key}_named` in lines))).toEqual([]);
    expect(Object.keys(lines).filter((key) => key.endsWith("_named") && ARTICLE.test(lines[key]!))).toEqual([]);
    expect([...NEVER_NAMED].filter((key) => !withArticle.includes(key))).toEqual([]);
  });

  // Names come only from the catalogs (#88): the derived map data has no labels and an unknown id shows as itself, so a
  // missing name would put a raw id in front of players. fr and es follow from the check above.
  it("every room, equipment and item type has a name", () => {
    const named = (group: string) => (en[group] ?? {}) as Catalog;
    const missing = (group: string, ids: string[]) => ids.filter((id) => !(id in named(group))).map((id) => `${group}.${id}`);
    const shipRooms = (JSON.parse(read("Mush/derived/ship-rooms.json")) as { id: string }[]).map((r) => r.id);
    expect([
      ...missing("rooms", [...shipRooms, CHEAT_ROOM, LOST_PLACE_NAME]),
      ...missing("equipment", Object.keys(EQUIPMENT_TYPES)),
      // A hybrid fruit is named from its two parents (items.hybridOf), not by its own key.
      ...missing("items", Object.keys(ITEM_TYPES).filter((id) => hybridParents(id) === null)),
    ]).toEqual([]);
  });

  // Inspect panel and item tooltips describe every item and equipment (#573); fr and es follow from the check above.
  it("every item and equipment type has a description, and no description is left over", () => {
    const itemKeys = [...new Set(Object.keys(ITEM_TYPES).map(itemDescriptionKey))].sort();
    const describedItems = Object.keys((en["itemDescriptions"] ?? {}) as Catalog).sort();
    expect({
      missing: itemKeys.filter((k) => !describedItems.includes(k)),
      extra: describedItems.filter((k) => !itemKeys.includes(k)),
    }).toEqual({ missing: [], extra: [] });

    const equipTypes = Object.keys(EQUIPMENT_TYPES).sort();
    const describedEquip = Object.keys((en["equipmentDescriptions"] ?? {}) as Catalog).sort();
    expect({
      missing: equipTypes.filter((t) => !describedEquip.includes(t)),
      extra: describedEquip.filter((t) => !equipTypes.includes(t)),
    }).toEqual({ missing: [], extra: [] });
  });

  // Examine shows the original game's flavour line (objects_background.json) for every item and equipment type it has one for (#574); fr and es follow from the check above.
  it("every item and equipment type the original describes has an Examine flavour line, and none is left over", () => {
    // Types the original has no flavour line for: their Examine line has none (owner, 2026-12-04).
    const noOriginal = new Set([
      ...["uncooked_ration", "cooked_ration", "alien_steak", "steroids", "pheromodem", "fruit_banana", "alien_fruit", "hybrid", "drug"],
      ...["input_tube", "output_tube", "master_blueprint", "corpse", "megaphone", "customized_blaster", "rebel_blaster", "forgotten_soul", "lockbox"],
    ].map((t) => examineFlavourKey("item", t)));
    for (const t of ["SUPERKUBE", "NEROX_MACHINE", "PLASMA_SHIELD", "PLANT_CONTROLLER", "SUPER_CALC"]) noOriginal.add(examineFlavourKey("equipment", t));
    const all = new Set([
      ...Object.keys(ITEM_TYPES).map((t) => examineFlavourKey("item", t)),
      ...Object.keys(EQUIPMENT_TYPES).map((t) => examineFlavourKey("equipment", t)),
    ]);
    const written = Object.keys(flatten((en["examineFlavour"] ?? {}) as Catalog)).sort();
    expect({
      missing: [...all].filter((k) => !noOriginal.has(k) && !written.includes(k)).sort(),
      extra: written.filter((k) => !all.has(k) || noOriginal.has(k)),
      staleExceptions: [...noOriginal].filter((k) => !all.has(k)),
    }).toEqual({ missing: [], extra: [], staleExceptions: [] });
  });

  // NERON's mood lines and quip pools (#555): the rules roll a quip index against QUIP_POOLS, so each pool must have
  // exactly that many entries; fr and es follow from the check above.
  it("every NERON mood line is written, and each quip pool has as many entries as the rules roll from", () => {
    const written = Object.keys((en["neronLines"] ?? {}) as Catalog).filter((k) => !/_(female|male)$/.test(k)).sort();
    expect({ missing: NERON_LINE_KEYS.filter((k) => !written.includes(k)), extra: written.filter((k) => !NERON_LINE_KEYS.includes(k)) }).toEqual({ missing: [], extra: [] });
    const quips = (en["neronQuips"] ?? {}) as Record<string, Catalog>;
    expect(Object.fromEntries(Object.keys(quips).map((pool) => [pool, Object.keys(quips[pool]!).length]))).toEqual(QUIP_POOLS);
  });

  // Private glory gain lines and the endgame breakdown name every glory cause (#549); fr and es follow from the check above.
  it("every glory cause has a name, and no cause name is left over", () => {
    const causes = Object.keys(DEFAULT_CONFIG.glory).sort();
    const named = Object.keys(((en["glory"] as Catalog | undefined)?.["causes"] ?? {}) as Catalog).sort();
    expect({
      missing: causes.filter((c) => !named.includes(c)),
      extra: named.filter((c) => !causes.includes(c)),
    }).toEqual({ missing: [], extra: [] });
  });
});

// A ratchet: files may not gain hardcoded text, and when they lose some the
// baseline must drop with them, so cleanups stay cleaned up. After translating
// strings (or deliberately adding one), run:
//   UPDATE_I18N_BASELINE=1 npm test -w tools -- i18n
type Baseline = { ui: Record<string, number>; wire: Record<string, number> };

describe("hardcoded English text", () => {
  const ui = Object.fromEntries(
    sourceFiles("web/src", [".ts", ".tsx"])
      // The ship map editor is a dev-only tool (never in a production build), in English only.
      // So is the mush2 design kit page, whose sample text never ships.
      .filter((file) => !file.startsWith("web/src/editor/") && !file.startsWith("web/src/designKit/"))
      .map((file) => [file, findHardcodedUi(read(file), { jsx: file.endsWith(".tsx") })]),
  );
  const wire = Object.fromEntries(
    [...sourceFiles("shared/src", [".ts"]), ...sourceFiles("server/src", [".ts"])]
      // Crew names are proper nouns.
      .filter((file) => !file.endsWith("/characters.ts"))
      .map((file) => [file, findHardcodedWire(read(file))]),
  );
  const counts = (found: typeof ui) =>
    Object.fromEntries(Object.entries(found).flatMap(([file, hits]) => (hits.length ? [[file, hits.length]] : [])));
  const current: Baseline = { ui: counts(ui), wire: counts(wire) };

  if (process.env.UPDATE_I18N_BASELINE) {
    writeFileSync(BASELINE_FILE, JSON.stringify(current, null, 2) + "\n");
  }
  const baseline = JSON.parse(readFileSync(BASELINE_FILE, "utf8")) as Baseline;

  function ratchet(kind: keyof Baseline, found: typeof ui) {
    const grew: string[] = [];
    const shrank: string[] = [];
    for (const file of new Set([...Object.keys(found), ...Object.keys(baseline[kind])])) {
      const now = found[file]?.length ?? 0;
      const was = baseline[kind][file] ?? 0;
      if (now > was) {
        grew.push(`${file}: ${was} -> ${now}\n${found[file]!.map((f) => `    line ${f.line}: ${f.text}`).join("\n")}`);
      } else if (now < was) {
        shrank.push(`${file}: ${was} -> ${now}`);
      }
    }
    return { grew, shrank };
  }

  it("client code does not gain hardcoded text (use t() and add the key to every locale)", () => {
    const { grew } = ratchet("ui", ui);
    expect(grew, "New hardcoded text. Translate it, or add `i18n-ignore` if it should not be translated.").toEqual([]);
  });

  it("shared and server code do not gain English sentences (send structured events or error codes)", () => {
    const { grew } = ratchet("wire", wire);
    expect(grew, "New English text in rules or server code. Emit a key and params instead.").toEqual([]);
  });

  it("the baseline is current (lower it after removing hardcoded text)", () => {
    const shrank = [...ratchet("ui", ui).shrank, ...ratchet("wire", wire).shrank];
    expect(shrank, "Progress! Run: UPDATE_I18N_BASELINE=1 npm test -w tools -- i18n").toEqual([]);
  });
});
