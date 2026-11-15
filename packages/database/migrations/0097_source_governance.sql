CREATE TABLE source_governance (
 source_id TEXT PRIMARY KEY REFERENCES sources(id),
 state TEXT NOT NULL CHECK(state IN ('quarantined','review','clear')),
 reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
 snapshot_id TEXT NOT NULL,
 updated_by TEXT NOT NULL REFERENCES members(id),
 updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER source_governance_quarantine_lock BEFORE UPDATE OF refresh_paused,distribution_paused ON sources
WHEN (NEW.refresh_paused=0 OR NEW.distribution_paused=0) AND EXISTS(SELECT 1 FROM source_governance g WHERE g.source_id=NEW.id AND g.state='quarantined')
BEGIN SELECT RAISE(ABORT,'source_quarantined'); END;
--> statement-breakpoint
CREATE TRIGGER source_governance_review_lock BEFORE UPDATE OF distribution_paused ON sources
WHEN OLD.distribution_paused=1 AND NEW.distribution_paused=0 AND NEW.kind='subscription_url'
 AND EXISTS(SELECT 1 FROM source_governance g WHERE g.source_id=NEW.id AND g.state='review' AND g.snapshot_id=NEW.snapshot_id)
BEGIN SELECT RAISE(ABORT,'source_governance_review_required'); END;
--> statement-breakpoint
CREATE TRIGGER source_governance_review_complete AFTER UPDATE OF distribution_paused ON sources
WHEN OLD.distribution_paused=1 AND NEW.distribution_paused=0
BEGIN UPDATE source_governance SET state='clear',updated_by=NEW.owner_id,updated_at=unixepoch() WHERE source_id=NEW.id AND state='review'; END;
