# Hand-written prose for generated pages

A file at `<lang>/<section>/<id>.md` (for example `en/characters/andie.md` or `fr/skills/pilot.md`) is shown under
the generated facts on that page. A language with no file for a page shows the English file, if there is one.
Ids and sections are those of `wikiUrl` in `shared/src/wiki.ts`. No frontmatter is needed.

Facts and numbers belong to the generated part, not here: they come from `shared/` at build time.
