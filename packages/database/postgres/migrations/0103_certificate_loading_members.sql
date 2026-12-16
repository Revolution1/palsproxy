-- Only a selected deployment awaiting load confirmation can follow member reconciliation.
CREATE OR REPLACE FUNCTION certificate_task_live_v1(c certificate_tasks) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT c.completed_at IS NULL AND certificate_resource_authorized_v1(c)
 AND EXISTS(SELECT 1 FROM machines m JOIN node_instances n ON n.id=c.node_id AND n.machine_id=m.id JOIN dns_connections d ON d.id=c.connection_id WHERE m.id=c.machine_id AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0 AND (d.site_node_id IS NULL OR EXISTS(SELECT 1 FROM site_node_dns sd WHERE sd.node_id=c.node_id AND sd.state='configured')))
 AND (SELECT max(revision) FROM node_config_versions WHERE node_id=c.node_id AND sealed=1)=COALESCE((
   SELECT selected.member_revision
   FROM node_certificate_selections selected
   JOIN certificate_workflows flow ON flow.request_id=selected.request_id
   WHERE selected.node_id=c.node_id AND selected.request_id=c.id
     AND flow.stage='loading' AND flow.deploy=1 AND flow.state IN ('active','attention')
 ),c.node_revision) AND c.expires_at>extract(epoch FROM clock_timestamp())
 AND (c.renewal_node_id IS NULL OR EXISTS(SELECT 1 FROM certificate_renewal_policies rp WHERE rp.node_id=c.renewal_node_id AND rp.owner_id=c.owner_id AND rp.state='active' AND rp.revision=c.renewal_revision AND rp.active_request_id=c.id))
 AND NOT EXISTS(SELECT 1 FROM certificate_workflows w WHERE w.request_id=c.id AND w.state IN('cancel_requested','cancelled'));
$fn$;
