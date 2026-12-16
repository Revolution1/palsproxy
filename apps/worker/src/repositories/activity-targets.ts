import type { Principal } from "../services/principal.ts";
import { sourceReadAccess } from "./source-access.ts";

/** Resolve only metadata currently readable by this actor, inside the activity read. */
export function activityTargets(p: Principal) {
  const access = sourceReadAccess(p);
  const manager = "v.role IN ('owner','admin')";
  return {
    args: access.args,
    resources: `
      SELECT e.id AS event_id,'source' AS kind,s.id,s.name,NULL AS parent_id,NULL AS version
      FROM events e JOIN sources s ON s.id=e.resource_id JOIN members m ON m.id=s.owner_id
      WHERE e.action LIKE 'source.%' AND ${access.sql}
      UNION ALL
      SELECT e.id,CASE WHEN g.sequence IS NOT NULL THEN 'subscription_generation' ELSE 'subscription' END,s.id,s.name,NULL,g.sequence
      FROM events e JOIN subscriptions s ON s.id=e.resource_id JOIN viewer v ON v.id=s.owner_id
      LEFT JOIN subscription_generation_requests r ON r.id=e.id AND r.subscription_id=s.id
      LEFT JOIN subscription_generations g ON g.subscription_id=s.id AND (g.task_id=e.id OR g.sequence=r.generation_sequence)
      WHERE e.action LIKE 'subscription.%' AND instr(e.action,'subscription.link_')<>1
      UNION ALL
      SELECT e.id,'subscription_link',l.id,l.label,s.id,NULL
      FROM events e JOIN subscription_links l ON l.id=e.resource_id JOIN subscriptions s ON s.id=l.subscription_id JOIN viewer v ON v.id=s.owner_id
      WHERE instr(e.action,'subscription.link_')=1
      UNION ALL
      SELECT e.id,'machine',m.id,m.name,NULL,NULL
      FROM events e JOIN machines m ON m.id=e.resource_id JOIN viewer v ON v.id=m.owner_id
      WHERE m.deleted_at IS NULL AND e.action LIKE 'machine.%'
    `,
    content: `
      SELECT e.id,'node',n.id,n.name,m.id,NULL
      FROM events e JOIN node_instances n ON n.id=e.resource_id JOIN machines m ON m.id=n.machine_id JOIN viewer v ON v.id=m.owner_id
      WHERE m.deleted_at IS NULL AND (e.action LIKE 'node.%' OR e.action='agent.node_members_reconciled')
      UNION ALL
      SELECT e.id,'recipe',r.id,r.name,NULL,(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=r.id)
      FROM events e JOIN recipes r ON r.id=e.resource_id JOIN viewer v ON v.id=r.owner_id
      WHERE e.action LIKE 'recipe.%'
      UNION ALL
      SELECT e.id,'group',g.id,g.name,NULL,NULL
      FROM events e JOIN member_groups g ON g.id=e.resource_id CROSS JOIN viewer v
      WHERE e.action LIKE 'group.%' AND (g.status='active' OR ${manager})
      UNION ALL
      SELECT e.id,'member',m.id,m.display_name,NULL,NULL
      FROM events e JOIN members m ON m.id=e.resource_id
      WHERE e.action LIKE 'member.%' AND m.status='active'
    `,
    account: `
      SELECT e.id,'account',m.id,m.display_name,NULL,NULL
      FROM events e JOIN members m ON m.id=e.resource_id JOIN viewer v ON v.id=m.id
      WHERE (e.action LIKE 'auth.%' OR e.action LIKE 'sessions.%')
      UNION ALL
      SELECT e.id,'api_key',k.id,k.name,NULL,NULL
      FROM events e JOIN api_keys k ON k.id=e.resource_id JOIN viewer v ON v.id=k.member_id
      WHERE e.action LIKE 'api_key.%'
      UNION ALL
      SELECT e.id,'invitation',i.id,NULL,NULL,NULL
      FROM events e JOIN invitations i ON i.id=e.resource_id CROSS JOIN viewer v
      WHERE e.action LIKE 'invitation.%' AND ${manager} AND (v.role='owner' OR i.created_by=v.id)
      UNION ALL
      SELECT e.id,'site','instance',s.site_name,NULL,NULL
      FROM events e CROSS JOIN instance_state s CROSS JOIN viewer v
      WHERE (e.action LIKE 'site.%' OR e.action LIKE 'instance.%') AND ${manager}
    `,
  };
}
