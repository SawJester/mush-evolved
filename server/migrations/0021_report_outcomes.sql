-- Closing reports (#961). Append-only, like every migration. Staff only: nothing here reaches a player.

-- How a closed report was judged: 'upheld' or 'dismissed' (shared/src/reportQueue.ts REPORT_OUTCOMES). Null while open.
ALTER TABLE reports ADD COLUMN outcome TEXT;

-- Which sanctions a report led to, many to many. A lifted sanction keeps its rows.
CREATE TABLE report_sanctions (
  report_id INTEGER NOT NULL REFERENCES reports (id),
  sanction_id INTEGER NOT NULL REFERENCES sanctions (id),
  PRIMARY KEY (report_id, sanction_id)
) WITHOUT ROWID;
