-- Aggregate response attempts only. Never infer online clients or traffic.
-- Writers must guard current authorization in the same transaction.
CREATE TABLE source_usage_summaries (
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  first_distributed_at INTEGER NOT NULL CHECK(first_distributed_at >= 0),
  last_distributed_at INTEGER NOT NULL CHECK(last_distributed_at >= first_distributed_at),
  distribution_count INTEGER NOT NULL CHECK(distribution_count > 0),
  PRIMARY KEY(source_id, member_id)
);
