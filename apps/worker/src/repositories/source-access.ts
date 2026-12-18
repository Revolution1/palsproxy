import type { SourceReadActor } from "../services/source-actor.ts";

export const sharedSourceFilter =
  "s.visibility<>'private' AND s.status='active'";

export function sourceReadAccess(p: SourceReadActor) {
  if (p.kind === "source_refresh")
    return {
      sql: "s.id=? AND s.owner_id=?",
      args: [p.authority.source_id, p.id],
    };
  const boundSubscription = p.kind === "subscription" || p.kind === "subscription_generation";
  return {
    sql: `s.deleted_at IS NULL AND m.status='active' AND (s.owner_id=? OR (s.status='active' AND ? NOT IN (SELECT value FROM json_each(s.sharing,'$.excluded_member_ids')) AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(SELECT 1 FROM json_each(s.sharing,'$.groups') sg JOIN member_groups g ON g.created_by=s.owner_id AND g.id=json_extract(sg.value,'$.id') JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=? AND g.status='active'))))) ${boundSubscription ? "AND s.id IN (SELECT json_extract(j.value,'$.source_id') FROM subscriptions sub,json_each(sub.inputs) j WHERE sub.id=? AND sub.owner_id=?)" : ""}`,
    args: [
      p.id,
      p.id,
      p.id,
      ...(boundSubscription ? [p.subscription_id, p.id] : []),
    ],
  };
}
