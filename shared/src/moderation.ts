// Basic chat moderation, run by the server before a message reaches the rules.
// Deliberately simple for the slice: normalize, cap length, remove links (except
// allowlisted ones where the caller keeps them, safeLinks.ts), and mask a word list. Not a substitute for real moderation tooling.

import { MAX_CHAT_LENGTH, MAX_CHAT_LINES } from "./chat.ts";
import { LINK_CANDIDATE, safeLinkHref, trimLink } from "./safeLinks.ts";

/**
 * Masked case-insensitively as whole words. No real words are blocked (owner, 2026-11-27); "zorblaxt" is a made-up word that
 * lets tests check the masking end to end. To block words later, replace it with
 * a maintained list (or a moderation service).
 */
export const BLOCKED_WORDS: readonly string[] = ["zorblaxt"];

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
  blocked: readonly string[] = BLOCKED_WORDS,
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
  for (const word of blocked) {
    text = text.replace(new RegExp(`\\b${escapeRegExp(word)}\\b`, "gi"), (m) => "*".repeat(m.length));
  }
  return { ok: true, text };
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * An account name as the end screen shows it: on one line, then through the same filter as chat (every link removed, the
 * word list masked). Null when nothing is left.
 */
export function moderateName(raw: string): string | null {
  const result = moderateChat(raw.replace(/\s+/g, " "));
  return result.ok ? result.text : null;
}
