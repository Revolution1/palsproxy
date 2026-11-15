import type { SourceReadActor } from "../services/source-actor.ts";

export const sharedSourceFilter =
  "s.visibility<>'private' AND s.status='active'";

export function sourceReadAccess(p: SourceReadActor) {
  if (p.kind === "source_refresh")
    return {
      sql: "s.id=? AND s.owner_id=?",
      args: [p.authority.source_id, p.id],
    };
  return {
    sql: `s.deleted_at IS NULL AND m.status='active' AND (s.owner_id=? OR (s.status='active' AND ? NOT IN (SELECT value FROM json_each(s.sharing,'$.excluded_member_ids')) AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(SELECT 1 FROM source_group_grants sg JOIN member_group_members gm ON gm.group_id=sg.group_id AND gm.member_id=sg.member_id JOIN member_groups g ON g.id=sg.group_id WHERE sg.source_id=s.id AND sg.member_id=? AND g.status='active'))))) ${p.kind === "key" ? "AND EXISTS(SELECT 1 FROM api_keys sk,json_each(sk.resource_policy,'$.sources.existing_ids') selected WHERE sk.token_hash=? AND sk.member_id=? AND selected.value=s.id)" : (p.kind === "subscription" || p.kind === "subscription_generation") ? "AND s.id IN (SELECT json_extract(j.value,'$.source_id') FROM subscriptions sub,json_each(sub.inputs) j WHERE sub.id=? AND sub.owner_id=?)" : ""}`,
    args: [
      p.id,
      p.id,
      p.id,
      ...(p.kind === "key"
        ? [p.hash, p.id]
        : (p.kind === "subscription" || p.kind === "subscription_generation")
          ? [p.subscription_id, p.id]
          : []),
    ],
  };
}
