// Shared by overview counts and the paginated governance list. Aliases refer to
// sources, source_remote and source_governance in both authorized queries.
export const sourceAttentionExpression = `CASE
  WHEN g.state='quarantined' THEN 'quarantined'
  WHEN g.state='review' THEN 'review'
  WHEN s.status='active' AND EXISTS(SELECT 1 FROM source_refresh_schedules schedule WHERE schedule.source_id=s.id AND schedule.status='blocked') THEN 'refresh_blocked'
  WHEN s.status='active' AND r.last_error IS NOT NULL THEN 'sync_failed'
  WHEN s.status='active' AND s.kind='subscription_url' AND s.refresh_paused=0 AND r.last_success_at IS NULL THEN 'awaiting_first_sync'
  ELSE NULL END`;
