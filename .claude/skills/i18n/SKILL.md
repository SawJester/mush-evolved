---
name: i18n
description: Keep the game translatable (en/fr/es). Use when a change adds or edits player-visible text (UI, wiki pages, log lines, errors, names, bot chat, moderation), adds a language, or when asked to translate or check i18n.
---

# Internationalization

The UI language is a **per-player, client-side choice** (`web/src/i18n/`), independent of which ship the player joins. The server never knows it. The tests in `tools/src/i18n/` enforce the mechanical rules; this skill covers the judgment they can't.

## Rules

1. **No player-facing English in code.** In the client, use `const { t } = useTranslation()` and the typed selector form `t(($) => $.area.key)` (or `<Trans i18nKey={($) => $.area.key} />`). When indexing by a typed key, use `t(($) => $.group[typedKey])`; only for genuinely dynamic keys (such as server error codes or runtime-assembled keys) use the `dynamicKey(...)` escape hatch from `web/src/i18n/dynamicKey.ts`. Add the key to `web/src/locales/en/site.json` (for lobby, account, games list, sanctions, staff, or shared site chrome) or `web/src/locales/en/game.json` (for in-game and replay text) first, then the matching `fr/` and `es/` file in the same change. Keys are typed from both English files, so a typo fails typecheck, and `tools/tests/i18n/i18n.test.ts` checks per-file parity across all three languages. Room, equipment, item and skill names (`rooms.*`, `equipment.*`, `items.*`, `skills.names.*`) are the exception: they live in `shared/src/locales/names.{en,fr,es}.json`, so the server's bot prompts use the same names, and web merges them in.
2. **Whole sentences, never fragments.** One key per sentence with `{{placeholders}}` (`"Move to {{room}}"`). Never concatenate translated pieces, build a sentence from parts, or add "s" for plurals; word order and plural rules differ between languages.
3. **Plurals** use i18next suffixes and a `count` argument: `crew_one` / `crew_other` in English, plus `crew_many` in French and Spanish (the tests check this).
4. **Rules and server code emit ids and params, not sentences.** `shared` and `server` must not add new English text: use a structured log event, an error code, or an id the client turns into text. Existing English there is recorded debt in `tools/src/i18n/baseline.json`; don't add to it. Log-event params are data a player sees, so run the `leak-check` skill on them.
5. **Don't translate:** character names, language names (each is written in its own language), player chat, player names, "iTrackie" and "Mush". Put `i18n-ignore` in a comment on a line that must stay English, with the reason.
6. **Game terms:** be consistent (one translation per term across the catalog). The original game's French wording is in `Mush/data/DataExt.ods` (see `docs/assets/mush-assets.md`); prefer it over inventing. Spanish has no source there, so ask the user about new game terms rather than guessing. The Icarus is "Ícaro" in Spanish.
   - **English spelling:** use "s", not "z", in words that can take either ("optimise", "realise", "analyse", "organisation"). Words only ever spelled with "z" ("size", "seize") keep it. Some older strings still have "z"; don\'t copy them.
7. **Layout:** French and Spanish run about 20-30% longer. Don't use fixed widths or `white-space: nowrap` on text that is translated, and keep it working at 360px.
8. **Formatting:** numbers and dates go through `Intl` with the current language, not hand-built strings.
9. **Bots and moderation:** bot chat and prompts follow the ship's language, not the UI language. The chat word list is English-only and `\b` ignores accented letters (a known gap, `moderation.test.ts`); extend it per language rather than working around it.
10. **Gendered log lines** (#505): `logEvent.<key>_female` / `_male` are tried before `logEvent.<key>`, by the actor's (`name`) gender from `CHARACTERS` (`web/src/i18n/logContext.ts`). The plain key must hold gender-free wording (French rephrases, "fait son entrée", not "entré·e"), since it's what a neutral character, a masked "someone" and a missing variant get. A line that agrees with the target goes in `TARGET_AGREEMENT_KEYS`; one that agrees with both is rewritten. Variants are per language (English rarely needs them); the tests require the plain key.
11. **Named things** (#965): "Zap the Blaster" can't follow an article. A log line with "the {{item}}" or "a {{item}}" whose item can have a name also gets a `<key>_named` wording without the article (per language, like the gendered variants; `tools/tests/i18n` checks English).
12. **Put the subject first** (owner, 2026-12-31). In wiki and other player-visible prose, a sentence or list line opens with the thing it is about, never "This item appears in a storage room: {{item}}" with the name left to the end. Where an article or gender agreement makes that hard in fr/es, start with the bolded name and a colon: "**{{item}}**: one appears in a random storage room." Put links on the words of the sentence ("The first [rebel base] calls."), not after it.

## Workflow

1. Add the keys (en, then fr, es) and use `t()`.
2. While iterating, run only `npm test -w tools -- i18n`; run `npm test -w web` once at the end.
3. If the hardcoded-text baseline **shrank**, that's progress: `UPDATE_I18N_BASELINE=1 npm test -w tools -- i18n`. If it **grew**, translate the text or mark it `i18n-ignore`; never regenerate the baseline to make a failing test pass.
4. `npm run typecheck`.
5. If `agy` is available (use the `gemini` skill), ask it to review the new fr/es strings for wording and consistency with the existing catalog, and apply the fixes you agree with.
6. Tell the user that the French and Spanish strings are drafts that need a native speaker's review, and list any new game terms you had to choose.

What is still untranslated is whatever `tools/src/i18n/baseline.json` lists; `docs/process/testing.md` section 7 says what is and isn't covered.
