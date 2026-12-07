// ---- Chat mentions (#636) --------------------------------------------------
// Finds `@username` mentions in chat text (skipping inline code and fenced code
// blocks), records up to MAX_MENTIONS per character and channel, and filters a
// player's mentions for their view.

import { characterUsername } from "./characters.ts";
import { inReadableBounds, type ReadableBounds } from "./radioPiracy.ts";
import type { ChannelId, PlayerId, PlayerState } from "./types.ts";

/** How many recent mention positions (`seq`) are kept per character and channel. */
export const MAX_MENTIONS = 20;

/**
 * A `@username` token: `@` at the start or after anything other than a letter,
 * digit or `_`, followed by one or more letters, digits or `_` (greedy, so
 * `@prinaldox` captures `prinaldox`, not `prinaldo`).
 */
const MENTION_TOKEN = /(?<![\p{L}\p{N}_])@([\p{L}\p{N}_]+)/gu;

/**
 * Strips fenced code blocks (`` ``` `` or `~~~`, matching `taskLines`) and
 * CommonMark inline code spans (matching backtick runs) from `text`, replacing
 * skipped regions with spaces so surrounding text never merges across them.
 */
function stripCode(text: string): string {
  const chunks: string[] = [];
  let plain: string[] = [];
  let fence: { char: string; len: number } | null = null;

  for (const line of text.split("\n")) {
    const trimmed = line.trimStart();
    if (fence === null) {
      const open = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
      // A backtick fence cannot contain backticks in its info string (so ```` ```code``` ```` on one line stays inline).
      if (open && !(open[1]![0] === "`" && open[2]!.includes("`"))) {
        if (plain.length > 0) {
          chunks.push(stripInlineCode(plain.join("\n")));
          plain = [];
        }
        fence = { char: open[1]![0]!, len: open[1]!.length };
      } else {
        plain.push(line);
      }
    } else {
      const close = new RegExp(`^${fence.char}{${fence.len},}\\s*$`);
      if (close.test(trimmed)) fence = null;
    }
  }
  if (plain.length > 0) chunks.push(stripInlineCode(plain.join("\n")));
  return chunks.join(" ");
}

/** Replaces matching backtick inline code spans with spaces. Unclosed backtick runs stay literal text. */
function stripInlineCode(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "`") {
      out += text[i++];
      continue;
    }
    let end = i;
    while (end < text.length && text[end] === "`") end++;
    const len = end - i;
    const close = findClosingBackticks(text, end, len);
    if (close === -1) {
      out += text.slice(i, end);
      i = end;
    } else {
      out += " ";
      i = close + len;
    }
  }
  return out;
}

/** Index of the first run of exactly `len` backticks at or after `from`, or -1. */
function findClosingBackticks(text: string, from: number, len: number): number {
  let i = from;
  while (i < text.length) {
    if (text[i] !== "`") {
      i++;
      continue;
    }
    let end = i;
    while (end < text.length && text[end] === "`") end++;
    if (end - i === len) return i;
    i = end;
  }
  return -1;
}

/** Lower-case comms username (`characterUsername`) -> `PlayerId` for every character in the game, dead or alive. */
export function playerUsernames(players: readonly Pick<PlayerState, "id" | "character">[]): Map<string, PlayerId> {
  const map = new Map<string, PlayerId>();
  for (const p of players) map.set(characterUsername(p.character).toLowerCase(), p.id);
  return map;
}

/**
 * The unique `PlayerId`s mentioned in `text` (in order of first mention),
 * matched case-insensitively against `usernames` (lower-case keys -> player id).
 * Skips inline code spans and fenced code blocks.
 */
export function mentionsIn(text: string, usernames: ReadonlyMap<string, PlayerId>): PlayerId[] {
  if (!text.includes("@") || usernames.size === 0) return [];
  const searchable = stripCode(text);
  const found: PlayerId[] = [];
  const seen = new Set<PlayerId>();
  MENTION_TOKEN.lastIndex = 0;
  for (let m = MENTION_TOKEN.exec(searchable); m; m = MENTION_TOKEN.exec(searchable)) {
    const id = usernames.get(m[1]!.toLowerCase());
    if (id !== undefined && !seen.has(id)) {
      seen.add(id);
      found.push(id);
    }
  }
  return found;
}

/**
 * Your mention positions (`seq`) in the channels you can read now, from where
 * you can read each (`readable`). Never includes channels you cannot read or
 * positions before a Radio Piracy hack's start.
 */
export function mentionsView(you: Readonly<PlayerState>, readable: ReadonlyMap<ChannelId, ReadableBounds>): Partial<Record<ChannelId, number[]>> {
  const raw = you.chatMentions;
  if (!raw) return {};
  const out: Partial<Record<ChannelId, number[]>> = {};
  for (const [channel, bounds] of readable) {
    const seqs = raw[channel];
    if (!seqs || seqs.length === 0) continue;
    const visible = seqs.filter((seq) => inReadableBounds(bounds, seq));
    if (visible.length > 0) out[channel] = visible;
  }
  return out;
}
