-- Sanctions, appeals and disqualifications (#658; docs/plans/sanctions.md). Append-only, like every migration. Times
-- are Unix milliseconds. Nothing here reaches a PlayerView, a game socket, the record or a replay. The only SQL for
-- these tables is server/src/sanctionStore.ts.
--
-- `account_id` is nullable on all three (#310): deleting an account detaches its records instead of deleting them, so
-- unforgiven ones can be re-inherited through a retained login. `issued_by`, `revoked_by`, `resolved_by` and
-- `reversed_by` are staff accounts; null (with the time set) is the operator (ADMIN_TOKEN). They and `staff_note` are
-- staff-only and never leave staff routes.

-- One row per moderation action against an account. A ban that also kicks is one row with `kicked_room_id` set.
CREATE TABLE sanctions (
  id INTEGER PRIMARY KEY,
  account_id TEXT REFERENCES accounts (id) ON DELETE SET NULL,
  -- A SanctionKind (shared/src/sanctions.ts).
  kind TEXT NOT NULL,
  -- A code from CONDUCT_RULES (shared/src/sanctions.ts), checked on write, not here, so new codes need no migration.
  rule_code TEXT NOT NULL,
  -- Shown to the player.
  reason TEXT,
  -- Staff-only.
  staff_note TEXT,
  -- The game the violation happened in, if any (counts inactivity warnings per game).
  room_id TEXT,
  -- The game the player was kicked from, if any.
  kicked_room_id TEXT,
  -- A name reset's new name.
  reset_name TEXT,
  issued_by TEXT REFERENCES accounts (id),
  issued_at INTEGER NOT NULL,
  -- Bans only; null on a ban is permanent.
  expires_at INTEGER,
  -- Warnings only: when the player acknowledged it.
  acknowledged_at INTEGER,
  revoked_at INTEGER,
  revoked_by TEXT REFERENCES accounts (id),
  revoke_reason TEXT,
  revoked_via_appeal_id INTEGER
);
CREATE INDEX sanctions_account ON sanctions (account_id, issued_at);

-- A player's appeal of one of their sanctions. `message` is the player's own text, unfiltered, staff-only.
CREATE TABLE sanction_appeals (
  id INTEGER PRIMARY KEY,
  sanction_id INTEGER NOT NULL REFERENCES sanctions (id),
  account_id TEXT REFERENCES accounts (id) ON DELETE SET NULL,
  message TEXT NOT NULL,
  -- open | accepted | rejected | closed (the sanction was revoked directly while it was open)
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  resolved_by TEXT REFERENCES accounts (id),
  resolved_at INTEGER,
  resolution_note TEXT
);
-- At most one open appeal per sanction.
CREATE UNIQUE INDEX sanction_appeals_open ON sanction_appeals (sanction_id) WHERE status = 'open';
CREATE INDEX sanction_appeals_status ON sanction_appeals (status, created_at);

-- A disqualified game (seat and account_id null) or player in it (both set), for stats and glory.
CREATE TABLE disqualifications (
  id INTEGER PRIMARY KEY,
  room_id TEXT NOT NULL,
  seat TEXT,
  account_id TEXT REFERENCES accounts (id) ON DELETE SET NULL,
  sanction_id INTEGER REFERENCES sanctions (id),
  rule_code TEXT,
  reason TEXT,
  issued_by TEXT REFERENCES accounts (id),
  issued_at INTEGER NOT NULL,
  reversed_at INTEGER,
  reversed_by TEXT REFERENCES accounts (id),
  reverse_reason TEXT
);
-- At most one active whole-game disqualification per room, and one active one per seat.
CREATE UNIQUE INDEX disqualifications_game_active ON disqualifications (room_id) WHERE seat IS NULL AND reversed_at IS NULL;
CREATE UNIQUE INDEX disqualifications_seat_active ON disqualifications (room_id, seat) WHERE seat IS NOT NULL AND reversed_at IS NULL;
CREATE INDEX disqualifications_account ON disqualifications (account_id);
