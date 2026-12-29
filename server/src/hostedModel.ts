// The hosted model of the test deployment (#954): Llama 3.3 on Cloudflare Workers AI, for single player's bots. The one
// exception to "no hosted default" (owner, 2026-12-28); staging and production have none. Every call is reserved against
// a daily cap in D1 that all games share, kept below the free allocation. Without a reservation no call is made.
//
// Never log a prompt or a reply here, nor an error's message: it could carry the request.

import type { SqlDatabase } from "./accountStore.ts";
import { failureName, logWarn } from "./log.ts";
import { HostedModelOff, MAX_TOKENS, ModelError, type ChatTurn, type HostedModel } from "./model.ts";

export const HOSTED_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/** What Workers AI gives an account free each day, reset at 00:00 UTC. The configured cap must be below it. */
const FREE_NEURONS_PER_DAY = 10_000;
/** HOSTED_MODEL's price (developers.cloudflare.com/workers-ai/platform/pricing, read 2026-12-29). */
const NEURONS_PER_INPUT_TOKEN = 26_668 / 1_000_000;
const NEURONS_PER_OUTPUT_TOKEN = 204_805 / 1_000_000;
/** More than the tokens the chat template adds around each message. */
const TEMPLATE_TOKENS_PER_TURN = 64;

/**
 * How long bots play scripted before the hosted model is tried again, when the usage can't be read or written or a call
 * first doesn't fit under the cap. Longer than any call lasts, so reservations held at the time are settled by then.
 */
const USAGE_RETRY_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Workers AI's own error codes (developers.cloudflare.com/workers-ai/platform/errors). */
const ALLOCATION_SPENT = 3036;
const OUT_OF_CAPACITY = 3040;
/** Asking again won't help: a bad request, no such model, or an account that may not use it. */
const REFUSALS = new Set([3003, 3006, 3023, 3041, 3042, 5005, 5007, 5016, 5018, 5019, 5028, 5035]);

/** The UTC day, as `hosted_model_usage.day` stores it. */
const utcDay = (at: number): string => new Date(at).toISOString().slice(0, 10);

/** When `day`'s cap resets. From the day a call was counted on, not the clock: a call can end after midnight. */
const endOfDay = (day: string): number => Date.parse(day) + DAY_MS;

export function neuronsFor(inputTokens: number, outputTokens: number): number {
  return Math.ceil(inputTokens * NEURONS_PER_INPUT_TOKEN + outputTokens * NEURONS_PER_OUTPUT_TOKEN);
}

/** The most a call can cost: a token is at least one byte of the prompt, and the reply stops at MAX_TOKENS. */
export function worstCaseNeurons(turns: readonly ChatTurn[]): number {
  const encoder = new TextEncoder();
  const promptBytes = turns.reduce((sum, turn) => sum + encoder.encode(turn.content).length, 0);
  return neuronsFor(promptBytes + turns.length * TEMPLATE_TOKENS_PER_TURN, MAX_TOKENS);
}

/** The day's use, in D1 so that every game shares it and a restart or deploy doesn't refill it. */
export class HostedUsageStore {
  constructor(private db: SqlDatabase) {}

  /** Adds `neurons` to the day if they fit under `cap`. One statement, so simultaneous games can't pass the cap together. */
  async reserve(day: string, neurons: number, cap: number): Promise<boolean> {
    if (neurons > cap) return false;
    const row = await this.db
      .prepare(
        `INSERT INTO hosted_model_usage (day, neurons) VALUES (?, ?)
         ON CONFLICT (day) DO UPDATE SET neurons = neurons + excluded.neurons
         WHERE spent = 0 AND neurons + excluded.neurons <= ?
         RETURNING neurons`,
      )
      .bind(day, neurons, cap)
      .first();
    return row !== null;
  }

  /** Replaces a reservation with what the call really cost. */
  async settle(day: string, reserved: number, actual: number): Promise<void> {
    await this.db
      .prepare("UPDATE hosted_model_usage SET neurons = neurons + ? WHERE day = ?")
      .bind(actual - reserved, day)
      .run();
  }

  /** Workers AI says the allocation is gone: nothing more is reserved that day, by any game. */
  async markSpent(day: string): Promise<void> {
    await this.db
      .prepare("INSERT INTO hosted_model_usage (day, spent) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET spent = 1")
      .bind(day)
      .run();
  }
}

/** The part of the `AI` binding used here. */
export interface AiRunner {
  run(model: typeof HOSTED_MODEL, inputs: { messages: ChatTurn[]; max_tokens: number }, options: { signal: AbortSignal }): Promise<unknown>;
}

interface AiReply {
  response?: unknown;
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
}

/** Workers AI errors read "3036: You have used up ...": the code, or null. */
function errorCode(e: unknown): number | null {
  const code = e instanceof Error ? /\b(\d{4}): /.exec(e.message)?.[1] : undefined;
  return code === undefined ? null : Number(code);
}

/** What a reply cost, or null if it didn't say. */
function reportedNeurons(reply: AiReply): number | null {
  const input = reply.usage?.prompt_tokens;
  const output = reply.usage?.completion_tokens;
  return typeof input === "number" && typeof output === "number" ? neuronsFor(input, output) : null;
}

/** The reply's text. Workers AI parses a reply that is JSON, so a bare "3" arrives as a number. */
function replyText(reply: AiReply): string {
  const { response } = reply;
  if (typeof response === "string") return response;
  return typeof response === "number" ? String(response) : "";
}

export class WorkersAiModel implements HostedModel {
  /** The first call that didn't fit under the cap since one last did, or null. */
  private refusedSince: { day: string; at: number } | null = null;

  constructor(
    private ai: AiRunner,
    private usage: HostedUsageStore,
    private dailyCap: number,
  ) {}

  async complete(turns: ChatTurn[], signal: AbortSignal): Promise<string> {
    const day = utcDay(Date.now());
    const reserved = worstCaseNeurons(turns);
    await this.reserve(day, reserved);
    // The usage check may have outlasted the timeout: the reservation stands, and no call is made.
    if (signal.aborted) throw new ModelError(null, "timeout");
    let reply: AiReply;
    try {
      reply = ((await this.ai.run(HOSTED_MODEL, { messages: turns, max_tokens: MAX_TOKENS }, { signal })) ?? {}) as AiReply;
    } catch (e) {
      throw await this.failure(e, signal, day, reserved);
    }
    // With no usage reported, the reservation stands.
    const actual = reportedNeurons(reply);
    if (actual !== null) await this.settle(day, reserved, actual);
    return replyText(reply);
  }

  private async reserve(day: string, neurons: number): Promise<void> {
    let fits: boolean;
    try {
      fits = await this.usage.reserve(day, neurons, this.dailyCap);
    } catch (e) {
      logWarn("hosted_usage_failed", failureName(e));
      throw new HostedModelOff(Date.now() + USAGE_RETRY_MS, "usage unavailable");
    }
    if (!fits) throw new HostedModelOff(this.capOffUntil(day), "daily cap");
    this.refusedSince = null;
  }

  /**
   * How long a call that doesn't fit turns the model off. Calls under way hold their worst case, far above what they
   * cost, so the first refusal may pass: try again shortly. Still refused after that, the day is taken as spent.
   */
  private capOffUntil(day: string): number {
    const now = Date.now();
    if (this.refusedSince?.day !== day) this.refusedSince = { day, at: now };
    const retried = now - this.refusedSince.at >= USAGE_RETRY_MS;
    return retried ? endOfDay(day) : now + USAGE_RETRY_MS;
  }

  /** A failed write leaves the count too high, never too low, so the reply is still used. */
  private async settle(day: string, reserved: number, actual: number): Promise<void> {
    try {
      await this.usage.settle(day, reserved, actual);
    } catch (e) {
      logWarn("hosted_usage_failed", failureName(e));
    }
  }

  /**
   * What a failed call means for the bots. Only a call turned away (for capacity, or refused) gets its reservation
   * back: any other may have run (a timeout), so it stays counted.
   */
  private async failure(e: unknown, signal: AbortSignal, day: string, reserved: number): Promise<Error> {
    const code = errorCode(e);
    if (code === ALLOCATION_SPENT) {
      try {
        await this.usage.markSpent(day);
      } catch (writeError) {
        logWarn("hosted_usage_failed", failureName(writeError));
      }
      return new HostedModelOff(endOfDay(day), "allocation spent");
    }
    const refused = code !== null && REFUSALS.has(code);
    if (refused || code === OUT_OF_CAPACITY) await this.settle(day, reserved, 0);
    if (refused) return new HostedModelOff(endOfDay(day), `refused ${code}`);
    if (signal.aborted) return new ModelError(null, "timeout");
    return new ModelError(null, code === null ? "workers ai failed" : `workers ai ${code}`);
  }
}

/**
 * This deployment's hosted model, or null. It takes the test deployment, its `AI` binding and a cap below the free
 * allocation (`HOSTED_MODEL_DAILY_NEURONS`), so neither a copied binding nor a copied setting turns it on elsewhere.
 */
export function hostedModelFor(env: { DEPLOYMENT?: string; AI?: unknown; HOSTED_MODEL_DAILY_NEURONS?: string; DB: SqlDatabase }): HostedModel | null {
  if (env.DEPLOYMENT !== "test" || !env.AI) return null;
  const cap = Number(env.HOSTED_MODEL_DAILY_NEURONS);
  if (!(cap > 0 && cap < FREE_NEURONS_PER_DAY)) return null;
  return new WorkersAiModel(env.AI as AiRunner, new HostedUsageStore(env.DB), cap);
}
