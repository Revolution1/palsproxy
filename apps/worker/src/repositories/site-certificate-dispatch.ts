import { AuthRepository } from "./auth.ts";
import { certificateEnvironmentForURL, certificateIssuerBindingSchema } from "@palsproxy/contracts";
import type { CertificateWorkflowBinding } from "../domain/certificate-workflow.ts";
import type { siteDNSConfigSchema } from "../domain/site-dns.ts";
import type { z } from "@palsproxy/contracts";
const siteCertificateAuthority = `m.enrollment_state='paired' AND u.status='active' AND d.owner_id=m.owner_id AND d.status='active' AND (sd.creator_key_hash IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=sd.creator_key_hash AND k.member_id=m.owner_id AND k.revoked_at IS NULL AND k.expires_at>unixepoch() AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read') AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:write') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id)))`;
export class SiteCertificateDispatchRepository extends AuthRepository {
  async dispatch(
    config: z.infer<typeof siteDNSConfigSchema>,
    raw: CertificateWorkflowBinding,
    limit = 10,
  ) {
    const binding = certificateIssuerBindingSchema.parse(raw);
    const rows = await this.statement(
      `SELECT sd.binding_id FROM site_node_dns sd JOIN node_instances n ON n.id=sd.node_id JOIN node_connection_metadata cm ON cm.node_id=n.id JOIN machines m ON m.id=n.machine_id JOIN members u ON u.id=m.owner_id JOIN dns_connections d ON d.id=sd.binding_id AND d.site_node_id=n.id WHERE sd.instance_id=? AND sd.zone_id=? AND sd.zone_name=? AND sd.state='configured' AND cm.tls_required=1 AND n.archived_at IS NULL AND n.paused=0 AND ${siteCertificateAuthority} AND NOT EXISTS(SELECT 1 FROM certificate_tasks WHERE node_id=n.id) ORDER BY sd.created_at,sd.node_id LIMIT ?`,
      config.instance,
      config.zone_id,
      config.zone_name,
      limit,
    ).all<{ binding_id: string }>();
    for (const row of rows.results) {
      await this.db.batch([
        this.statement(
          `INSERT INTO certificate_tasks(id,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,creator_key_hash,state,revision,created_at,expires_at,updated_at)
     SELECT sd.binding_id,m.owner_id,m.id,n.id,(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1),d.id,d.revision,sd.name,?,sd.creator_key_hash,'awaiting_csr',1,unixepoch(),unixepoch()+3600,unixepoch()
     FROM site_node_dns sd JOIN node_instances n ON n.id=sd.node_id JOIN machines m ON m.id=n.machine_id JOIN members u ON u.id=m.owner_id JOIN node_connection_metadata cm ON cm.node_id=n.id JOIN dns_connections d ON d.id=sd.binding_id AND d.site_node_id=n.id
     WHERE sd.binding_id=? AND sd.instance_id=? AND sd.zone_id=? AND sd.state='configured' AND n.archived_at IS NULL AND n.paused=0 AND cm.tls_required=1 AND ${siteCertificateAuthority}
     AND NOT EXISTS(SELECT 1 FROM certificate_tasks WHERE node_id=n.id) ON CONFLICT(id) DO NOTHING`,
          certificateEnvironmentForURL(binding.account_url),
          row.binding_id,
          config.instance,
          config.zone_id,
        ),
        this.statement(
          `INSERT INTO certificate_workflows(request_id,submitter_kind,issuer_origin,issuer_id,account_url,account_key_sha256,deploy,deadline,next_run_at,created_at,updated_at)
     SELECT c.id,sd.creator_kind,?,?,?,?,1,c.expires_at,unixepoch(),unixepoch(),unixepoch() FROM certificate_tasks c JOIN site_node_dns sd ON sd.binding_id=c.id WHERE c.id=? AND c.state='awaiting_csr' AND c.completed_at IS NULL ON CONFLICT(request_id) DO NOTHING`,
          binding.issuer_origin,
          binding.issuer_id,
          binding.account_url,
          binding.account_key_sha256,
          row.binding_id,
        ),
      ]);
    }
  }
}
