-- Public account IDs (#805): the permanent ID in a player's public profile link, 24 random hex characters. It says
-- nothing about the account, and the internal accounts.id still never leaves the server on a public route.
--
-- The trigger is the only thing that sets it for a new account. Migrations run before the new Worker is live, and a
-- rollback keeps the schema, so a Worker that doesn't know the column can still create accounts. Never null once the
-- insert is done; SQLite can't add a NOT NULL column without a constant default. Append-only, like every migration.
ALTER TABLE accounts ADD COLUMN public_id TEXT;
UPDATE accounts SET public_id = lower(hex(randomblob(12)));
CREATE UNIQUE INDEX accounts_public_id ON accounts (public_id);

CREATE TRIGGER accounts_set_public_id AFTER INSERT ON accounts WHEN NEW.public_id IS NULL
BEGIN
  UPDATE accounts SET public_id = lower(hex(randomblob(12))) WHERE id = NEW.id;
END;
