/** Safe administration metadata; configuration and heartbeat payloads stay internal. */
export function machineOperationView(now: number) {
  if (!Number.isSafeInteger(now) || now < 0)
    throw new Error("Invalid machine sample time");
  const received = "unixepoch(m.last_received_at,'subsec')*1000";
  const sampled =
    "unixepoch(json_extract(m.heartbeat,'$.sampled_at'),'subsec')*1000";
  const core = "json_extract(m.heartbeat,'$.core_state')";
  const applied = "json_extract(m.heartbeat,'$.applied_revision')";
  return `SELECT m.id,m.name,m.owner_id,owner.display_name AS owner_name,
    CASE WHEN m.enrollment_state<>'paired' THEN m.enrollment_state
      WHEN ${received}<${now}-90000 THEN 'stale'
      WHEN ${received} IS NULL OR ${received}>${now} OR m.heartbeat IS NULL THEN 'waiting'
      WHEN ${sampled} IS NULL OR ${sampled}>${now} OR ${sampled}<${now}-90000 THEN 'stale'
      WHEN ${core}='failed' THEN 'failed'
      WHEN ${core}='not_configured' THEN 'diagnostic'
      WHEN ${applied}<>m.desired_revision THEN 'applying'
      WHEN ${core}='running' THEN 'reported'
      WHEN ${core}='stopped' AND NOT EXISTS(SELECT 1 FROM node_instances n WHERE n.machine_id=m.id AND n.archived_at IS NULL AND n.paused=0) THEN 'idle'
      ELSE 'waiting' END AS state
    FROM machine_runtime m JOIN members owner ON owner.id=m.owner_id`;
}
