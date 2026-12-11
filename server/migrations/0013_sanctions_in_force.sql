-- The sanctions that can still decide an account's standing (#659): unrevoked bans (expired ones too; the expiry is
-- checked in code) and unrevoked warnings not yet acknowledged. The standing check on every join, resume and vote reads
-- only these, so an account with nothing in force reads no rows, however long its record. The WHERE clause must match
-- IN_FORCE in server/src/sanctionStore.ts term for term, or SQLite won't use the index.
CREATE INDEX sanctions_in_force ON sanctions (account_id)
  WHERE revoked_at IS NULL AND (kind IN ('game_ban', 'site_ban') OR (kind IN ('warning', 'inactivity_warning') AND acknowledged_at IS NULL));
