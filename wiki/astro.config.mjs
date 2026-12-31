// The wiki (#678, epic #54): a static Starlight site, built into `web/dist/wiki/` after the web client, so the game's
// Worker serves it as static assets under /wiki/ on the game's own origin. URLs are built by `wikiUrl` in
// `shared/src/wiki.ts`; `base` and the locales here must match it.
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

export default defineConfig({
  base: "/wiki",
  // `/wiki/fr/items/blaster/`: the form `wikiUrl` builds and the static build serves without a redirect.
  trailingSlash: "always",
  outDir: "../web/dist/wiki",
  // Icons as files, not data: URLs repeated in every page, so a browser caches each once.
  vite: { build: { assetsInlineLimit: 0 } },
  // The bare /wiki/ goes to the English home page; every language, English included, has its own prefix.
  redirects: { "/": "/wiki/en/" },
  integrations: [
    starlight({
      title: { en: "Mush: Evolved wiki", fr: "Wiki de Mush: Evolved", es: "Wiki de Mush: Evolved" },
      logo: { src: "../Mush/www/img/design/logo.png", alt: "" },
      defaultLocale: "en",
      // A page missing in fr or es is served at its own URL with the English text and a "not translated" notice.
      locales: {
        en: { label: "English", lang: "en" },
        fr: { label: "Français", lang: "fr" },
        es: { label: "Español", lang: "es" },
      },
      // No `sidebar`: Starlight generates it from the page folders, so a new page never edits a list.
      components: { Footer: "./src/components/Footer.astro", PageTitle: "./src/components/PageTitle.astro", Sidebar: "./src/components/Sidebar.astro" },
      // The hostile NPCs' sprites, which the sidebar shows on every page.
      head: [{ tag: "link", attrs: { rel: "stylesheet", href: "/wiki/npc-sprites.css" } }],
      // The game's own font faces and the dark theme's light one, then the site-wide look: the game's fonts and colours,
      // and heading tweaks.
      customCss: ["../web/src/styles/fonts.css", "../web/src/styles/fonts-light.css", "./src/styles/custom.css"],
      // The generated character and skill pages (#679) in the sidebar, listed from `shared`.
      routeMiddleware: "./src/routeData.ts",
      lastUpdated: false,
    }),
  ],
});
