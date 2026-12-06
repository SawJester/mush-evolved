-- Join cooldown (#627): leaving a multiplayer ship during pre-selection keeps the account from boarding another until
-- this time (Unix milliseconds), so the queue can't be churned. Null when there is none. Append-only, like every
-- migration.

ALTER TABLE accounts ADD COLUMN join_cooldown_until INTEGER;
