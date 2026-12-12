-- Double Mush odds (#688): the account's private setting to enter its name twice in the Mush draw (the draw is #689,
-- the room reading it #690). 0 off (the default), 1 on. Read only for the account itself and the room's draw; never
-- in a view.
ALTER TABLE accounts ADD COLUMN double_mush_odds INTEGER NOT NULL DEFAULT 0;
