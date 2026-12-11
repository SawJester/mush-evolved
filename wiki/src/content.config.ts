import { docsLoader, i18nLoader } from "@astrojs/starlight/loaders";
import { docsSchema, i18nSchema } from "@astrojs/starlight/schema";
import { defineCollection } from "astro:content";

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  // The wiki's own UI strings per language, in src/content/i18n/<lang>.json, beside Starlight's built-in ones.
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
};
