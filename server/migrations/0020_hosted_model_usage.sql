-- Neurons the hosted model used per UTC day (#954), shared by every game on a deployment so that together they stay under
-- one daily cap (server/src/hostedModel.ts). Only the test deployment has a hosted model; the table is empty elsewhere.
-- `spent` is 1 once Workers AI itself said the day's free allocation is gone. No player or game information.
CREATE TABLE hosted_model_usage (
  day TEXT PRIMARY KEY,
  neurons INTEGER NOT NULL DEFAULT 0,
  spent INTEGER NOT NULL DEFAULT 0
);
