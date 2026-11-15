/** Stable time and identical state projection for overview and task drilldown. */
export function operationView(now: number) {
  if (!Number.isSafeInteger(now) || now < 0)
    throw new Error("Invalid operation timestamp");
  return {
    projection: `SELECT j.id,'sync' AS kind,s.name,m.display_name AS owner_name,j.state,j.expected_revision AS revision,j.started_at,j.finished_at,j.error_code,CASE WHEN j.state IN ('queued','running') THEN 1 ELSE 0 END AS can_cancel,0 AS can_retry FROM source_sync_jobs j JOIN sources s ON s.id=j.source_id JOIN members m ON m.id=s.owner_id
UNION ALL SELECT g.subscription_id,'generation',s.name,m.display_name,CASE WHEN g.lease_until>${now} THEN 'running' ELSE g.status END,s.revision,NULL,unixepoch(g.checked_at),g.error_code,0,CASE WHEN g.status='failed' AND g.lease_until<=${now} AND s.status='active' AND m.status='active' THEN 1 ELSE 0 END FROM subscription_generation_state g JOIN subscriptions s ON s.id=g.subscription_id JOIN members m ON m.id=s.owner_id
UNION ALL SELECT id,'script',NULL,NULL,CASE WHEN state='running' AND started_at<${now}-300 THEN 'unknown' ELSE state END,NULL,started_at,finished_at,error_code,0,0 FROM script_execution_runs WHERE started_at>=${now}-604800`,
    attention: `state IN ('failed','unknown') AND (kind<>'sync' OR finished_at>=${now - 86400})`,
  };
}
