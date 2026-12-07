-- Target room on staff_audit (#77): supports auditing room-scoped staff actions (replays, running ships, live games,
-- force-ends) alongside account-scoped ones, plus indexes for filtering by target account or room.

ALTER TABLE staff_audit ADD COLUMN target_room TEXT;
CREATE INDEX staff_audit_target_account ON staff_audit (target_account, at);
CREATE INDEX staff_audit_target_room ON staff_audit (target_room, at);
