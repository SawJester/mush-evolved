# Code map: wiki

The wiki (#678, epic #54): a static Astro Starlight site in the `wiki` workspace (`@mush2/wiki`), built into `web/dist/wiki/` after the web client, so the game's Worker serves it as static assets under `/wiki/`. Facts will be generated from `shared/` at build time (#679, #680); prose is hand-written Markdown.

- `astro.config.mjs`: `base: "/wiki"`, `trailingSlash: "always"`, output to `../web/dist/wiki`, `/wiki/` redirects to `/wiki/en/`. Locales en (default), fr, es, every one prefixed; a page missing in fr or es is served at its own URL with the English text and Starlight's "not translated" notice. No `sidebar` setting: Starlight builds it from the page folders. Search is Starlight's Pagefind index, built with the site.
- `src/content/docs/<lang>/`: the pages. A section's pages go in the folder named after it (`WIKI_SECTIONS` in `shared/src/wiki.ts`: `characters`, `skills`, `items`, `equipment`), one per game ID, so `wikiUrl` finds them.
- `src/content/i18n/<lang>.json`: the wiki's own UI strings beside Starlight's built-in ones (empty so far).
- `src/content.config.ts`: Starlight's `docs` and `i18n` collections.
- `src/components/Footer.astro`: Starlight's footer plus the asset attribution and non-commercial line on every page, with the game's own wording (`credits` in `web/src/locales/*.json`, imported).
- `scripts/headers.ts`: runs after `astro build`. Writes `web/dist/_headers` as `web/public/_headers` plus a `/wiki/*` rule that detaches the game's CSP and sets the wiki's: Starlight's inline scripts and `style` attributes allowed by hash (computed from every built page), `'wasm-unsafe-eval'` for Pagefind, nothing else inline. Fails the build on an inline event handler or a CSP line over Cloudflare's 2000 characters.

URLs: `wikiUrl(lang, section, id)` and `wikiHomeUrl(lang)` in `shared/src/wiki.ts` build every link (`/wiki/<lang>/<section>/<id>/`, unknown languages fall back to English). A wiki path with no page falls to the Worker's single-page fallback (the game's `index.html`), not Starlight's 404; the coverage test in #681 keeps the game's links from hitting that.
