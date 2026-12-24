---
name: emush-changes
description: Maintain docs/rules/changes-from-emush.md, the public list of differences between Mush Evolved and eMush (also the wiki's "Changes from eMush" page). Use when adding, editing, removing, re-rating or reviewing an entry there, when a rule change creates or removes a difference from eMush, or when asked whether a difference is worth listing.
---

# Maintain the "Changes from eMush" page

`docs/rules/changes-from-emush.md` is the only copy to edit. The wiki build makes its public page from it (`wiki/scripts/changesPage.ts`); never edit `wiki/src/content/docs/en/changes-from-emush.mdx`.

Readers are eMush veterans who want to know what will surprise them. They don't know the code or how the project is run.

## What belongs

An entry must be all of these:

- **Built and live in multiplayer.** Check the code and `docs/rules/implemented-rules.md`, including whether it is switched off: a skill in `DISABLED_MUSH_SKILLS` (`shared/src/skills.ts`) is not in the game.
- **Really different.** Check what eMush does with `npm run emush` (the `emush` skill). If both games do it, leave it out. Check each half of an entry: drop the parts that match and keep only what differs.
- **Significant.** It changes how a veteran plays or what they can deduce. Leave out small tweaks, conveniences and edge cases.

When a rule changes so that it matches eMush, or is disabled or removed, delete its entry.

## Never mention

- **Unbuilt or unreleased features**, not even as "not yet". This includes single-player mode and its bots.
- **Dev-only things**: cheats, debug tools, manual cycles, test settings.
- **The project's internals**: the owner, who decided something, dates, issue numbers, file paths, config keys, code ids.

`tools/tests/docs/changesPage.test.ts` catches some of these words, not all.

## Impact rating

| Rating | Use for |
| :--- | :--- |
| 🔴 | Meta defining changes |
| 🟠 | A big change to a skill or mechanic that could be considered a rework |
| 🟡 | A moderate change: Number tweaks, smaller skill changes |
| 🔵 | Interface and chat |

The owner has the last word on ratings and on what is significant. Don't undo a rating or put back an entry they removed; if unsure, propose it in one line.

## Writing an entry

- Give eMush's behaviour first, then ours, in plain words with the numbers a player sees. No flavour text.
- **A skill always gets its own `####` heading**, never a table row: `#### 🟠 Genius`, starting with the skill's exact English name in the game. The wiki build adds the icon and link from that name.
- For anything else, use a table row for a short difference, and a `####` heading with bullets when it needs more than about three sentences.
- Put higher ratings first within a table or section.
- A skill or disease that was only renamed gets a few words where it is first used, never a note at the top of a section.
- Links must be to headings on the page or full `https://` URLs. After renaming a heading, update **Jump to** and any link to it.
- If the change is among the biggest in the game, check "Most significant changes summarized" too.

## Check

Run `npm test -w tools -- changesPage` and `npx markdownlint-cli2`, and read the changed section once for anything on the "never mention" list.
