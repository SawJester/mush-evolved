/**
 * The Tail Worker (#432, docs/ops/observability.md): a separate Worker (`server/tail/wrangler.jsonc`, one per
 * deployment) that Cloudflare hands each finished invocation of the game Worker, Durable Objects included
 * (`tail_consumers` in `server/wrangler.jsonc`). It runs after the invocation, off the request path.
 *
 * It forwards to Grafana Loki only:
 * - our `log.ts` lines at `error` and `warn`, re-checked here: a listed event and only `LogFields` keys of the right
 *   type, each string cut to `MAX_TEXT` characters;
 * - each uncaught exception's name (never its message or stack), with the entrypoint it came from;
 * - a heartbeat each time the daily cron runs, so a broken Tail Worker shows up as a missing heartbeat, not as quiet;
 * - a note when Cloudflare cut an invocation's logs (`truncated`), so lost lines are visible.
 *
 * Nothing else leaves Cloudflare: no IPs, URLs, headers, account IDs, other console output or exception text. Most
 * invocations leave nothing, and then it sends nothing.
 */

import { LOG_EVENTS, LOG_FIELD_TYPES, type Level } from "./log.ts";

export interface TailEnv {
  /** Loki's push endpoint (`vars`). */
  LOKI_URL: string;
  /** The `env` label: production, staging or test (`vars`). */
  DEPLOYMENT: string;
  /** Grafana Cloud's Loki user ID and a `logs:write` token, one per deployment (Worker secrets). */
  GRAFANA_USER?: string;
  GRAFANA_TOKEN?: string;
}

/** `message` is cut to this (#432); other strings are too, so no field can carry a long text. */
export const MAX_TEXT = 200;

type StreamLevel = Level | "info";

export interface Entry {
  level: StreamLevel;
  /** Milliseconds since the epoch. */
  time: number;
  line: Record<string, string | number>;
}

const EVENTS: ReadonlySet<string> = new Set(LOG_EVENTS);
const FIELD_TYPES: Readonly<Record<string, "string" | "number">> = LOG_FIELD_TYPES;
/** An exception's name or an entrypoint: an identifier (`TypeError`, `GameRoom`), nothing else. */
const IDENTIFIER = /^[A-Za-z_$][\w$]{0,63}$/;
/** Cloudflare's outcome codes (`ok`, `exception`, `exceededCpu`). */
const OUTCOME = /^[A-Za-z]{1,32}$/;

const identifier = (value: unknown): string => (typeof value === "string" && IDENTIFIER.test(value) ? value : "unknown");

/** One console call's text, if it was a single string (how `log.ts` writes). */
function text(message: unknown): string | null {
  if (typeof message === "string") return message;
  return Array.isArray(message) && message.length === 1 && typeof message[0] === "string" ? message[0] : null;
}

/** A `log.ts` line at `error` or `warn`, keeping only its whitelisted fields; null for anything else. */
export function parseLine(trace: Pick<TraceLog, "level" | "message">): Entry["line"] & { level: Level } | null {
  if (trace.level !== "error" && trace.level !== "warn") return null;
  const raw = text(trace.message);
  if (raw === null || !raw.startsWith("{")) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const { level, event, ...fields } = parsed as Record<string, unknown>;
  if (level !== trace.level || typeof event !== "string" || !EVENTS.has(event)) return null;
  const line: Entry["line"] & { level: Level } = { level: trace.level, event };
  for (const [key, value] of Object.entries(fields)) {
    const type = Object.hasOwn(FIELD_TYPES, key) ? FIELD_TYPES[key] : undefined;
    if (type === "string" && typeof value === "string") line[key] = value.slice(0, MAX_TEXT);
    else if (type === "number" && typeof value === "number" && Number.isFinite(value)) line[key] = value;
  }
  return line;
}

const isScheduled = (event: TraceItem["event"]): boolean => event !== null && "cron" in event;

/** What one batch of trace items forwards. */
export function entries(items: readonly TraceItem[]): Entry[] {
  const out: Entry[] = [];
  for (const item of items) {
    const at = item.eventTimestamp ?? Date.now();
    for (const log of item.logs) {
      const line = parseLine(log);
      if (line) {
        const { level, ...rest } = line;
        out.push({ level, time: log.timestamp, line: rest });
      }
    }
    for (const exception of item.exceptions) {
      out.push({ level: "error", time: exception.timestamp, line: { event: "uncaught_exception", errorName: identifier(exception.name), entrypoint: identifier(item.entrypoint ?? "default") } });
    }
    if (item.truncated) out.push({ level: "warn", time: at, line: { event: "logs_truncated", entrypoint: identifier(item.entrypoint ?? "default") } });
    if (isScheduled(item.event)) {
      out.push({ level: "info", time: at, line: { event: "heartbeat", outcome: OUTCOME.test(item.outcome) ? item.outcome : "unknown" } });
    }
  }
  return out;
}

/** Loki's push body: one stream per level, labelled `{ service, env, level }`. */
export function pushBody(list: readonly Entry[], deployment: string): string {
  const streams = new Map<StreamLevel, [string, string][]>();
  for (const { level, time, line } of list) {
    const values = streams.get(level) ?? [];
    values.push([`${Math.trunc(time)}000000`, JSON.stringify(line)]);
    streams.set(level, values);
  }
  return JSON.stringify({
    streams: [...streams].map(([level, values]) => ({ stream: { service: "mush2", env: deployment, level }, values })),
  });
}

export default {
  async tail(items, env) {
    const list = entries(items);
    if (list.length === 0 || !env.GRAFANA_USER || !env.GRAFANA_TOKEN) return;
    const response = await fetch(env.LOKI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Basic ${btoa(`${env.GRAFANA_USER}:${env.GRAFANA_TOKEN}`)}` },
      body: pushBody(list, env.DEPLOYMENT),
    });
    // Thrown so it shows in this Worker's own Issues view; the missing heartbeat raises the alert.
    if (!response.ok) throw new Error(`Loki push failed: ${response.status}`);
  },
} satisfies ExportedHandler<TailEnv>;
