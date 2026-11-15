CREATE INDEX presence_history_retention ON machine_presence_history(julianday(sampled_at));
