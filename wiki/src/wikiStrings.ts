// The wiki's own strings as the pages' word modules read them (incidents.ts, sectors.ts, botany.ts).

/** A page's `Astro.locals.t`. */
export type Translate = (key: never, values?: never) => unknown;

/** Looks up a wiki string and fills it in. A missing one fails the build instead of showing its key. */
export function wikiStrings(translate: Translate) {
  return (key: string, values: Record<string, unknown> = {}): string => {
    const text = translate(key as never, { ...values, interpolation: { escapeValue: false } } as never) as string;
    if (!text || text === key) throw new Error(`No wiki string: ${key}`);
    return text;
  };
}
