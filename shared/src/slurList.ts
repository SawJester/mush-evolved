// The words the chat filter masks (#325): slurs only, no swearing (owner, 2026-10-31). The same list masks chat, every
// shared player text, and refuses display names (one list for names too, owner, 2026-12-05). It applies to every
// message whatever its language, so a word that is innocent and everyday in one of en/fr/es stays off the list.
//
// Sources, credited in NOTICE:
// - "obscenity": patterns copied from its English dataset (MIT, jo3-l/obscenity), slur entries only.
// - "LDNOOBW": the fr and es lists of List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words (CC BY 4.0), pruned by
//   hand to slurs and rewritten as patterns.
// - "added": slurs missing from those lists, added for review (owner, 2026-12-05).
//
// Patterns use obscenity's syntax: `[x]` is optional, `?` is any one character, `|` is a word edge (none means the word
// may sit inside a longer one, which catches plurals and suffixes). Text is matched after it is folded: accents
// dropped (é is e), lookalike and leetspeak characters resolved (0 is o, @ is a, $ is s), lower case, and repeated
// letters collapsed to one, or to two for b, e, g, l, o, s and t. Write patterns in that folded form: no accents,
// and no letter doubled except those seven. A whitelisted term overlapping a match unmasks it (matched in lower case,
// accents kept), for innocent words that contain a pattern.

export interface SlurEntry {
  /** The word as people write it, for review. */
  word: string;
  lang: "en" | "fr" | "es";
  source: "obscenity" | "LDNOOBW" | "added";
  patterns: readonly string[];
  whitelist?: readonly string[];
  /** Why the entry is written the way it is, when that isn't obvious. */
  note?: string;
}

export const SLURS: readonly SlurEntry[] = [
  // English
  { word: "abeed", lang: "en", source: "obscenity", patterns: ["ab[b]eed"] },
  { word: "africoon", lang: "en", source: "obscenity", patterns: ["africoon"] },
  { word: "arabush", lang: "en", source: "obscenity", patterns: ["arab[b]ush"] },
  { word: "boonga", lang: "en", source: "obscenity", patterns: ["boonga"], whitelist: ["baboon ga"] },
  { word: "chingchong", lang: "en", source: "obscenity", patterns: ["chingchong", "ching chong"] },
  { word: "chink", lang: "en", source: "obscenity", patterns: ["chink"], whitelist: ["chin k", "chink in", "chinks in"] },
  { word: "dyke", lang: "en", source: "obscenity", patterns: ["dyke"], whitelist: ["van dyke"] },
  {
    word: "faggot",
    lang: "en",
    source: "obscenity",
    patterns: ["|fag[g]ot", "|fag", "fggot"],
    whitelist: ["fagot"],
    note: "fagot is a bundle of sticks in French and a bassoon in Spanish; a bare 'fag' (a cigarette in UK English) is still masked",
  },
  { word: "nigger", lang: "en", source: "obscenity", patterns: ["n[i]gger", "n[i]gga", "|nig|", "|nigs|"], whitelist: ["snigger"] },
  { word: "retarded", lang: "en", source: "obscenity", patterns: ["retarded"], note: "not 'retard': 'en retard' is 'late' in French" },
  { word: "spastic", lang: "en", source: "obscenity", patterns: ["|spastic"] },
  { word: "tranny", lang: "en", source: "obscenity", patterns: ["|trany"] },

  // French
  { word: "gouine", lang: "fr", source: "LDNOOBW", patterns: ["gouine"] },
  { word: "grande folle", lang: "fr", source: "LDNOOBW", patterns: ["grande folle"], note: "a bare 'folle' (mad) is left alone" },
  { word: "nègre", lang: "fr", source: "LDNOOBW", patterns: ["|negre"] },
  { word: "pédale", lang: "fr", source: "LDNOOBW", patterns: ["|pedale|", "|pedales|"], note: "also a pedal in French, and 'pedales' in Spanish" },
  { word: "pédé", lang: "fr", source: "LDNOOBW", patterns: ["|pede|", "|pedes|"] },
  { word: "tapette", lang: "fr", source: "LDNOOBW", patterns: ["tapette"], note: "also a flyswatter; 'tapete' (a Spanish rug) is not masked" },
  { word: "bamboula", lang: "fr", source: "added", patterns: ["bamboula"], note: "'faire la bamboula' (to party) is masked too" },
  { word: "bicot", lang: "fr", source: "added", patterns: ["|bicot"] },
  { word: "bougnoule", lang: "fr", source: "added", patterns: ["bougnoul[e]"] },
  { word: "chinetoque", lang: "fr", source: "added", patterns: ["chinetoq[ue]", "chinetok", "chintok"] },
  { word: "travelo", lang: "fr", source: "added", patterns: ["travelo"] },
  { word: "triso", lang: "fr", source: "added", patterns: ["|triso|", "|trisos|"], note: "'trisomie' and 'trisomique' are not masked" },
  { word: "youpin", lang: "fr", source: "added", patterns: ["youpin"], note: "'youpi' (yay) is not masked" },

  // Spanish
  { word: "bollera", lang: "es", source: "LDNOOBW", patterns: ["bollera"] },
  { word: "marica", lang: "es", source: "LDNOOBW", patterns: ["|marica"], whitelist: ["maricarmen"] },
  { word: "maricón", lang: "es", source: "LDNOOBW", patterns: ["|maricon[azo]"], note: "covers maricones" },
  { word: "mongólico", lang: "es", source: "added", patterns: ["|mongolico", "|mongolica"] },
  { word: "negrata", lang: "es", source: "added", patterns: ["negrata"] },
  { word: "subnormal", lang: "es", source: "added", patterns: ["|subnormal"], whitelist: ["subnormal number"] },
  { word: "sudaca", lang: "es", source: "added", patterns: ["sudaca"] },
  { word: "tortillera", lang: "es", source: "added", patterns: ["tortillera"], note: "also a tortilla maker in Mexico" },
];

/**
 * A made-up word on the list so tests can check masking end to end (chat, names, setups, shared texts) without a real
 * slur in a fixture or mocking this module.
 */
export const TEST_WORD = "zorblaxt";
