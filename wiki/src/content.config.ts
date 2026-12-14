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
    schema: i18nSchema({ extend: z.object({
          "wiki.traits": z.string(),
          "wiki.pickedBy": z.string(),
          "wiki.personal": z.string(),
          "wiki.age": z.string(),
          "wiki.profession": z.string(),
          "wiki.favouriteSong": z.string(),
          "wiki.resume": z.string(),
          "wiki.biography": z.string(),
        }).partial() }),
  }),
  // Hand-written prose beside a generated page (#679): src/content/prose/<lang>/<section>/<id>.md, shown under the
  // generated facts when present (the English one when the language has none). Rebuilds never touch these files.
  // Optional frontmatter: `intro`, a short line shown at the top of the page; `age`, shown in the Personal box;
  // `profession`, which replaces the game's profession text in the Personal box.
  prose: defineCollection({
    loader: glob({ pattern: "*/*/*.md", base: "./src/content/prose" }),
    schema: z.object({
      intro: z.string().optional(),
      age: z.number().optional(),
      profession: z.string().optional(),
    }),
  }),
  // A character's biography: src/content/biography/<lang>/<id>.md, under a Biography heading at the bottom of the page
  // (the English one when the language has none).
  biography: defineCollection({ loader: glob({ pattern: "*/*.md", base: "./src/content/biography" }) }),
  // A character's guide: src/content/guide/<lang>/<id>.md, its `##` headings as sections above the Skills, and its
  // optional `skills` frontmatter (skill id to text) shown under each skill in the Skills list
  // (the English one when the language has none).
  guide: defineCollection({
    loader: glob({ pattern: "*/*.md", base: "./src/content/guide" }),
    schema: z.object({ skills: z.record(z.string(), z.string()).optional() }),
  }),
};
