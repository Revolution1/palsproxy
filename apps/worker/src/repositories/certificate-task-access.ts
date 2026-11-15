export const certificateTaskJoins = `FROM certificate_tasks c JOIN machines m ON m.id=c.machine_id JOIN node_instances n ON n.id=c.node_id AND n.machine_id=m.id JOIN dns_connections d ON d.id=c.connection_id JOIN members owner ON owner.id=c.owner_id`;
// Reused by every transition, including Agent submission after asynchronous crypto.
export const certificateResourceAuthority = `owner.status='active' AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id
 AND (d.site_node_id IS NULL OR (d.site_node_id=c.node_id AND EXISTS(SELECT 1 FROM site_node_dns sd WHERE sd.node_id=c.node_id AND sd.binding_id=d.id AND sd.name=c.server_name)))
 AND d.status='active' AND d.revision=c.connection_revision
 AND EXISTS(SELECT 1 FROM json_each(d.names) WHERE value=c.server_name)
 AND (c.creator_key_hash IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=c.creator_key_hash AND k.member_id=c.owner_id AND k.revoked_at IS NULL AND k.expires_at>unixepoch()
 AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read') AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:write') AND (d.site_node_id IS NOT NULL OR EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='dns:write'))
 AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id) AND (d.site_node_id IS NOT NULL OR EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.dns_connections.existing_ids') WHERE value=d.id))))`;
export const certificateTaskLive = `c.completed_at IS NULL AND ${certificateResourceAuthority}
 AND (d.site_node_id IS NULL OR EXISTS(SELECT 1 FROM site_node_dns sd WHERE sd.node_id=c.node_id AND sd.state='configured'))
 AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0
 AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=c.node_revision
 AND c.expires_at>unixepoch()
 AND (c.renewal_node_id IS NULL OR EXISTS(SELECT 1 FROM certificate_renewal_policies rp WHERE rp.node_id=c.renewal_node_id AND rp.owner_id=c.owner_id AND rp.state='active' AND rp.revision=c.renewal_revision AND rp.active_request_id=c.id))
 AND NOT EXISTS(SELECT 1 FROM certificate_workflows stopped WHERE stopped.request_id=c.id AND stopped.state IN ('cancel_requested','cancelled'))`;
