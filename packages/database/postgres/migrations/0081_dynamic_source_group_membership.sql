-- Evaluate group access using the current active roster.
CREATE OR REPLACE FUNCTION source_visible_v1(s sources,p_member TEXT,p_key TEXT DEFAULT NULL) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $visible$
 SELECT s.deleted_at IS NULL AND EXISTS(SELECT 1 FROM members m WHERE m.id=s.owner_id AND m.status='active')
 AND (s.owner_id=p_member OR (s.status='active' AND NOT COALESCE(s.sharing->'excluded_member_ids','[]'::JSONB) ? p_member
 AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing::JSONB->'groups') sg JOIN member_groups g ON g.id=sg->>'id' AND g.status='active' JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=p_member)))))
 AND (p_key IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p_key AND k.member_id=p_member AND k.scopes::JSONB ? 'sources:read' AND k.resource_policy::JSONB->'sources'->'existing_ids' ? s.id));
$visible$;

CREATE OR REPLACE FUNCTION managed_node_audience_v1(p_node TEXT) RETURNS JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT COALESCE(jsonb_agg(u.id ORDER BY u.id),'[]'::JSONB) FROM members u WHERE u.status='active' AND EXISTS(
 SELECT 1 FROM source_managed_nodes b JOIN sources s ON s.id=b.source_id JOIN members owner ON owner.id=s.owner_id JOIN node_instances n ON n.id=b.node_id JOIN machines m ON m.id=n.machine_id
 WHERE n.id=p_node AND n.archived_at IS NULL AND m.enrollment_state='paired' AND s.kind='managed' AND s.status='active' AND NOT s.distribution_paused AND s.deleted_at IS NULL AND owner.status='active' AND m.owner_id=s.owner_id
 AND (u.id=s.owner_id OR (NOT (COALESCE(s.sharing::JSONB->'excluded_member_ids','[]'::JSONB) ? u.id) AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing::JSONB->'groups') sg JOIN member_groups g ON g.id=sg->>'id' AND g.status='active' JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=u.id))))))
$$;

CREATE OR REPLACE FUNCTION source_usage_members_v1(p_id TEXT) RETURNS SETOF JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 WITH refs AS (
 SELECT sub.owner_id AS member_id,count(*) FILTER(WHERE sub.status='active') AS active_subscriptions,count(*) FILTER(WHERE sub.status='paused') AS paused_subscriptions FROM subscriptions sub WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=p_id) GROUP BY sub.owner_id
 ),recipients AS (SELECT member_id FROM refs UNION SELECT member_id FROM source_usage_summaries WHERE source_id=p_id),paths AS (
 SELECT m.id AS member_id,m.display_name,m.status AS member_status,COALESCE(r.active_subscriptions,0) AS active_subscriptions,COALESCE(r.paused_subscriptions,0) AS paused_subscriptions,u.first_distributed_at,u.last_distributed_at,COALESCE(u.distribution_count,0) AS distribution_count,m.id=s.owner_id AS is_owner,COALESCE(s.sharing->'excluded_member_ids' ? m.id,FALSE) AS excluded,s.status,s.distribution_paused,s.visibility,
 (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) ORDER BY g.id),'[]'::JSONB) FROM jsonb_array_elements(s.sharing::JSONB->'groups') sg JOIN member_groups g ON g.id=sg->>'id' AND g.status='active' JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=m.id) AS groups
 FROM recipients x JOIN members m ON m.id=x.member_id CROSS JOIN sources s LEFT JOIN refs r ON r.member_id=m.id LEFT JOIN source_usage_summaries u ON u.source_id=s.id AND u.member_id=m.id WHERE s.id=p_id
 ),annotated AS (
 SELECT p.*,CASE WHEN member_status<>'active' THEN 'member_inactive' WHEN status<>'active' THEN 'source_archived' WHEN distribution_paused THEN 'distribution_paused' WHEN is_owner THEN 'available' WHEN excluded THEN 'excluded' WHEN visibility='private' THEN 'private' WHEN visibility='circle' OR (visibility='groups' AND jsonb_array_length(groups)>0) THEN 'available' ELSE 'group_not_approved' END AS reason FROM paths p
 ) SELECT jsonb_build_object('member_id',member_id,'display_name',display_name,'active_subscriptions',active_subscriptions,'paused_subscriptions',paused_subscriptions,'first_distributed_at',first_distributed_at,'last_distributed_at',last_distributed_at,'distribution_count',distribution_count,'is_excluded',excluded AND NOT is_owner,'access_reason',reason,'current_access',CASE WHEN reason='available' THEN 'available' ELSE 'unavailable' END,
 'authorization',CASE WHEN member_status<>'active' THEN jsonb_build_object('kind','none') WHEN is_owner THEN jsonb_build_object('kind','owner') WHEN excluded THEN jsonb_build_object('kind','none') WHEN visibility='circle' THEN jsonb_build_object('kind','circle') WHEN visibility='groups' AND jsonb_array_length(groups)>0 THEN jsonb_build_object('kind','groups','groups',groups) ELSE jsonb_build_object('kind','none') END) FROM annotated;
$fn$;

CREATE OR REPLACE FUNCTION group_snapshot_v1(p JSONB,p_id TEXT) RETURNS JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $snapshot$
 SELECT jsonb_build_object(
  'group',jsonb_build_object('id',g.id,'name',g.name,'revision',g.revision,'status',g.status),
  'members',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'status',status) ORDER BY id),'[]'::JSONB) FROM members),
  'groups',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',mg.id,'status',mg.status,'members',(SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB) FROM member_group_members WHERE group_id=mg.id)) ORDER BY mg.id),'[]'::JSONB) FROM member_groups mg),
  'sources',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'owner_id',s.owner_id,'status',s.status,'excluded',s.sharing->'excluded_member_ids','sharing_groups',s.sharing->'groups') ORDER BY s.id),'[]'::JSONB) FROM sources s WHERE s.visibility='groups' AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'=p_id) AND source_visible_v1(s,p->>'id',CASE WHEN p->>'kind'='key' THEN p->>'key_id' END)),
  'key_policy',CASE WHEN p->>'kind'='key' THEN (SELECT scopes||resource_policy FROM api_keys WHERE id=p->>'key_id') END
 ) FROM member_groups g WHERE g.id=p_id;
$snapshot$;
