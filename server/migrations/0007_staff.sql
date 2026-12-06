-- Staff grants and their audit log (#352). Append-only, like every migration. Times are Unix milliseconds.
-- Nothing here reaches a PlayerView.

-- What an account was granted: a staff role (shared/src/staff.ts STAFF_ROLES) and, later, player grants such as
-- streamer status (#350). Revoking sets revoked_at and keeps the row, so the history stays. A null granted_by or
-- revoked_by (with the time set) is the operator (ADMIN_TOKEN).
CREATE TABLE grants (
  id INTEGER PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  kind TEXT NOT NULL,
  granted_by TEXT REFERENCES accounts (id),
  granted_at INTEGER NOT NULL,
  grant_reason TEXT,
  revoked_by TEXT REFERENCES accounts (id),
  revoked_at INTEGER,
  revoke_reason TEXT
);
-- At most one active grant of each kind per account.
CREATE UNIQUE INDEX grants_active ON grants (account_id, kind) WHERE revoked_at IS NULL;
CREATE INDEX grants_kind ON grants (kind, revoked_at);

-- Votes to revoke a grant that takes more than one (an admin: ADMIN_REVOKE_VOTES). Kept after the revocation.
CREATE TABLE revoke_votes (
  grant_id INTEGER NOT NULL REFERENCES grants (id),
  voter_id TEXT NOT NULL REFERENCES accounts (id),
  reason TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (grant_id, voter_id)
);

-- Every staff command that ran (#77 will show it): who, under which permission (or `operator:<command>`), on whom,
-- what came of it. Written in the same batch as the command's own writes. A null actor_id is the operator.
CREATE TABLE staff_audit (
  id INTEGER PRIMARY KEY,
  actor_id TEXT REFERENCES accounts (id),
  action TEXT NOT NULL,
  target_account TEXT,
  grant_id INTEGER,
  outcome TEXT NOT NULL,
  detail TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX staff_audit_at ON staff_audit (at);
CREATE INDEX staff_audit_actor ON staff_audit (actor_id, at);
