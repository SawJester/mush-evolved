-- Player and message reports (#74). Append-only, like every migration. Times are Unix milliseconds.
-- Nothing here reaches a PlayerView or a public route.
--
-- Schema leaves room for reporting a whole game later (`target_kind = 'game'`, with `target_account_id` and
-- `target_seat` nullable).
--
-- Deduplication: a repeat report from the same reporter on the same target is dropped silently and does not count
-- toward the 10-per-day cap. Two partial unique indexes enforce this atomically:
-- - one player report per (room_id, reporter_account_id, target_account_id)
-- - one message report per (room_id, reporter_account_id, message_id)
--
-- Retention (#74, #132): a game with any open report (`status = 'open'`) must be kept until all its reports are
-- closed; `reports_open_room` makes checking open reports by room instant.

CREATE TABLE reports (
  id INTEGER PRIMARY KEY,
  room_id TEXT NOT NULL,
  reporter_account_id TEXT NOT NULL REFERENCES accounts (id),
  -- 'player', 'message' (and later 'game').
  target_kind TEXT NOT NULL,
  -- Reported account (nullable only for future 'game' reports).
  target_account_id TEXT REFERENCES accounts (id),
  -- Reported seat in the game (nullable only for future 'game' reports).
  target_seat TEXT,
  -- For 'message' reports: the game-wide ChatMessage.id, channel, and per-channel seq. Null otherwise.
  message_id INTEGER,
  channel TEXT,
  message_seq INTEGER,
  -- Short fixed reason ID (shared/src/playerReports.ts REPORT_REASONS).
  reason TEXT NOT NULL,
  -- Optional free-text note, capped at 500 chars, NOT chat-filtered (moderators only).
  note TEXT,
  -- Optional 1-based cycle on player reports, or the cited message's cycle on message reports.
  cycle INTEGER,
  -- JSON array of ReportContextMessage for 'message' reports (post-filter text only; never raw text). Null otherwise.
  context_json TEXT,
  -- 'open' or 'closed'.
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  closed_at INTEGER,
  closed_by TEXT REFERENCES accounts (id)
);

-- Deduplication: at most one player report per (room, reporter, target_account),
-- and at most one message report per (room, reporter, message_id).
CREATE UNIQUE INDEX reports_dedup_player
  ON reports (room_id, reporter_account_id, target_account_id)
  WHERE target_kind = 'player';

CREATE UNIQUE INDEX reports_dedup_message
  ON reports (room_id, reporter_account_id, message_id)
  WHERE target_kind = 'message';

-- Rolling 24-hour cap check per reporter (10 reports/day).
CREATE INDEX reports_reporter_created
  ON reports (reporter_account_id, created_at);

-- Grouping on read by (room_id, target_account_id) and moderator queue filtering by status.
CREATE INDEX reports_group
  ON reports (status, room_id, target_account_id, created_at DESC);

-- Retention check (#74, #132): games with any open report cannot be deleted.
CREATE INDEX reports_open_room
  ON reports (room_id)
  WHERE status = 'open';
