-- The past-name search (#660) matches name_history by the same case-insensitive key as accounts.name_key. SQLite's
-- lower() folds only A-Z, so the key is copied from accounts.name_key (computed in JS) when a rename is recorded.
-- Existing rows get lower(old_name), which is only right for ASCII names; the databases are empty, so none are wrong.
ALTER TABLE name_history ADD COLUMN old_key TEXT NOT NULL DEFAULT '';
UPDATE name_history SET old_key = lower(old_name);
CREATE INDEX name_history_old_key ON name_history (old_key);
