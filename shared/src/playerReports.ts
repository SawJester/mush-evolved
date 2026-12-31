// Player & message reporting (#74): shared constants, API types, and pure message-context extraction.
//
// Decisions (owner, 2026-11-13 / 2026-12-06):
// - Targets: `player` and `message` to start, then a `joke` you were told or a `post_it` you can see (#978); schema
//   leaves room for `game` later.
// - No reports in single player. Dead players and players who left the ship can still report.
// - Note is capped at 500 characters and NOT put through the chat filter (only moderators read it).
// - 10 reports per account per day. A repeat report on the same target is dropped silently and does not count toward
//   the daily cap.
// - Message reports copy context: 10 minutes before and after the cited message across every channel the reporter could
//   read, plus at least the 10 messages before it in its own channel. No raw text is copied (moderators see raw and
//   blocked text in the moderator replay, #157).
// - Player reports copy no context; optional day/cycle (defaulting to null / "not applicable") links moderators to the
//   all-seeing replay at that cycle.

import { chatPageKey, chatPageOf, heardBy } from "./chat.ts";
import type { CharacterId } from "./characters.ts";
import { chatSearchSources, type ChatSearchSource } from "./chatSearch.ts";
import type { ConductRule } from "./conductRules.ts";
import { inReadableBounds } from "./radioPiracy.ts";
import type { ChannelId, ChatMessage, GameState, ItemId, PlayerId, PlayerState } from "./types.ts";

/**
 * A short list of groups of code-of-conduct rules (owner, 2026-12-30): a player picks one of these, not one of every
 * rule. Threats and sharing personal details are one reason because both are serious.
 */
export const REPORT_REASONS = ["harassment", "hate_speech", "threats", "cheating", "inactivity", "spam", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** The code-of-conduct rules a reason covers: some rules, a whole section, or none in particular. */
export type ReasonRules = { rules: readonly ConductRule[] } | { section: number } | null;

export const REPORT_REASON_RULES: Record<ReportReason, ReasonRules> = {
  harassment: { rules: ["1.2", "1.4"] },
  hate_speech: { rules: ["1.1"] },
  threats: { rules: ["1.2", "1.3"] },
  cheating: { section: 2 },
  inactivity: { rules: ["3.1", "3.2"] },
  spam: { rules: ["3.3"] },
  other: null,
};

/** Maximum characters in a report's free-text note (not chat-filtered; moderators only). */
export const MAX_REPORT_NOTE_LENGTH = 500;

/** Maximum reports one account may file in a rolling 24-hour window. Dropped repeats do not count. */
export const MAX_REPORTS_PER_DAY = 10;

/** Rolling window for the daily report cap (24 hours in ms). */
export const REPORT_DAY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Cross-channel context window before and after a reported message (10 minutes in ms). */
export const REPORT_CONTEXT_WINDOW_MS = 10 * 60 * 1000;

/** Minimum visible messages before the cited message included from its own channel. */
export const REPORT_CONTEXT_MIN_BEFORE = 10;

/** How a player report names its target: `"body"` from a live view, `"seat"` from finished games / replays. */
export type ReportTargetBy = "body" | "seat";

// ---- API request / response types (POST /api/reports, GET /api/reports/seats)

export interface SubmitPlayerReportRequest {
  roomId: string;
  targetKind: "player";
  /** Body ID (when `targetBy` is `"body"`, default) or seat ID (when `targetBy` is `"seat"`). */
  target: PlayerId;
  targetBy?: ReportTargetBy;
  reason: ReportReason;
  note?: string;
  /** Optional 1-based game cycle where the incident occurred; null or omitted means "not applicable". */
  cycle?: number | null;
}

export interface SubmitMessageReportRequest {
  roomId: string;
  targetKind: "message";
  channel: string;
  seq: number;
  reason: ReportReason;
  note?: string;
}

/** Names a joke by the line of your log that told it: a line has no id in a view (#978). */
export interface ReportedJoke {
  targetKind: "joke";
  /** The body whose log it is. Your own, or the report is refused: a Transfer since would make `seq` another line. */
  body: PlayerId;
  /** The private line's `LogLine.seq`. */
  seq: number;
}

export interface ReportedPostIt {
  targetKind: "post_it";
  item: ItemId;
}

/** What a player names to report a joke or a post-it (#978). */
export type ReportedText = ReportedJoke | ReportedPostIt;

export type SubmitTextReportRequest = ReportedText & { roomId: string; reason: ReportReason; note?: string };

export type SubmitReportRequest = SubmitPlayerReportRequest | SubmitMessageReportRequest | SubmitTextReportRequest;

/**
 * Response from `POST /api/reports`. Both a newly stored report and a silently dropped repeat return `{ ok: true }`,
 * so the reporter sees only "Report sent".
 */
export type SubmitReportResponse =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "signed_out"
        | "invalid"
        | "not_found"
        | "not_participant"
        | "single_player"
        | "self_report"
        | "bot_target"
        | "daily_limit"
        | "rate_limited";
    };

/**
 * Response from `GET /api/reports/seats?rooms=<id1>,<id2>,...`: for each requested multiplayer room the signed-in
 * account participated in, returns that account's seat ID so the client knows where to show Report controls and which
 * seat is the user's own. Never returns other players' account IDs.
 */
export type ReportSeatsResponse =
  | { ok: true; seats: Record<string, PlayerId> }
  | { ok: false; reason: "signed_out" | "invalid" | "rate_limited" };

// ---- Stored context & moderator-facing shapes

/** One message copied into a message report's context snapshot (post-filter text only; never raw text). */
export interface ReportContextMessage {
  id: number;
  channel: ChannelId;
  seq: number;
  from: PlayerId | null;
  /** Who `from` plays, so staff can tell who spoke. Missing on system messages and on reports from before #961. */
  character?: CharacterId;
  at?: number;
  cycle: number;
  text: string;
  system?: boolean;
  /** Sent through a camera (#713): players saw the camera as its sender, not `from`. */
  viaCamera?: true;
  /** Marks the message that was reported. */
  cited?: true;
}

// ---- Day & cycle helper (for the player report form's optional day/cycle picker)

/** Converts a 1-based game cycle into 1-based `{ day, cycleOfDay }`. */
export function cycleToDayCycle(cycle: number, cyclesPerDay: number): { day: number; cycleOfDay: number } {
  const safe = Math.max(1, Math.floor(cycle));
  const perDay = Math.max(1, Math.floor(cyclesPerDay));
  return {
    day: Math.floor((safe - 1) / perDay) + 1,
    cycleOfDay: ((safe - 1) % perDay) + 1,
  };
}

// ---- Pure message context extraction (generator over stored chat pages, like chatSearchScan)

export interface ReportContextResult {
  cited: ChatMessage;
  context: ReportContextMessage[];
}

export type ReportContextScan = Generator<string[], ReportContextResult | null, ReadonlyMap<string, readonly ChatMessage[] | undefined>>;

function toContextMessage(m: Readonly<ChatMessage>, isCited: boolean, character: CharacterId | undefined): ReportContextMessage {
  return {
    id: m.id,
    channel: m.channel,
    seq: m.seq,
    from: m.from,
    ...(character !== undefined && { character }),
    ...(m.at !== undefined && { at: m.at }),
    cycle: m.cycle,
    text: m.text,
    ...(m.system && { system: true }),
    ...(m.viaCamera && { viaCamera: true as const }),
    ...(isCited && { cited: true as const }),
  };
}

function pageMessagesFromHeld(held: readonly ChatMessage[], channel: ChannelId, page: number): ChatMessage[] {
  return held.filter((m) => m.channel === channel && chatPageOf(m.seq) === page);
}

/**
 * Extracts a message report's context for `body` reporting `(channel, seq)`:
 * - Verifies `body` can read `(channel, seq)` (within `readableFrom` bounds and `heardBy`) and that it is a
 *   player-written message (not system).
 * - Collects every visible message across all channels `body` can read within ±10 minutes of `cited.at`, PLUS at
 *   least the 10 visible messages immediately before `cited.seq` in `cited.channel`.
 * - Pure generator: yields stored page keys (`chatPageKey`) for the caller to fetch from DO storage (or a map in tests).
 */
export function reportContextScan(
  state: Readonly<GameState>,
  body: Readonly<PlayerState>,
  channel: ChannelId,
  seq: number,
): ReportContextScan {
  const sources = chatSearchSources(state, body);
  const held = state.chat.slice();
  const characterOf = new Map<PlayerId | null, CharacterId>(state.players.map((p) => [p.id, p.character]));
  return (function* () {
    const targetSource = sources.find((s) => s.channel === channel);
    if (!targetSource || !inReadableBounds(targetSource.bounds, seq)) return null;

    const citedPage = chatPageOf(seq);
    const citedPageInfo = targetSource.pages.find((p) => p.page === citedPage);
    if (!citedPageInfo) return null;

    // Cache of fetched stored pages so we never ask storage twice for the same key.
    const cache = new Map<string, readonly ChatMessage[]>();
    if (citedPageInfo.stored) {
      const key = chatPageKey(channel, citedPage);
      const fetched = yield [key];
      cache.set(key, fetched.get(key) ?? []);
    }

    const readPage = (src: ChatSearchSource, page: number, stored: boolean): readonly ChatMessage[] =>
      stored ? (cache.get(chatPageKey(src.channel, page)) ?? []) : pageMessagesFromHeld(held, src.channel, page);

    const citedPageMsgs = readPage(targetSource, citedPage, citedPageInfo.stored);
    const cited = citedPageMsgs.find((m) => m.channel === channel && m.seq === seq);
    if (!cited || cited.system || cited.text === "" || !heardBy(body, cited)) return null;

    const windowStart = cited.at !== undefined ? cited.at - REPORT_CONTEXT_WINDOW_MS : undefined;
    const windowEnd = cited.at !== undefined ? cited.at + REPORT_CONTEXT_WINDOW_MS : undefined;

    const inWindow = new Map<number, ChatMessage>();
    const ownBefore: ChatMessage[] = [];
    const scannedPages = new Set<string>();

    const pageTimeBounds = (msgs: readonly ChatMessage[]): { oldestAt: number | undefined; newestAt: number | undefined } => {
      let oldestAt: number | undefined;
      let newestAt: number | undefined;
      for (const m of msgs) {
        if (m.at === undefined) continue;
        if (oldestAt === undefined || m.at < oldestAt) oldestAt = m.at;
        if (newestAt === undefined || m.at > newestAt) newestAt = m.at;
      }
      return { oldestAt, newestAt };
    };

    const considerPage = (src: ChatSearchSource, page: number, msgs: readonly ChatMessage[]): { oldestAt: number | undefined; newestAt: number | undefined } => {
      const seenKey = chatPageKey(src.channel, page);
      const bounds = pageTimeBounds(msgs);
      if (scannedPages.has(seenKey)) return bounds;
      scannedPages.add(seenKey);
      for (const m of msgs) {
        if (m.channel !== src.channel || !inReadableBounds(src.bounds, m.seq) || !heardBy(body, m)) continue;
        if (m.id === cited.id) {
          inWindow.set(m.id, m);
          continue;
        }
        if (windowStart !== undefined && windowEnd !== undefined && m.at !== undefined) {
          if (m.at >= windowStart && m.at <= windowEnd) inWindow.set(m.id, m);
        }
        if (src.channel === channel && m.seq < cited.seq) {
          ownBefore.push(m);
        }
      }
      return bounds;
    };

    // Binary-search other channels (pages are newest-first) to land on the newest page whose oldestAt <= windowEnd,
    // avoiding a full scan from the newest page when reporting an old message in a long game.
    const otherSources = windowStart !== undefined && windowEnd !== undefined ? sources.filter((s) => s.channel !== channel && s.pages.length > 0) : [];
    const searchRange = new Map<ChannelId, { lo: number; hi: number }>(otherSources.map((s) => [s.channel, { lo: 0, hi: s.pages.length - 1 }]));
    for (;;) {
      const toFetch: string[] = [];
      let anyNarrowing = false;
      for (const src of otherSources) {
        const range = searchRange.get(src.channel)!;
        if (range.lo >= range.hi) continue;
        anyNarrowing = true;
        const mid = (range.lo + range.hi) >> 1;
        const p = src.pages[mid]!;
        if (p.stored) {
          const key = chatPageKey(src.channel, p.page);
          if (!cache.has(key)) toFetch.push(key);
        }
      }
      if (!anyNarrowing) break;
      if (toFetch.length > 0) {
        const fetched = yield toFetch;
        for (const key of toFetch) cache.set(key, fetched.get(key) ?? []);
      }
      for (const src of otherSources) {
        const range = searchRange.get(src.channel)!;
        if (range.lo >= range.hi) continue;
        const mid = (range.lo + range.hi) >> 1;
        const p = src.pages[mid]!;
        const { oldestAt } = pageTimeBounds(readPage(src, p.page, p.stored));
        if (oldestAt !== undefined && oldestAt > windowEnd!) {
          range.lo = mid + 1;
        } else {
          range.hi = mid;
        }
      }
    }

    // Cited channel starts directly at citedIdx (backward for prior messages + windowStart, forward for windowEnd).
    const citedIdx = targetSource.pages.findIndex((p) => p.page === citedPage);
    let citedForwardIdx = windowEnd !== undefined ? citedIdx - 1 : -1;
    const cursor = new Map<ChannelId, number>();
    cursor.set(channel, citedIdx);
    for (const src of otherSources) {
      cursor.set(src.channel, searchRange.get(src.channel)!.lo);
    }

    const activeSources = [targetSource, ...otherSources];
    for (;;) {
      const toFetch: string[] = [];
      if (citedForwardIdx >= 0) {
        const p = targetSource.pages[citedForwardIdx]!;
        if (p.stored) {
          const key = chatPageKey(channel, p.page);
          if (!cache.has(key)) toFetch.push(key);
        }
      }
      for (const src of activeSources) {
        const idx = cursor.get(src.channel) ?? src.pages.length;
        if (idx >= src.pages.length) continue;
        const p = src.pages[idx]!;
        if (p.stored) {
          const key = chatPageKey(src.channel, p.page);
          if (!cache.has(key)) toFetch.push(key);
        }
      }
      if (toFetch.length > 0) {
        const fetched = yield toFetch;
        for (const key of toFetch) cache.set(key, fetched.get(key) ?? []);
      }

      let anyLeft = false;
      if (citedForwardIdx >= 0) {
        const p = targetSource.pages[citedForwardIdx]!;
        const { oldestAt } = considerPage(targetSource, p.page, readPage(targetSource, p.page, p.stored));
        citedForwardIdx = oldestAt !== undefined && oldestAt > windowEnd! ? -1 : citedForwardIdx - 1;
        if (citedForwardIdx >= 0) anyLeft = true;
      }
      for (const src of activeSources) {
        let idx = cursor.get(src.channel) ?? src.pages.length;
        if (idx >= src.pages.length) continue;
        const p = src.pages[idx]!;
        const { newestAt } = considerPage(src, p.page, readPage(src, p.page, p.stored));
        const olderThanWindow = windowStart !== undefined && newestAt !== undefined && newestAt < windowStart;
        const done =
          src.channel === channel
            ? windowStart === undefined
              ? ownBefore.length >= REPORT_CONTEXT_MIN_BEFORE
              : olderThanWindow && ownBefore.length >= REPORT_CONTEXT_MIN_BEFORE
            : olderThanWindow;
        idx = done ? src.pages.length : idx + 1;
        cursor.set(src.channel, idx);
        if (idx < src.pages.length) anyLeft = true;
      }
      if (!anyLeft) break;
    }

    // Ensure at least the 10 newest visible messages before cited.seq in its own channel are included.
    ownBefore.sort((a, b) => b.seq - a.seq);
    for (const m of ownBefore.slice(0, REPORT_CONTEXT_MIN_BEFORE)) {
      inWindow.set(m.id, m);
    }
    inWindow.set(cited.id, cited);

    const context = [...inWindow.values()]
      .sort((a, b) => a.id - b.id)
      .map((m) => toContextMessage(m, m.id === cited.id, characterOf.get(m.from)));

    return { cited, context };
  })();
}
