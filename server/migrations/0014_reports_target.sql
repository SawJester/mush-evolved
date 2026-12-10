-- Reports against one account, newest first, for the staff dossier (#660, ReportStore.againstAccount). The other
-- report indexes lead with status, room or reporter, so without this one the dossier would scan every report.
CREATE INDEX reports_target ON reports (target_account_id, created_at);
