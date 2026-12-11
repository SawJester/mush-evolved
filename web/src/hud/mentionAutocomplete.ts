// Pure `@` mention autocomplete logic for chat composers (#638): trigger detection at the caret,
// accent- and case-insensitive filtering over crew + `@everyone`, and insertion at the caret.

import { EVERYONE, type CharacterId } from "@mush2/shared";
import type { MentionCrewMember } from "./mentionsContext.tsx";

export interface MentionTrigger {
  /** Index of the `@` character in the text. */
  start: number;
  /** Caret index (end of the typed query). */
  end: number;
  /** Text typed after `@` up to the caret (may be empty right after typing `@`). */
  query: string;
}

export type MentionOption =
  | { kind: "everyone"; username: typeof EVERYONE }
  | { kind: "crew"; character: CharacterId; name: string; given: string; surname: string; username: string; alive: boolean };

/** Letters, combining marks, digits, and underscore: what may appear inside a typed `@query` or immediately before `@` to suppress triggering. */
const WORD_CHAR = /[\p{L}\p{M}\p{N}_]/u;

/** Lower-case with combining diacritics stripped, so accented queries match unaccented names and vice versa. */
export function foldMentionText(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/**
 * Finds an active `@query` mention trigger ending at `caret`, or `null` if the caret is not at one.
 * Opens when `@` is at the start of the text or immediately after whitespace or punctuation (anything
 * other than a letter, combining mark, digit, or `_`), matching `shared/src/mentions.ts`.
 * Returns `null` when a non-empty text range is selected (`selectionEnd !== caret`).
 */
export function findMentionTrigger(text: string, caret: number, selectionEnd: number = caret): MentionTrigger | null {
  if (caret !== selectionEnd || caret < 1 || caret > text.length) return null;
  let i = caret;
  while (i > 0 && WORD_CHAR.test(text[i - 1]!)) i--;
  if (i === 0 || text[i - 1] !== "@") return null;
  const atIndex = i - 1;
  if (atIndex > 0 && WORD_CHAR.test(text[atIndex - 1]!)) return null;
  return { start: atIndex, end: caret, query: text.slice(i, caret) };
}

/**
 * Filters crew (and optionally `@everyone`) by `query`, matching username, given name, or surname
 * without regard to case or accents. Prefix matches come before substring matches; within each tier
 * `@everyone` comes first, followed by the crew's existing order (living first, then alphabetical).
 */
export function filterMentionOptions(
  crew: readonly MentionCrewMember[],
  query: string,
  allowEveryone: boolean,
): MentionOption[] {
  const q = foldMentionText(query);
  const everyoneOption: MentionOption | null = allowEveryone ? { kind: "everyone", username: EVERYONE } : null;

  if (!q) {
    const all: MentionOption[] = everyoneOption ? [everyoneOption] : [];
    for (const member of crew) all.push({ kind: "crew", ...member });
    return all;
  }

  const prefix: MentionOption[] = [];
  const contains: MentionOption[] = [];

  if (everyoneOption) {
    if (EVERYONE.startsWith(q)) prefix.push(everyoneOption);
    else if (EVERYONE.includes(q)) contains.push(everyoneOption);
  }

  for (const member of crew) {
    const fields = [foldMentionText(member.username), foldMentionText(member.given), foldMentionText(member.surname)];
    // Also match multi-word given names typed without spaces (e.g. "jinsu" for "Jin Su").
    const compactGiven = fields[1]!.replace(/\s+/g, "");
    if (compactGiven !== fields[1]) fields.push(compactGiven);

    if (fields.some((f) => f.startsWith(q))) {
      prefix.push({ kind: "crew", ...member });
    } else if (fields.some((f) => f.includes(q))) {
      contains.push({ kind: "crew", ...member });
    }
  }

  return [...prefix, ...contains];
}

/**
 * Replaces the active `@query` trigger with `@username ` (with a trailing space) and places the caret
 * right after the space. Leaves `text` unchanged if the replacement would exceed `maxLength`.
 */
export function insertMention(
  text: string,
  trigger: MentionTrigger,
  username: string,
  maxLength?: number,
): { next: string; caret: number } {
  const replacement = `@${username} `;
  const next = text.slice(0, trigger.start) + replacement + text.slice(trigger.end);
  if (maxLength !== undefined && next.length > maxLength) {
    return { next: text, caret: trigger.end };
  }
  return { next, caret: trigger.start + replacement.length };
}
