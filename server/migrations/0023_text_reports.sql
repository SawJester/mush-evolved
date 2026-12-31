-- Reports of a joke or a post-it (#978). Append-only, like every migration. Staff only: nothing here reaches a player.

-- For `target_kind` 'joke' and 'post_it': which one it is in its game, its text after the filter, and when it was
-- written (Unix ms; `cycle` is the cycle it was written in). Null otherwise.
ALTER TABLE reports ADD COLUMN text_id TEXT;
ALTER TABLE reports ADD COLUMN text TEXT;
ALTER TABLE reports ADD COLUMN text_at INTEGER;

-- At most one report per (room, reporter, joke or post-it).
CREATE UNIQUE INDEX reports_dedup_text
  ON reports (room_id, reporter_account_id, target_kind, text_id)
  WHERE target_kind IN ('joke', 'post_it');
