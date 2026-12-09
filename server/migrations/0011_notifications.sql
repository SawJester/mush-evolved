-- Site notifications (#22). Append-only, like every migration. Times are Unix milliseconds.
-- Nothing here reaches a PlayerView, a game socket, the record or a replay; only the account's own session reads it.
--
-- A notice is a kind and its parameters, never text: the client renders it in the player's language
-- (shared/src/notifications.ts). Notices are kept and marked read, never dismissed; retention is #132.
-- They go with their account (#310), hence the cascade.

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  -- A NotificationKind (shared/src/notifications.ts).
  kind TEXT NOT NULL,
  -- JSON, typed per kind; checked again on read.
  params TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  -- Null while unread.
  read_at INTEGER
);

-- The account's list, newest first.
CREATE INDEX notifications_account ON notifications (account_id, id DESC);

-- The unread count on every /api/me: reads only unread rows, usually none.
CREATE INDEX notifications_unread ON notifications (account_id) WHERE read_at IS NULL;
