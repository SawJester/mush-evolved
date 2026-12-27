// Basic chat moderation, run by the server before a message reaches the rules.
// Deliberately simple: normalize, cap length, remove links (except allowlisted ones where the caller keeps them,
// safeLinks.ts), and mask slurs (slurList.ts, #325). Not a substitute for real moderation tooling.

import {
  collapseDuplicatesTransformer,
  createSimpleTransformer,
  DataSet,
  englishRecommendedWhitelistMatcherTransformers,
  parseRawPattern,
  RegExpMatcher,
  remapCharactersTransformer,
  resolveConfusablesTransformer,
  toAsciiLowerCaseTransformer,
} from "obscenity";
import { MAX_CHAT_LENGTH, MAX_CHAT_LINES } from "./chatLimits.ts";
import { LINK_CANDIDATE, safeLinkHref, trimLink } from "./safeLinks.ts";
import { SLURS, TEST_WORD, type SlurEntry } from "./slurList.ts";

/** Masks the listed words in a text with asterisks, one per character. */
export interface WordFilter {
  mask(text: string): string;
}

// Fold a single compatibility code point (math bold/italic/script, circled, superscripts, etc.) to its base code point
// for matching only. Multi-character decompositions (ligatures like "ﬁ") stay untouched so match offsets stay 1-to-1.
function foldNfkcCodePoint(char: number): number {
  if (char < 128) return char;
  const folded = String.fromCodePoint(char).normalize("NFKC");
  const cp = folded.codePointAt(0);
  if (cp === undefined || folded.length !== (cp > 0xffff ? 2 : 1)) return char;
  return cp;
}

const NFKC_TRANSFORMER = createSimpleTransformer(foldNfkcCodePoint);

// How text is folded before matching; slurList.ts describes it for writing patterns. Leetspeak is obscenity's map minus
// the characters that sit next to ordinary words in chat ("!", "|", "(" and "/"), which would otherwise turn "word!"
// into "wordi" and hide it from a whole-word pattern.
const BLACKLIST_TRANSFORMERS = [
  NFKC_TRANSFORMER,
  resolveConfusablesTransformer(),
  remapCharactersTransformer({ a: "@4", e: "3", g: "6", i: "1", o: "0", s: "$5", t: "7", z: "2" }),
  toAsciiLowerCaseTransformer(),
  collapseDuplicatesTransformer({
    defaultThreshold: 1,
    customThresholds: new Map(["b", "e", "g", "l", "o", "s", "t"].map((c) => [c, 2])),
  }),
];

const WHITELIST_TRANSFORMERS = [NFKC_TRANSFORMER, ...englishRecommendedWhitelistMatcherTransformers];

const LETTER_RE = /^\p{L}$/u;
const WORD_CHAR_RE = /^[\p{L}\p{N}]$/u;
const LEET_DIGIT_RE = /^[0-7]$/;
const PUNCT_RE = /^\p{P}$/u;
const MIN_SPACED_RUN = 3;

interface CodePointSpan {
  ch: string;
  start: number;
  end: number;
  isLetter: boolean;
  isWord: boolean;
}

function isRunLetter(ch: string): boolean {
  if (LETTER_RE.test(ch) || LEET_DIGIT_RE.test(ch)) return true;
  const cp = ch.codePointAt(0)!;
  if (cp < 128) return false;
  const folded = foldNfkcCodePoint(cp);
  return folded !== cp && LETTER_RE.test(String.fromCodePoint(folded));
}

function scanCodePoints(text: string): CodePointSpan[] {
  const spans: CodePointSpan[] = [];
  let offset = 0;
  for (const ch of text) {
    const isLetter = isRunLetter(ch);
    spans.push({
      ch,
      start: offset,
      end: offset + ch.length - 1,
      isLetter,
      isWord: isLetter || WORD_CHAR_RE.test(ch),
    });
    offset += ch.length;
  }
  return spans;
}

function isStandaloneLetter(spans: readonly CodePointSpan[], i: number): boolean {
  if (!spans[i]!.isLetter) return false;
  if (i > 0 && spans[i - 1]!.isWord) return false;
  if (i + 1 < spans.length && spans[i + 1]!.isWord) return false;
  return true;
}

function markRunsWithSeparator(
  spans: readonly CodePointSpan[],
  isSep: (ch: string) => boolean,
  matcher: RegExpMatcher,
  ranges: [number, number][],
): void {
  let i = 0;
  while (i < spans.length) {
    if (!isStandaloneLetter(spans, i)) {
      i++;
      continue;
    }
    const run: CodePointSpan[] = [spans[i]!];
    let j = i;
    while (j + 2 < spans.length && isSep(spans[j + 1]!.ch) && isStandaloneLetter(spans, j + 2)) {
      run.push(spans[j + 2]!);
      j += 2;
    }
    if (run.length >= MIN_SPACED_RUN) {
      let collapsed = "";
      const origStart: number[] = [];
      const origEnd: number[] = [];
      for (const s of run) {
        collapsed += s.ch;
        for (let u = 0; u < s.ch.length; u++) {
          origStart.push(s.start);
          origEnd.push(s.end);
        }
      }
      const matches = matcher.getAllMatches(collapsed);
      if (matches.length) {
        const lower = collapsed.toLowerCase();
        for (const m of matches) {
          let start = m.startIndex;
          let end = m.endIndex;
          while (start > 0 && lower[start - 1] === lower[start]) start--;
          while (end + 1 < collapsed.length && lower[end + 1] === lower[end]) end++;
          ranges.push([origStart[start]!, origEnd[end]!]);
        }
      }
    }
    i = j + 1;
  }
}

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
    whitelistMatcherTransformers: WHITELIST_TRANSFORMERS,
  });
  // Not obscenity's TextCensor: it repeats the overlap when two patterns match the same letters.
  return {
    mask(text) {
      // Match indices are UTF-16 offsets, end inclusive.
      const ranges: [number, number][] = [];
      const matches = matcher.getAllMatches(text);
      if (matches.length) {
        const lower = text.toLowerCase();
        for (const m of matches) {
          // Repeats of the first or last letter outside the match ("nnnword", "worddd") are collapsed into it for
          // matching, so they go with it.
          let start = m.startIndex;
          let end = m.endIndex;
          while (start > 0 && lower[start - 1] === lower[start]) start--;
          while (end + 1 < text.length && lower[end + 1] === lower[end]) end++;
          ranges.push([start, end]);
        }
      }

      if (text.length >= MIN_SPACED_RUN * 2 - 1) {
        const spans = scanCodePoints(text);
        // Punctuation-only first so a single-letter word before a dotted slur ("a z.o.r.b.l.a.x.t") doesn't merge
        // into the run and defeat whole-word anchors; then space-or-punctuation for spaced and mixed forms.
        markRunsWithSeparator(spans, (ch) => PUNCT_RE.test(ch), matcher, ranges);
        markRunsWithSeparator(spans, (ch) => ch === " " || PUNCT_RE.test(ch), matcher, ranges);
      }

      if (!ranges.length) return text;
      const hit = new Uint8Array(text.length);
      for (const [start, end] of ranges) hit.fill(1, start, end + 1);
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

/** Canonical placeholders written by `moderateChat` and translated client-side (en/fr/es). */
export const LINK_REMOVED = "[link removed]";
export const CONTACT_REMOVED = "[contact removed]";

export type ModerationResult = { ok: true; text: string } | { ok: false; reason: string };

// Control and format characters (including zero-width and bidi overrides) are
// stripped so text can't be visually spoofed. Newlines are kept: messages are markdown.
export const INVISIBLE = /[^\P{Cc}\n]|\p{Cf}/gu;

// Email address: local@domain.tld (at least a 2-letter TLD). Trailing sentence punctuation stays outside.
const EMAIL_RE =
  /(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}(?![a-z0-9_-]|\.[a-z0-9])/gi;

// Phone-like run of digits with optional leading `+`, parenthesized groups, and space/dot/dash separators.
// Linear-time (no nested quantifiers); `stripContacts` replaces only matches with at least 8 digits.
const PHONE_CANDIDATE =
  /(?<![\p{L}\p{N}+])(?:\+[ .-]?)?(?:\(\d{1,4}\)[ .-]*)*\d+(?:[ .-]+(?:\(\d{1,4}\)[ .-]*)*\d+)*(?![\p{L}\p{N}])/gu;

const MIN_PHONE_DIGITS = 8;

function stripContacts(text: string): string {
  return text
    .replace(EMAIL_RE, CONTACT_REMOVED)
    .replace(PHONE_CANDIDATE, (m) => ((m.match(/\d/g)?.length ?? 0) >= MIN_PHONE_DIGITS ? CONTACT_REMOVED : m));
}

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
  let out = "";
  let at = 0;
  for (const m of text.matchAll(LINK_CANDIDATE)) {
    out += stripContacts(text.slice(at, m.index));
    const { link, trailing } = trimLink(m[0]);
    out += (keepSafeLinks && safeLinkHref(link) ? link : LINK_REMOVED) + trailing;
    at = m.index + m[0].length;
  }
  out += stripContacts(text.slice(at));
  return { ok: true, text: filter.mask(out) };
}

/**
 * An account name as the end screen shows it: on one line, then through the same filter as chat (every link removed,
 * slurs masked). Null when nothing is left.
 */
export function moderateName(raw: string, filter: WordFilter = SLUR_FILTER): string | null {
  const result = moderateChat(raw.replace(/\s+/g, " "), filter);
  return result.ok ? result.text : null;
}
