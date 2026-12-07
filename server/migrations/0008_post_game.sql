-- Post-game commentary and upvotes (#634): kept permanently with the finished game, written by the room alongside the
-- finished-game listing (for submissions made before the game ended/listed) and on each later submission.
-- Who upvoted whom is stored by seat; joining `game_upvotes` to `game_players.account_id` gives upvotes per account
-- for profiles. Public routes send only `commentary` and the count of upvotes received, never who upvoted whom or
-- account IDs.

ALTER TABLE game_players ADD COLUMN commentary TEXT;

CREATE TABLE game_upvotes (
  room_id TEXT NOT NULL REFERENCES games (room_id),
  from_seat TEXT NOT NULL,
  to_seat TEXT NOT NULL,
  PRIMARY KEY (room_id, from_seat, to_seat)
);
CREATE INDEX game_upvotes_to ON game_upvotes (room_id, to_seat);
