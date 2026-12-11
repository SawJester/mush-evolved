import { docsLoader, i18nLoader } from "@astrojs/starlight/loaders";
import { docsSchema, i18nSchema } from "@astrojs/starlight/schema";
import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  // The wiki's own UI strings per language, in src/content/i18n/<lang>.json, beside Starlight's built-in ones. Where
  // the game already has a string, the pages use the game's (`gameText`), so these hold only what the game lacks.
  i18n: defineCollection({
    loader: i18nLoader(),
    schema: i18nSchema({ extend: z.object({ "wiki.traits": z.string(), "wiki.pickedBy": z.string() }).partial() }),
  }),
  // Hand-written prose beside a generated page (#679): src/content/prose/<lang>/<section>/<id>.md, shown under the
  // generated facts when present (the English one when the language has none). Rebuilds never touch these files.
  prose: defineCollection({ loader: glob({ pattern: "*/*/*.md", base: "./src/content/prose" }) }),
};
