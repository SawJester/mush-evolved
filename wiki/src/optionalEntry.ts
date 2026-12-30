// Hand-written content that a generated page shows only when it exists: `prose`, `biography` and `guide`.
import { getCollection, type CollectionEntry } from "astro:content";

type OptionalCollection = "prose" | "biography" | "guide";

/**
 * The collection's file at `<lang>/<path>`, or the English one when the language has none, or undefined when neither
 * exists. Looks in the list of files, because `getEntry` logs a warning for each file it doesn't find.
 */
export async function optionalEntry<C extends OptionalCollection>(
  collection: C,
  lang: string,
  path: string,
): Promise<CollectionEntry<C> | undefined> {
  const entries: CollectionEntry<C>[] = await getCollection(collection);
  const translated = entries.find((entry) => entry.id === `${lang}/${path}`);
  return translated ?? entries.find((entry) => entry.id === `en/${path}`);
}
