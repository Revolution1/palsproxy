import type { Principal } from "../services/principal.ts";
// Both resources must be explicitly granted. Callers also enforce owner/status,
// credential freshness and resource revisions in the same database transaction.
export function machineDNSAccess(p: Principal, write: boolean) {
  return p.kind === "key"
    ? `AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=?
      AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read')
      ${write ? "AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:write')" : ""}
      AND (d.site_node_id IS NOT NULL OR EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='dns:${write ? "write" : "read"}'))
      AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id)
      AND (d.site_node_id IS NOT NULL OR EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.dns_connections.existing_ids') WHERE value=d.id)))`
    : "";
}
