-- Gameplay statistics in the finished-game record (#568): the ship's whole `shipStats` map on `games` and each seat's
-- whole `stats` map on `game_players` (by seat, the mind, so a Transfer keeps them with the player), as JSON objects
-- of stat id -> number. NULL for staff-retired ships and for games recorded before this migration, so "not recorded"
-- differs from "recorded, all zero". Served only by `GET /api/games/<id>/stats`, never by the list.

ALTER TABLE games ADD COLUMN ship_stats TEXT;
ALTER TABLE game_players ADD COLUMN stats TEXT;
