# Hand-written prose for generated pages

A file at `<lang>/<section>/<id>.md` (for example `en/characters/andie.md` or `fr/skills/pilot.md`) is shown under
the generated facts on that page. A language with no file for a page shows the English file, if there is one.
Ids and sections are those of `wikiUrl` in `shared/src/wiki.ts`. No frontmatter is needed; optional frontmatter: `intro:` is shown at the top of the page, above the generated facts, `profession:` replaces the game's profession text in the Personal box only (the card above keeps the game's), and `age:` (a number) goes in the Personal box at the side, with the profession and favourite song from the game's strings. The body is shown as a Resume section in the main column.

Facts and numbers belong to the generated part, not here: they come from `shared/` at build time.
