-- The finished-games list's glory and day length: each seat's final glory score on `game_players` and the ship's cycles
-- per day on `games`, so the list can show glory and how many days a game lasted. NULL for games recorded before this
-- migration (and glory NULL for staff-retired ships), which the list shows without glory and counts days at 8 cycles.

ALTER TABLE games ADD COLUMN cycles_per_day INTEGER;
ALTER TABLE game_players ADD COLUMN glory INTEGER;
