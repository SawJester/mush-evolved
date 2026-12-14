# Character guides

A file at `<lang>/<character id>.md` (for example `en/jinsu.md`) adds a character's guide to their page. A language
with no file for a character shows the English file, if there is one. Ids are those of `CHARACTERS` in
`shared/src/characters.ts`.

- Optional frontmatter `skills:` maps a skill id (as in the skill's wiki URL, e.g. `space_tactics`) to a line of
  text, shown under that skill in the page's Skills list.
- The body's `##` headings become sections of the page, above the Skills.
