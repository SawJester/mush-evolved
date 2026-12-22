// Sets up i18next for the whole client. Import this once, before rendering
// (main.tsx). Components then call `useTranslation()` from react-i18next.
//
// Each locale is split into a `site.json` part (loaded at startup with shared's
// name catalog) and a `game.json` part (loaded on demand when entering a game or
// a replay via `loadGameLocale()`). Switching languages loads only the site part
// until `loadGameLocale()` has been called, and both parts once it has.

import i18n, { type BackendModule } from "i18next";
import { initReactI18next } from "react-i18next";
import type { NameCatalog } from "@mush2/shared";
import { LOCALES, type Locale, loadSavedLocale, matchLocale, pickLocale, saveLocale } from "./locale.ts";

type EnSite = typeof import("../locales/en/site.json");
type EnGame = typeof import("../locales/en/game.json");
type RawCatalog = Omit<EnSite & EnGame & NameCatalog, "skills"> & {
  skills: EnGame["skills"] & NameCatalog["skills"];
};
type PluralSuffix = "zero" | "one" | "two" | "few" | "many" | "other";
// Collapses `foo_one`/`foo_other` to `foo` once on the catalog type so `enableSelector: "optimize"`
// skips i18next's per-call `FilterKeys` pass while still allowing `t(($) => $.foo, { count })`.
type CollapsePlurals<T> = {
  [K in keyof T as K extends `${infer Base}_${PluralSuffix}` ? Base : K]: T[K] extends Record<string, unknown> ? CollapsePlurals<T[K]> : T[K];
};
type MergedCatalog = CollapsePlurals<RawCatalog>;

// Gives `t(($) => $.a.b)` autocomplete and a compile error for keys that aren't in English.
declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    enableSelector: "optimize";
    resources: { translation: MergedCatalog };
  }
}

type PartModule = { default: Record<string, unknown> };
type NamesModule = { default: NameCatalog };

const SITE_LOADERS: Record<Locale, () => Promise<PartModule>> = {
  en: () => import("../locales/en/site.json"),
  fr: () => import("../locales/fr/site.json"),
  es: () => import("../locales/es/site.json"),
};

const GAME_LOADERS: Record<Locale, () => Promise<PartModule>> = {
  en: () => import("../locales/en/game.json"),
  fr: () => import("../locales/fr/game.json"),
  es: () => import("../locales/es/game.json"),
};

/** A language's `game.json` with the rules' numbers filled into its descriptions (shared's effectText.ts). */
async function loadGamePart(locale: Locale): Promise<Record<string, unknown>> {
  const [game, { fillGameText }] = await Promise.all([GAME_LOADERS[locale](), import("./fillGameText.ts")]);
  return fillGameText(game.default, locale);
}

const NAME_LOADERS: Record<Locale, () => Promise<NamesModule>> = {
  en: () => import("@mush2/shared/src/locales/names.en.json"),
  fr: () => import("@mush2/shared/src/locales/names.fr.json"),
  es: () => import("@mush2/shared/src/locales/names.es.json"),
};

/** True once anything needing the game UI catalog (GameScreen, ReplayPage, dev kit) has requested it. */
let gameNeeded = false;
/** Locales whose `game.json` part is already merged into i18next's `translation` bundle. */
const gameLoaded = new Set<Locale>();
/** In-flight `game.json` loads, shared across concurrent callers. */
const gameLoading = new Map<Locale, Promise<void>>();

async function loadCatalog(locale: Locale, includeGame: boolean): Promise<Record<string, unknown>> {
  const [site, names, game] = await Promise.all([
    SITE_LOADERS[locale](),
    NAME_LOADERS[locale](),
    includeGame ? loadGamePart(locale) : Promise.resolve(null),
  ]);
  const merged: Record<string, unknown> = { ...site.default, ...names.default };
  if (game) {
    // Shared's `names` takes precedence over `game.json` for `skills.names`, matching `addResourceBundle(..., true, false)`.
    const gameSkills = (game["skills"] ?? {}) as Record<string, unknown>;
    Object.assign(merged, game, names.default, { skills: { ...gameSkills, ...names.default.skills } });
    gameLoaded.add(locale);
  }
  return merged;
}

/**
 * Loads the game UI catalog for the active language and marks it needed so later language switches load both parts
 * before showing the new language. Safe to call repeatedly; concurrent calls share one request.
 */
export function loadGameLocale(): Promise<void> {
  gameNeeded = true;
  const locale = matchLocale(i18n.language) ?? initialLocale;
  // Evict any other language previously loaded site-only so switching back to it fetches both parts via the backend.
  for (const other of LOCALES) {
    if (other !== locale && !gameLoaded.has(other) && i18n.hasResourceBundle(other, "translation")) {
      i18n.removeResourceBundle(other, "translation");
    }
  }
  if (gameLoaded.has(locale)) return Promise.resolve();
  let pending = gameLoading.get(locale);
  if (!pending) {
    pending = loadGamePart(locale)
      .then((game) => {
        // Deep-merge without overwriting so shared's `skills.names` keeps precedence.
        i18n.addResourceBundle(locale, "translation", game, true, false);
        gameLoaded.add(locale);
      })
      .finally(() => {
        gameLoading.delete(locale);
      });
    gameLoading.set(locale, pending);
  }
  return pending;
}

const localeBackend: BackendModule = {
  type: "backend",
  init() {},
  read(language, _namespace, callback) {
    const locale = matchLocale(language);
    if (!locale) {
      callback(null, {});
      return;
    }
    loadCatalog(locale, gameNeeded).then(
      (catalog) => callback(null, catalog),
      (err: unknown) => callback(err instanceof Error ? err : new Error(String(err)), false),
    );
  },
};

const initialLocale = pickLocale(loadSavedLocale(), typeof navigator === "undefined" ? [] : navigator.languages);

await i18n
  .use(initReactI18next)
  .use(localeBackend)
  .init({
    lng: initialLocale,
    // Every locale has full key parity (enforced by tools/tests/i18n/i18n.test.ts), so skip
    // loading English as a fallback on startup when the user is in French or Spanish.
    fallbackLng: false,
    supportedLngs: [...LOCALES],
    load: "languageOnly",
    // Re-render mounted components (e.g. CharacterPicker's SkillPopover) when `game.json` is merged in.
    react: { useSuspense: false, bindI18nStore: "added" },
    // React already escapes what it renders.
    interpolation: { escapeValue: false },
  });

// Keep the page's own language in step: CSS `text-transform: uppercase` and screen
// readers both depend on <html lang>. Fires once at startup, then on every change.
i18n.on("languageChanged", (language) => {
  document.documentElement.lang = language;
  const locale = matchLocale(language);
  if (locale) {
    saveLocale(locale);
    if (gameNeeded && !gameLoaded.has(locale)) void loadGameLocale();
  }
});
document.documentElement.lang = i18n.language;

export default i18n;
