// For the tests that keep typed numbers out of rule texts (effectText.test.ts, skillText.test.ts).

/** Numbers as words, for the ones a rule could change ("one" and its translations are mostly articles). */
export const NUMBER_WORDS = {
  en: /\b(two|three|four|five|six|seven|eight|nine|ten|half|halved|twice|doubles?d?|triples?d?|quarter|third)\b/gi,
  fr: /(?<!\p{L})(deux|trois|quatre|cinq|six|sept|huit|dix|moitié|double[rs]?|doublée?s?|triple[rs]?|triplée?s?|quart|tiers)(?!\p{L})/giu,
  es: /(?<!\p{L})(dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|mitad|doble|duplica\p{L}*|triplica\p{L}*|cuarto|tercio)(?!\p{L})/giu,
} as const;
