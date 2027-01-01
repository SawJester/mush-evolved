// Copies a finished game's history from the room's storage to R2 (#336; the format is shared/src/replayChunks.ts, the
// bucket setup docs/ops/r2.md). The replay is served only from R2 (#337), so the room is never woken to show one.
//
// Keys depend only on the game, so a retry writes the same objects again: idempotent with nothing read first and no
// progress to store. Each chunk is written as soon as the next one starts, while paging through the record, so the
// whole record is never in memory at once. Moderator-only data (`moderation.json`, #339, #157) goes before the index,
// and the index goes last: a copy without one is incomplete.

import {
  blankStepNames,
  ChunkBuilder,
  HISTORY_VERSION,
  replayIndex,
  replayKeys,
  type BlockedText,
  type ChatMessage,
  type RateLimitCount,
  type ReplayChunk,
  type ReplayIndex,
  type RecordedInput,
  type ReplayMeta,
  type ReplayModeration,
  type PlayerId,
  type SeatHolder,
} from "@mush2/shared";

/** The part of R2 the copy uses. */
export type ReplayBucket = Pick<R2Bucket, "put">;

/** The part of R2 the integrity check before deleting room storage uses (#339). */
export type ReplayVerifyBucket = Pick<R2Bucket, "get" | "head">;

/** The part of Durable Object storage the copy reads. */
export interface RecordSource {
  list(options: { prefix: string; startAfter?: string; limit: number }): Promise<Map<string, unknown>>;
}

/** Record entries read per storage call. Each holds ~300 B, a cycle's full copy ~100-200 KB. */
const PAGE = 100;

/** Zero-padded record keys (GameRoom's `inputKey`): the sequence number after the prefix. */
const INPUT_PREFIX = "input:";
const BLOCKED_PREFIX = "blocked:";
/** Sealed chat pages (`chatPageKey`: `chat:<channel>:<page>`). */
const CHAT_PREFIX = "chat:";
/** GameRoom's `accountKey` (a seat's first account) and `holderKey` (a takeover, #531, zero-padded like `input:`). */
const ACCOUNT_PREFIX = "account:";
const HOLDER_PREFIX = "holder:";

/** Every entry under `prefix`, a page at a time, in key order. */
async function listAll(storage: RecordSource, prefix: string, each: (key: string, value: unknown) => void): Promise<void> {
  let startAfter: string | undefined;
  for (;;) {
    const page = await storage.list({ prefix, ...(startAfter !== undefined && { startAfter }), limit: PAGE });
    for (const [key, value] of page) {
      each(key, value);
      startAfter = key;
    }
    if (page.size < PAGE) break;
  }
}

/** Gzipped with the built-in stream (no dependency), stored with `contentEncoding` so it can go to a browser as is. */
async function gzip(text: string): Promise<ArrayBuffer> {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
}

async function putChunk(bucket: ReplayBucket, roomId: string, n: number, chunk: ReplayChunk): Promise<void> {
  await bucket.put(replayKeys.chunk(roomId, n), await gzip(JSON.stringify(chunk.entries)), {
    httpMetadata: { contentType: "application/json", contentEncoding: "gzip" },
  });
}

/** What `copyReplay` wrote: the index and how many `blocked:*` entries went into `moderation.json`. */
export interface ReplayCopyResult {
  index: ReplayIndex;
  blockedCount: number;
}

/**
 * Writes every chunk, `chat.json.gz` (#606: every moderated chat message from stored pages and `tailChat`),
 * `moderation.json` (#339, #157), then the index, and returns the index and blocked-text count. A resolved `put`
 * counts as confirmed; any failure throws, and the caller tries the whole copy again.
 */
export async function copyReplay(
  storage: RecordSource,
  bucket: ReplayBucket,
  meta: ReplayMeta,
  tailChat: readonly ChatMessage[] = [],
): Promise<ReplayCopyResult> {
  const builder = new ChunkBuilder();
  const infos: ReplayChunk["info"][] = [];
  const raw: Record<number, string> = {};
  const rawByInput: Record<number, string> = {};
  /** Each seat's first `join` input (its seq and time), the start of its first holder (#531). */
  const firstJoins: Record<PlayerId, { seq: number; at: number }> = {};
  const flush = async (chunk: ReplayChunk | null) => {
    if (!chunk) return;
    await putChunk(bucket, meta.roomId, infos.length, chunk);
    infos.push(chunk.info);
  };
  let startAfter: string | undefined;
  for (;;) {
    const page = await storage.list({ prefix: INPUT_PREFIX, ...(startAfter !== undefined && { startAfter }), limit: PAGE });
    for (const [key, value] of page) {
      const seq = Number(key.slice(INPUT_PREFIX.length));
      const recorded = value as RecordedInput;
      // Entries recorded before #968 still hold account names, and the files are public.
      const history = recorded.history && blankStepNames(recorded.history);
      await flush(builder.add(seq, { at: recorded.at, history }));
      if (recorded.input.type === "join") firstJoins[recorded.input.seat.id] ??= { seq, at: recorded.at };
      if (recorded.raw !== undefined) {
        if (recorded.chatId !== undefined) raw[recorded.chatId] = recorded.raw;
        else rawByInput[seq] = recorded.raw;
      }
      startAfter = key;
    }
    if (page.size < PAGE) break;
  }
  await flush(builder.finish());

  const blocked: BlockedText[] = [];
  await listAll(storage, BLOCKED_PREFIX, (_, value) => blocked.push(value as BlockedText));
  // Who held each seat when (#531): its first account from its first join, then each takeover.
  const holders: SeatHolder[] = [];
  await listAll(storage, ACCOUNT_PREFIX, (key, value) => {
    const seat = key.slice(ACCOUNT_PREFIX.length);
    const join = firstJoins[seat];
    if (join) holders.push({ seat, accountId: value as string, fromSeq: join.seq, at: join.at });
  });
  await listAll(storage, HOLDER_PREFIX, (key, value) => {
    const { seat, accountId, at } = value as Omit<SeatHolder, "fromSeq">;
    holders.push({ seat, accountId, fromSeq: Number(key.slice(HOLDER_PREFIX.length)), at });
  });
  holders.sort((a, b) => a.fromSeq - b.fromSeq);
  const moderation: ReplayModeration = {
    v: HISTORY_VERSION,
    roomId: meta.roomId,
    raw,
    rawByInput,
    blocked,
    holders,
    rateLimited: [...(meta.rateLimited ?? [])],
  };
  await bucket.put(replayKeys.moderation(meta.roomId), JSON.stringify(moderation), {
    httpMetadata: { contentType: "application/json" },
  });

  await copyReplayChat(storage, bucket, meta.roomId, tailChat);

  const index = replayIndex(meta, infos);
  await bucket.put(replayKeys.index(meta.roomId), JSON.stringify(index), { httpMetadata: { contentType: "application/json" } });
  return { index, blockedCount: blocked.length };
}

function sameRateLimited(a: readonly RateLimitCount[], b: readonly RateLimitCount[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((entry, i) => {
    const other = b[i]!;
    return entry.seat === other.seat && entry.accountId === other.accountId && entry.count === other.count;
  });
}

/** What `updateReplayModeration` did: whether R2 was written, what the file now holds, and the `blocked:*` count in room storage. */
export interface ModerationUpdateResult {
  updated: boolean;
  moderation: ReplayModeration;
  blockedCount: number;
}

/**
 * Merges `blocked:*` entries recorded after the last copy (`seq >= copiedBlocked`) and any newer `rateLimited` counts
 * into the existing `moderation.json` in R2 (#972). Leaves `raw`, `rawByInput`, `holders` and already-copied `blocked`
 * entries untouched so text removed by staff (#969) is never brought back. Skips the write when nothing changed.
 */
export async function updateReplayModeration(
  storage: RecordSource,
  bucket: ReplayBucket,
  roomId: string,
  existing: ReplayModeration,
  rateLimited: readonly RateLimitCount[],
  copiedBlocked: number | null,
): Promise<ModerationUpdateResult> {
  const blocked: BlockedText[] = [];
  await listAll(storage, BLOCKED_PREFIX, (_, value) => blocked.push(value as BlockedText));
  const alreadyCopied = copiedBlocked ?? existing.blocked.length;
  const added = blocked.slice(alreadyCopied);
  const rateChanged = !sameRateLimited(existing.rateLimited ?? [], rateLimited);
  if (added.length === 0 && !rateChanged) return { updated: false, moderation: existing, blockedCount: blocked.length };
  const next: ReplayModeration = {
    ...existing,
    blocked: [...existing.blocked, ...added],
    // Copied, since the room counts up in place: the next comparison must see hits that arrive during the write.
    rateLimited: rateLimited.map((entry) => ({ ...entry })),
  };
  await bucket.put(replayKeys.moderation(roomId), JSON.stringify(next), {
    httpMetadata: { contentType: "application/json" },
  });
  return { updated: true, moderation: next, blockedCount: blocked.length };
}

/**
 * Writes `chat.json.gz` (#606): every moderated message of the game, from the stored sealed pages and the state's
 * `tailChat`, deduplicated by id, in `id` order. Raw text stays in `moderation.json`; nothing here goes beyond what the
 * replay chunks already hold. Also run alone before reclaiming a room copied before the chat file existed.
 */
export async function copyReplayChat(storage: RecordSource, bucket: ReplayBucket, roomId: string, tailChat: readonly ChatMessage[]): Promise<void> {
  const chatById = new Map<number, ChatMessage>();
  await listAll(storage, CHAT_PREFIX, (_, value) => {
    for (const m of value as ChatMessage[]) chatById.set(m.id, m);
  });
  for (const m of tailChat) chatById.set(m.id, m);
  const chat = [...chatById.values()].sort((a, b) => a.id - b.id);
  await bucket.put(replayKeys.chat(roomId), await gzip(JSON.stringify(chat)), {
    httpMetadata: { contentType: "application/json", contentEncoding: "gzip" },
  });
}

/** Thrown by `verifyReplay` when R2's chunk input total does not match the room's `inputs` count. */
export class ReplayInputCountError extends Error {
  constructor(
    public readonly actual: number,
    public readonly expected: number,
  ) {
    super(`Replay chunk input count ${actual} does not match ${expected}`);
    this.name = "ReplayInputCountError";
  }
}

/** Thrown by `verifyReplay` when an object the replay needs is not in R2 (e.g. the bucket lost it, or was swapped). */
export class ReplayMissingError extends Error {
  constructor(public readonly key: string) {
    super(`Missing ${key}`);
    this.name = "ReplayMissingError";
  }
}

/**
 * Verifies R2 holds the full replay (`index.json`, every chunk it lists summing to `inputs`, `chat.json.gz`, and
 * `moderation.json`) before room storage is deleted (#339, #606), returning the verified `moderation.json`. Throws if
 * anything is missing or mismatched.
 */
export async function verifyReplay(bucket: ReplayVerifyBucket, roomId: string, inputs: number): Promise<ReplayModeration> {
  const indexObj = await bucket.get(replayKeys.index(roomId));
  if (!indexObj) throw new ReplayMissingError(replayKeys.index(roomId));
  const index = await indexObj.json<ReplayIndex>();
  if (index.roomId !== roomId) throw new Error(`Mismatched roomId in ${replayKeys.index(roomId)}`);
  const totalInputs = index.chunks.reduce((n, c) => n + c.inputs, 0);
  if (totalInputs !== inputs) throw new ReplayInputCountError(totalInputs, inputs);
  for (let n = 0; n < index.chunks.length; n++) {
    if (!(await bucket.head(replayKeys.chunk(roomId, n)))) throw new ReplayMissingError(replayKeys.chunk(roomId, n));
  }
  if (!(await bucket.head(replayKeys.chat(roomId)))) throw new ReplayMissingError(replayKeys.chat(roomId));
  const modObj = await bucket.get(replayKeys.moderation(roomId));
  if (!modObj) throw new ReplayMissingError(replayKeys.moderation(roomId));
  const mod = await modObj.json<ReplayModeration>();
  if (mod.roomId !== roomId) throw new Error(`Mismatched roomId in ${replayKeys.moderation(roomId)}`);
  return mod;
}
