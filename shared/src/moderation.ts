// Basic chat moderation, run by the server before a message reaches the rules.
// Deliberately simple: normalize, cap length, remove links (except allowlisted ones where the caller keeps them,
// safeLinks.ts), and mask slurs (slurList.ts, #325). Not a substitute for real moderation tooling.

import {
  collapseDuplicatesTransformer,
  DataSet,
  englishRecommendedWhitelistMatcherTransformers,
  parseRawPattern,
  RegExpMatcher,
  remapCharactersTransformer,
  resolveConfusablesTransformer,
  toAsciiLowerCaseTransformer,
} from "obscenity";
import { MAX_CHAT_LENGTH, MAX_CHAT_LINES } from "./chat.ts";
import { LINK_CANDIDATE, safeLinkHref, trimLink } from "./safeLinks.ts";
import { SLURS, TEST_WORD, type SlurEntry } from "./slurList.ts";

/** Masks the listed words in a text with asterisks, one per character. */
export interface WordFilter {
  mask(text: string): string;
}

// How text is folded before matching; slurList.ts describes it for writing patterns. Leetspeak is obscenity's map minus
// the characters that sit next to ordinary words in chat ("!", "|", "(" and "/"), which would otherwise turn "word!"
// into "wordi" and hide it from a whole-word pattern.
const BLACKLIST_TRANSFORMERS = [
  resolveConfusablesTransformer(),
  remapCharactersTransformer({ a: "@4", e: "3", g: "6", i: "1", o: "0", s: "$5", t: "7", z: "2" }),
  toAsciiLowerCaseTransformer(),
  collapseDuplicatesTransformer({
    defaultThreshold: 1,
    customThresholds: new Map(["b", "e", "g", "l", "o", "s", "t"].map((c) => [c, 2])),
  }),
];

/** A filter for these entries' patterns and whitelists. */
export function slurFilter(entries: readonly Pick<SlurEntry, "patterns" | "whitelist">[]): WordFilter {
  const data = new DataSet();
  for (const entry of entries) {
    data.addPhrase((phrase) => {
      for (const p of entry.patterns) phrase.addPattern(parseRawPattern(p));
      for (const w of entry.whitelist ?? []) phrase.addWhitelistedTerm(w);
      return phrase;
    });
  }
  const matcher = new RegExpMatcher({
    ...data.build(),
    blacklistMatcherTransformers: BLACKLIST_TRANSFORMERS,
    whitelistMatcherTransformers: englishRecommendedWhitelistMatcherTransformers,
  });
  // Not obscenity's TextCensor: it repeats the overlap when two patterns match the same letters.
  return {
    mask(text) {
      const matches = matcher.getAllMatches(text);
      if (!matches.length) return text;
      // Match indices are UTF-16 offsets, end inclusive.
      const hit = new Uint8Array(text.length);
      const lower = text.toLowerCase();
      for (const m of matches) {
        // Repeats of the first or last letter outside the match ("nnnword", "worddd") are collapsed into it for
        // matching, so they go with it.
        let start = m.startIndex;
        let end = m.endIndex;
        while (start > 0 && lower[start - 1] === lower[start]) start--;
        while (end + 1 < text.length && lower[end + 1] === lower[end]) end++;
        hit.fill(1, start, end + 1);
      }
      let out = "";
      let i = 0;
      for (const ch of text) {
        out += hit[i] ? "*" : ch;
        i += ch.length;
      }
      return out;
    },
  };
}

/**
 * A filter masking these plain words as whole words, whatever their case or accents, for tests. Write them without
 * doubled letters (see slurList.ts).
 */
export function wordFilter(words: readonly string[]): WordFilter {
  const fold = (w: string) =>
    w
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[[\]?|\\]/g, "\\$&");
  return slurFilter(words.map((w) => ({ patterns: [`|${fold(w)}|`] })));
}

/** The filter for chat, every shared player text and display names: the slur list, plus the made-up test word. */
export const SLUR_FILTER: WordFilter = slurFilter([...SLURS, { patterns: [`|${TEST_WORD}|`] }]);

/** Error code (not a sentence) for a message with too many lines. */
export const TOO_MANY_LINES = "too_many_lines";

export type ModerationResult = { ok: true; text: string } | { ok: false; reason: string };

// Control and format characters (including zero-width and bidi overrides) are
// stripped so text can't be visually spoofed. Newlines are kept: messages are markdown.
const INVISIBLE = /[^\P{Cc}\n]|\p{Cf}/gu;

/** A message's size limits: chat's by default; a shared planet's text is longer (sharedPlanets.ts). */
export interface TextLimits {
  length: number;
  lines: number;
}

export const CHAT_LIMITS: TextLimits = { length: MAX_CHAT_LENGTH, lines: MAX_CHAT_LINES };

/**
 * `keepSafeLinks` keeps allowlisted links (chat, shares, notes); without it every link goes, as in any name. Either way
 * the sentence punctuation after a link stays.
 */
export function moderateChat(
  raw: string,
  filter: WordFilter = SLUR_FILTER,
  limits: TextLimits = CHAT_LIMITS,
  { keepSafeLinks = false }: { keepSafeLinks?: boolean } = {},
): ModerationResult {
  // Line breaks survive (CRLF folded to LF); runs of other whitespace collapse, trailing spaces go, and
  // blank lines are capped at one so a message can't be mostly empty space.
  let text = raw
    .replace(/\r\n?/g, "\n")
    .replace(INVISIBLE, " ")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) return { ok: false, reason: "empty_message" };
  if (text.length > limits.length) return { ok: false, reason: "message_too_long" };
  if (text.split("\n").length > limits.lines) return { ok: false, reason: TOO_MANY_LINES };
  text = text.replace(LINK_CANDIDATE, (m) => {
    const { link, trailing } = trimLink(m);
    return (keepSafeLinks && safeLinkHref(link) ? link : "[link removed]") + trailing;
  });
  return { ok: true, text: filter.mask(text) };
}

/**
 * An account name as the end screen shows it: on one line, then through the same filter as chat (every link removed,
 * slurs masked). Null when nothing is left.
 */
export function moderateName(raw: string, filter: WordFilter = SLUR_FILTER): string | null {
  const result = moderateChat(raw.replace(/\s+/g, " "), filter);
  return result.ok ? result.text : null;
}
