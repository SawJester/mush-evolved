/**
 * The server's only log lines (#430, docs/ops/observability.md). Each is one JSON object on one line, which Workers Logs
 * stores as searchable fields. `event` is a fixed name and `fields` takes only the keys below, so game state, chat,
 * names, account IDs or tokens can't be passed by mistake: a new key is a deliberate change here, checked for leaks.
 */

/** Every event name. The Tail Worker (`tail.ts`, #432) forwards only lines whose event is listed here. */
export const LOG_EVENTS = [
  // Matchmaker
  "vote_read_failed",
  "boarding_failed",
  "resume_failed",
  "single_player_launch_failed",
  "voting_failed",
  "vote_close_failed",
  "vote_count_failed",
  // GameRoom
  "UNAVAILABLE",
  "setup_invalid",
  "leave_ship_failed",
  "kick_failed",
  "inactive_kick_failed",
  "rename_seat_failed",
  "standing_check_failed",
  "watch_clear_failed",
  "matchmaker_refresh_failed",
  "message_failed",
  "after_save_failed",
  "act_prepare_failed",
  "persist_failed",
  "view_failed",
  "free_accounts_failed",
  "list_finished_failed",
  "post_game_save_failed",
  "post_game_save_stuck",
  "post_game_blocks_reclaim",
  "record_ship_failed",
  "replay_copy_failed",
  "reclaim_failed",
  "clock_failed",
  "alarm_stuck",
  "chat_router_failed",
  "chat_export_missing",
  "chat_page_missing",
  "spectator_day_failed",
  "spectator_feed_failed",
  "spectator_login_failed",
  "bot_channel_failed",
  "bot_private_unreachable",
  "bot_chat_refused",
  "bot_social_refused",
  "bot_action_illegal",
  "bot_failed",
  "bot_memory_dropped",
  // Other modules
  "live_sanction_failed",
  "drop_vote_failed",
  "site_ban_check_failed",
  "model_call_failed",
  "hosted_model_off",
  "hosted_usage_failed",
  "seat_revoke_failed",
  "sweep_ask_failed",
  "retire_failed",
  "retire_disqualify_failed",
  "game_end_unreadable",
  "double_mush_odds_failed",
  // Operator test (adminRoutes.ts: POST /admin/test-errors, #432)
  "test_error",
  "test_warning",
] as const;

export type LogEvent = (typeof LOG_EVENTS)[number];

/** The keys a line may carry. Never add one that could hold game state, chat, a name, an account ID or a secret. */
export type LogFields = {
  /** The room's name (a ship's random id, or a matchmaker's language). */
  roomId?: string;
  language?: string;
  /** A seat's id: the seat itself, never what it is or plays. */
  seat?: string;
  /** An HTTP status (a model call's). */
  status?: number;
  attempt?: number;
  page?: number;
  stateVersion?: number;
  storedVersion?: number;
  /** A rule error's code (`"illegal_action"`), from `error` below only when it is a bare code. */
  code?: string;
  /** What kind of input or message (`"chat"`, `"createChannel"`), never its content. */
  kind?: string;
  /** A caught error's name. */
  errorName?: string;
  /** A caught infrastructure error's message (D1, R2, an RPC, a model call's own message). Never a rules error's. */
  message?: string;
};

const TEXT = "string";
const NUMBER = "number";
/** Each `LogFields` key's type, for the Tail Worker's re-check (#432). A key missing here fails to compile. */
export const LOG_FIELD_TYPES = {
  roomId: TEXT,
  language: TEXT,
  seat: TEXT,
  status: NUMBER,
  attempt: NUMBER,
  page: NUMBER,
  stateVersion: NUMBER,
  storedVersion: NUMBER,
  code: TEXT,
  kind: TEXT,
  errorName: TEXT,
  message: TEXT,
} as const satisfies { [K in keyof Required<LogFields>]: Required<LogFields>[K] extends string ? "string" : "number" };

export type Level = "warn" | "error";

/** A rule error is a snake_case code; anything else is replaced, so free text can't reach the log through `code`. */
const CODE = /^[a-z][a-z0-9_]*$/;

function line(level: Level, event: LogEvent, fields: LogFields): string {
  const safe: LogFields = fields.code !== undefined && !CODE.test(fields.code) ? { ...fields, code: "not_a_code" } : fields;
  return JSON.stringify({ level, event, ...safe });
}

export function logWarn(event: LogEvent, fields: LogFields = {}): void {
  console.warn(line("warn", event, fields));
}

export function logError(event: LogEvent, fields: LogFields = {}): void {
  console.error(line("error", event, fields));
}

/** The name and message of an infrastructure failure (D1, R2, an RPC). Not for errors that could quote game state. */
export function failure(e: unknown): Pick<LogFields, "errorName" | "message"> {
  return e instanceof Error ? { errorName: e.name, message: e.message } : { errorName: typeof e };
}

/** Only the name: for errors whose message could carry a request or a player's text (a model call's). */
export function failureName(e: unknown): Pick<LogFields, "errorName"> {
  return { errorName: e instanceof Error ? e.name : typeof e };
}

/**
 * A snapshot that doesn't load: the message up to its first ": ". A normalizer's "Player.role unknown: …" names the
 * stored value after it, which is game state; the path before it is what the operator needs.
 */
export function snapshotFailure(e: unknown): Pick<LogFields, "errorName" | "message"> {
  return e instanceof Error ? { errorName: e.name, message: e.message.split(": ")[0] } : { errorName: typeof e };
}
